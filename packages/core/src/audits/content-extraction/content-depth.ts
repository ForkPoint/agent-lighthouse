import type { AuditMeta, AuditResult } from "#core/types";
import { Audit } from "#core/audit";
import type { CheckContext } from "#core/check-context";
import { getWordCount } from "#core/parser";
import { weightForGrade } from "#core/scorer";
import {
  AuditTier,
  CheckPriority,
  EvidenceGrade,
  EvidenceKey,
  FixEffort,
  ScoreDisplayMode,
} from "#core/types";

// Worded to what the dossier documents. No cited source supports a word floor
// or says short pages produce weak embeddings, so the text states the rule and
// makes no claim about retrieval.
const DEPTH_DESCRIPTION =
  "Counts the words in each page's main content and flags pages with 300 words or fewer. No cited source sets a word floor, so treat the number as a prompt to review thin pages, not as a documented cutoff.";

export class ContentDepthAudit extends Audit {
  static override meta: AuditMeta = {
    id: "content-extraction/content-depth",
    category: "content-extraction",
    title: "Sufficient content depth",
    failureTitle: "Sufficient content depth",
    description: DEPTH_DESCRIPTION,
    // Grade C: no source documents a word floor, and Google states there is no
    // ideal page length. The ratio evidence in the dossier does not cover a count.
    scoreDisplayMode: ScoreDisplayMode.Informative,
    weight: weightForGrade(EvidenceGrade.C, AuditTier.Informative),
    evidenceGrade: EvidenceGrade.C,
    tier: AuditTier.Informative,
    dossier: "docs/evidence/audits/content-extraction/content-depth.md",
    requires: [
      EvidenceKey.OriginReachable,
      EvidenceKey.UnblockedFetches,
      EvidenceKey.RenderedBody,
      EvidenceKey.SampleAdequate,
    ],
    defaultPriority: CheckPriority.Medium,
    guidance: {
      impact:
        "A thin page gives readers and answer engines little of its own text to work with. No cited source documents a word floor or measures how page length affects retrieval or citation.",
      fix: "Expand thin pages with substantive content: add detailed explanations, practical examples, FAQs, and relevant context. Aim for more than 300 words of meaningful content per page. Avoid filler text -- focus on answering real user questions comprehensively.",
      effort: FixEffort.Moderate,
      tags: ["content", "depth", "quality"],
    },
  };

  audit(ctx: CheckContext): AuditResult {
    // No page read means nothing to judge. A pass here would report the
    // scanner's silence as the site's depth.
    if (ctx.pages.length === 0) {
      return this.notApplicable(
        "No pages were sampled, so content depth could not be measured.",
        "More than 300 words of content per page",
        "0 pages sampled",
      );
    }

    let pagesAboveThreshold = 0;
    const wordCounts: Array<{ url: string; count: number }> = [];

    for (const page of ctx.pages) {
      const count = getWordCount(page.$);
      wordCounts.push({ url: page.url, count });
      if (count > 300) pagesAboveThreshold++;
    }

    const allPass = pagesAboveThreshold === ctx.pages.length;
    const majorityPass = pagesAboveThreshold > ctx.pages.length / 2;
    const homepagePass = (wordCounts[0]?.count ?? 0) > 300;

    const lowestPage = wordCounts.reduce(
      (min, wc) => (wc.count < min.count ? wc : min),
      wordCounts[0] ?? { url: "", count: 0 },
    );

    if (allPass) {
      return this.pass(
        "All pages have sufficient content depth (>300 words).",
        "More than 300 words of content per page",
        `${pagesAboveThreshold}/${ctx.pages.length} pages above threshold`,
      );
    }

    if (majorityPass || homepagePass) {
      return this.warn(
        `${pagesAboveThreshold}/${ctx.pages.length} page(s) have >300 words. Lowest: ${lowestPage.count} words.`,
        "More than 300 words of content per page",
        `${pagesAboveThreshold}/${ctx.pages.length} pages above threshold`,
        {
          priority: CheckPriority.Medium,
          description: DEPTH_DESCRIPTION,
          code: "<!-- Give each page more than 300 words of substantive content -->\n<!-- Expand thin pages with detailed explanations, examples, and context -->",
        },
      );
    }

    return this.fail(
      `${pagesAboveThreshold}/${ctx.pages.length} page(s) have >300 words. Lowest: ${lowestPage.count} words.`,
      "More than 300 words of content per page",
      `${pagesAboveThreshold}/${ctx.pages.length} pages above threshold`,
      {
        priority: CheckPriority.Medium,
        description: DEPTH_DESCRIPTION,
        code: "<!-- Give each page more than 300 words of substantive content -->\n<!-- Expand thin pages with detailed explanations, examples, and context -->",
      },
    );
  }
}
