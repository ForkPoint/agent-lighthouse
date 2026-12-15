import type { AuditMeta, AuditResult } from "#core/types";
import { Audit } from "#core/audit";
import type { CheckContext, PageContext } from "#core/check-context";
import { weightForGrade } from "#core/scorer";
import { countTokens } from "#core/gatherers/tokens";
import { readabilityArticle, semanticText } from "#core/gatherers/extraction";
import { shingles } from "#core/gatherers/text-metrics";
import {
  AuditTier,
  CheckPriority,
  EvidenceGrade,
  EvidenceKey,
  FixEffort,
  ScoreDisplayMode,
} from "#core/types";

/** Below this, document frequency is arithmetic on too few documents. */
const MIN_PAGES = 3;

/** A shingle on this share of the sample is chrome, not content. */
const BOILERPLATE_DF = 0.8;

/** Pages kept per path-depth bucket, so one template cannot outvote the rest. */
const MAX_PER_DEPTH = 5;

interface PageMeasure {
  url: string;
  deliveredTokens: number;
  contentTokens: number;
  shingles: Set<string>;
}

/** Path depth of a URL, used only to bucket the sample. */
function depthOf(url: string): number {
  try {
    return new URL(url).pathname.split("/").filter(Boolean).length;
  } catch {
    return 0;
  }
}

/**
 * Keep at most `MAX_PER_DEPTH` pages per path depth.
 *
 * A crawl of a site with a large blog returns mostly blog posts, and their
 * shared chrome would then define what "boilerplate" means for the whole site
 * while the commerce templates go unmeasured. Bucketing by depth is a cheap
 * stand-in for bucketing by template, and it is stable across runs.
 */
function stratify(pages: PageContext[]): PageContext[] {
  const perDepth = new Map<number, PageContext[]>();
  for (const page of pages) {
    const depth = depthOf(page.url);
    const bucket = perDepth.get(depth) ?? [];
    if (bucket.length >= MAX_PER_DEPTH) continue;
    bucket.push(page);
    perDepth.set(depth, bucket);
  }
  return [...perDepth.values()].flat();
}

export class BoilerplateTaxAudit extends Audit {
  static override meta: AuditMeta = {
    id: "content-extraction/boilerplate-tax",
    category: "content-extraction",
    title: "Boilerplate tax across the crawl (unique tokens per fetch)",
    failureTitle: "Boilerplate tax across the crawl (unique tokens per fetch)",
    description:
      "Estimates distinct extracted text as a share of fetched HTML tokens across sampled pages, using text windows found on at least 80% of the sample.",
    scoreDisplayMode: ScoreDisplayMode.Informative,
    tier: AuditTier.Informative,
    evidenceGrade: EvidenceGrade.C,
    weight: weightForGrade(EvidenceGrade.C, AuditTier.Informative),
    defaultPriority: CheckPriority.Medium,
    dossier: "docs/evidence/audits/content-extraction/boilerplate-tax.md",
    requires: [
      EvidenceKey.OriginReachable,
      EvidenceKey.UnblockedFetches,
      EvidenceKey.RenderedBody,
      EvidenceKey.SampleAdequate,
    ],
    guidance: {
      impact:
        "An agent answering a question about a site fetches several of its pages. If each fetch delivers the same navigation, the same promotional header and the same footer around a thin body, the agent pays for those tokens once per fetch and learns nothing new from them. The cost compounds with every page, and the distinct content it came for competes for what is left of the context window.",
      fix: "Cut repeated chrome down to what a reader needs on every page: collapse mega-menus to a short nav, move legal and marketing boilerplate to the pages that are about it, and let each page carry more of its own content. Where the chrome must stay for humans, keeping it out of `<main>` at least lets an extractor drop it.",
      effort: FixEffort.Complex,
      docsUrl:
        "https://forkpoint.github.io/agent-lighthouse/audits/content-extraction/boilerplate-tax/",
      tags: ["tokens", "context-window", "content", "crawl"],
    },
  };

  audit(ctx: CheckContext): AuditResult {
    const sample = stratify(ctx.pages);

    const measures: PageMeasure[] = [];
    for (const page of sample) {
      const html = page.$.html() ?? "";
      const extracted =
        readabilityArticle(html, page.url) ?? semanticText(html);
      if (extracted.text.trim() === "") continue;
      measures.push({
        url: page.url,
        deliveredTokens: countTokens(page.fetchResult.body ?? ""),
        contentTokens: countTokens(extracted.text),
        shingles: shingles(extracted.text),
      });
    }

    if (measures.length < MIN_PAGES) {
      return this.notApplicable(
        `Only ${measures.length} page(s) carried extractable content; document frequency needs at least ${MIN_PAGES}.`,
        `At least ${MIN_PAGES} pages with extractable content`,
        `${measures.length} usable page(s)`,
      );
    }

    const documentFrequency = new Map<string, number>();
    for (const measure of measures) {
      for (const shingle of measure.shingles) {
        documentFrequency.set(
          shingle,
          (documentFrequency.get(shingle) ?? 0) + 1,
        );
      }
    }
    const boilerplate = new Set(
      [...documentFrequency.entries()]
        .filter(([, count]) => count / measures.length >= BOILERPLATE_DF)
        .map(([shingle]) => shingle),
    );

    let deliveredTokens = 0;
    let uniqueTokens = 0;
    const perPageUnique: number[] = [];
    for (const measure of measures) {
      deliveredTokens += measure.deliveredTokens;
      const total = measure.shingles.size;
      const repeated = [...measure.shingles].filter((s) =>
        boilerplate.has(s),
      ).length;
      const uniqueShare = total === 0 ? 0 : (total - repeated) / total;
      const unique = Math.round(measure.contentTokens * uniqueShare);
      uniqueTokens += unique;
      perPageUnique.push(unique);
    }

    const sorted = [...perPageUnique].sort((a, b) => a - b);
    const medianUnique = sorted[Math.floor(sorted.length / 2)] ?? 0;
    const uniqueShare =
      deliveredTokens === 0 ? 0 : uniqueTokens / deliveredTokens;

    const found = `${measures.length} sampled pages delivered ${deliveredTokens} HTML tokens and an estimated ${uniqueTokens} distinct extracted tokens (${(uniqueShare * 100).toFixed(1)}%); median ${medianUnique} distinct tokens per page; ${boilerplate.size} repeated text windows.`;
    const expected =
      "An estimate of distinct extracted text as a share of fetched HTML tokens.";
    const details = {
      analyzedPages: measures.map((m) => m.url),
      deliveredTokens,
      uniqueTokens,
      uniqueShare: Number(uniqueShare.toFixed(4)),
      medianUniqueTokens: medianUnique,
      boilerplateShingles: boilerplate.size,
    };

    return {
      ...this.pass(
        `An estimated ${(uniqueShare * 100).toFixed(1)}% of fetched HTML tokens represent distinct extracted text.`,
        expected,
        found,
      ),
      displayValue: `${(uniqueShare * 100).toFixed(1)}% distinct`,
      details,
    };
  }
}
