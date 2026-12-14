import type { AuditMeta, AuditResult } from "#core/types";
import { Audit } from "#core/audit";
import type { CheckContext } from "#core/check-context";
import { weightForGrade } from "#core/scorer";
import { countTokens } from "#core/gatherers/tokens";
import { readabilityArticle, semanticText } from "#core/gatherers/extraction";
import {
  AuditTier,
  CheckPriority,
  EvidenceGrade,
  EvidenceKey,
  FixEffort,
  ScoreDisplayMode,
} from "#core/types";
import { SCRIPT_ELEMENTS, STYLE_ELEMENTS } from "#core/raw-html";

/**
 * Where the delivered tokens went.
 *
 * `structure` is the residual — tags, attribute names, whitespace and whatever
 * the four estimated buckets do not account for. Separately tokenizing
 * substrings is approximate, so the estimates are bound by the delivered count.
 */
interface TokenBuckets {
  script: number;
  style: number;
  comment: number;
  text: number;
  structure: number;
}

// Scan disjoint spans: a commented-out script belongs to the comment, and
// comment-like text inside a real script belongs to the script.
const INLINE_BUCKET_SPANS = new RegExp(
  `(?<comment><!--[\\s\\S]*?-->)|(?<script>${SCRIPT_ELEMENTS.source})|(?<style>${STYLE_ELEMENTS.source})`,
  "gi",
);

function tokenBuckets(
  html: string,
  delivered: number,
  content: number,
): TokenBuckets {
  const text = Math.min(delivered, content);
  const buckets = {
    script: 0,
    style: 0,
    comment: 0,
    text,
    structure: delivered - text,
  };
  for (const match of html.matchAll(INLINE_BUCKET_SPANS)) {
    const key = match.groups?.["comment"]
      ? "comment"
      : match.groups?.["script"]
        ? "script"
        : "style";
    const tokens = Math.min(buckets.structure, countTokens(match[0]));
    buckets[key] += tokens;
    buckets.structure -= tokens;
  }
  return buckets;
}

const EXPECTED =
  "The ratio of extracted main-content tokens to delivered HTML tokens";

export class TokenRatioAudit extends Audit {
  static override meta: AuditMeta = {
    id: "content-extraction/token-ratio",
    category: "content-extraction",
    title: "Lean token-to-content ratio",
    failureTitle: "Lean token-to-content ratio",
    description:
      "Measures extracted main-content tokens relative to the delivered HTML, using the o200k_base tokenizer. Reports the extractor and estimated script, style, comment, content and structure token counts.",
    scoreDisplayMode: ScoreDisplayMode.Informative,
    weight: weightForGrade(EvidenceGrade.B, AuditTier.Informative),
    evidenceGrade: EvidenceGrade.B,
    tier: AuditTier.Informative,
    dossier: "docs/evidence/audits/content-extraction/token-ratio.md",
    requires: [
      EvidenceKey.OriginReachable,
      EvidenceKey.UnblockedFetches,
      EvidenceKey.RenderedBody,
      EvidenceKey.SampleAdequate,
    ],
    defaultPriority: CheckPriority.High,
    guidance: {
      impact:
        "Pipelines that ingest raw HTML pay for more tokens than readers that extract main content first. The impact depends on the pipeline and its context limit.",
      fix: "When raw HTML is costly for your target pipeline, inspect the largest token buckets and remove unused markup or inline assets.",
      code: '<!-- Before: content buried in markup noise -->\n<div class="w1"><div class="w2"><div class="w3">\n  <script>/* 50KB of hydration data */</script>\n  <p>Buy our product</p>\n</div></div></div>\n\n<!-- After: lean, content-first markup -->\n<main>\n  <h1>Our product</h1>\n  <p>Buy our product. It solves your problem by...</p>\n</main>\n<script src="/app.js" defer></script>',
      effort: FixEffort.Moderate,
      tags: ["tokens", "performance", "content", "context-window"],
    },
  };

  audit(ctx: CheckContext): AuditResult {
    const page = ctx.pages[0];
    const rawHtml = page?.fetchResult.body ?? "";

    if (!page || rawHtml.trim().length === 0) {
      return this.notApplicable(
        "No HTML body available to measure token-to-content ratio.",
        "A non-empty HTML body",
        "Empty body",
      );
    }

    // The extractor an agent actually runs, with the semantic container as the
    // fallback for the pages readability declines.
    const article = readabilityArticle(rawHtml, page.url);
    const extracted = article ?? semanticText(rawHtml);
    const contentTokens = countTokens(extracted.text);
    const deliveredTokens = countTokens(rawHtml);

    const buckets = tokenBuckets(rawHtml, deliveredTokens, contentTokens);

    const ratio = deliveredTokens === 0 ? 0 : contentTokens / deliveredTokens;
    const pct = `${(ratio * 100).toFixed(1)}%`;
    const displayValue = `${pct} content (${contentTokens} of ${deliveredTokens} o200k tokens, extracted by ${extracted.source})`;
    const details = {
      ...buckets,
      deliveredTokens,
      contentTokens,
      extractor: extracted.source,
    };

    if (contentTokens === 0) {
      return {
        ...this.notApplicable(
          "The extractors returned no readable main content.",
          EXPECTED,
          displayValue,
          page.url,
        ),
        displayValue,
        details,
      };
    }

    return {
      ...this.pass(
        `The extracted main content uses ${pct} as many tokens as the delivered HTML.`,
        EXPECTED,
        displayValue,
        page.url,
      ),
      displayValue,
      details,
    };
  }
}
