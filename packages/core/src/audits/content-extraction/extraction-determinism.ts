import type { AuditMeta, AuditResult } from "#core/types";
import { Audit } from "#core/audit";
import type { CheckContext } from "#core/check-context";
import { weightForGrade } from "#core/scorer";
import {
  readabilityArticle,
  semanticText,
  densityText,
} from "#core/gatherers/extraction";
import { shingles, jaccard } from "#core/gatherers/text-metrics";
import {
  AuditTier,
  CheckPriority,
  EvidenceGrade,
  EvidenceKey,
  FixEffort,
  ScoreDisplayMode,
} from "#core/types";

const EXPECTED = "At least two extractors return text with words to compare";
const DIFF_SHINGLES = 12;

/** Shingles in one extraction and not the other, longest first. */
function difference(a: Set<string>, b: Set<string>): string[] {
  return [...a]
    .filter((shingle) => !b.has(shingle))
    .sort((x, y) => y.length - x.length)
    .slice(0, DIFF_SHINGLES);
}

export class ExtractionDeterminismAudit extends Audit {
  static override meta: AuditMeta = {
    id: "content-extraction/extraction-determinism",
    category: "content-extraction",
    title: "Extraction determinism (multi-extractor agreement)",
    failureTitle: "Extraction determinism (multi-extractor agreement)",
    description:
      "Compares the words returned by Readability, a semantic-container selector, and a text-density heuristic. Reports the lowest pairwise overlap between comparable outputs and names extractors that returned no comparable words.",
    scoreDisplayMode: ScoreDisplayMode.Informative,
    tier: AuditTier.Informative,
    evidenceGrade: EvidenceGrade.B,
    weight: weightForGrade(EvidenceGrade.B, AuditTier.Informative),
    defaultPriority: CheckPriority.High,
    dossier:
      "docs/evidence/audits/content-extraction/extraction-determinism.md",
    requires: [
      EvidenceKey.OriginReachable,
      EvidenceKey.UnblockedFetches,
      EvidenceKey.RenderedBody,
      EvidenceKey.SampleAdequate,
    ],
    guidance: {
      impact:
        "Main-content extractors can keep different portions of the same HTML. Compare the examples to see which words each extractor kept.",
      fix: "If an extractor missed important facts, keep them together in the main content and separate navigation and unrelated promotions.",
      effort: FixEffort.Moderate,
      docsUrl:
        "https://forkpoint.github.io/agent-lighthouse/audits/content-extraction/extraction-determinism/",
      tags: ["content", "extraction", "agent-readiness"],
    },
  };

  audit(ctx: CheckContext): AuditResult {
    const page = ctx.pages[0];
    if (!page) {
      return this.notApplicable(
        "No page was fetched, so no extraction could be compared.",
        EXPECTED,
        "No pages scanned",
      );
    }

    const html = page.$.html() ?? "";
    const readability = readabilityArticle(html, page.url);
    const outputs = [
      readability ?? { source: "readability", text: "" },
      semanticText(html),
      densityText(html),
    ].map(({ source, text }) => ({ source, set: shingles(text) }));
    const comparable = outputs.filter(({ set }) => set.size > 0);
    const missing = outputs
      .filter(({ set }) => set.size === 0)
      .map(({ source }) => source);
    const missingNote = missing.length
      ? `No comparable words from ${missing.join(", ")}.`
      : "";
    if (comparable.length < 2) {
      return this.notApplicable(
        "Fewer than two extractors returned comparable words.",
        EXPECTED,
        missingNote,
        page.url,
      );
    }

    let worst = { similarity: 1, a: 0, b: 1 };
    for (let i = 0; i < comparable.length; i += 1) {
      for (let j = i + 1; j < comparable.length; j += 1) {
        const similarity = jaccard(comparable[i]!.set, comparable[j]!.set);
        if (similarity < worst.similarity) worst = { similarity, a: i, b: j };
      }
    }

    const { source: sourceA, set: setA } = comparable[worst.a]!;
    const { source: sourceB, set: setB } = comparable[worst.b]!;
    const worstPair = `${sourceA} vs ${sourceB}`;
    const onlyA = difference(setA, setB);
    const onlyB = difference(setB, setA);
    const overlap = worst.similarity.toFixed(2);
    const comparison = `Only in ${sourceA}: ${onlyA.join(" | ") || "nothing"}. Only in ${sourceB}: ${onlyB.join(" | ") || "nothing"}.`;
    const found =
      `Lowest overlap ${overlap} (${worstPair}). ${comparison} ${missingNote}`.trim();

    return {
      ...this.pass(
        `Measured overlap between ${comparable.length} extractors. Lowest pairwise overlap ${overlap}. ${missingNote}`.trim(),
        EXPECTED,
        found,
        page.url,
      ),
      displayValue: `${overlap} lowest pairwise overlap (${comparable.length}/3 extractors)`,
      details: {
        worstPair,
        worstPairSimilarity: Number(worst.similarity.toFixed(3)),
        readabilityChars: readability?.text.length ?? 0,
        symmetricDifference: [...onlyA, ...onlyB].map((shingle) =>
          shingle.slice(0, 1000),
        ),
      },
    };
  }
}
