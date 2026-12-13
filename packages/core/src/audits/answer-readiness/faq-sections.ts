import type { AuditMeta, AuditResult } from "#core/types";
import { Audit } from "#core/audit";
import { weightForGrade } from "#core/scorer";
import type { CheckContext } from "#core/check-context";
import { hiddenFromReaders, readerText } from "#core/dom-visibility";
import {
  AuditTier,
  CheckPriority,
  EvidenceGrade,
  EvidenceKey,
  FixEffort,
  ScoreDisplayMode,
} from "#core/types";

const FAQ_TEXT =
  /frequently\s+asked\s+questions|\bFAQ['’]?s?\b|common\s+questions|questions?\s*(?:&|and)\s*answers|\bQ\s*&\s*A\b/i;
const EXPECTED =
  "A readable FAQ label or a question accordion with answer text";

export class FaqSectionsAudit extends Audit {
  static override meta: AuditMeta = {
    id: "answer-readiness/faq-sections",
    category: "answer-readiness",
    title: "FAQ sections present",
    failureTitle: "FAQ sections present",
    description:
      "Looks for readable FAQ labels and question accordions with answer text on the sampled pages. FAQ sections are optional.",
    scoreDisplayMode: ScoreDisplayMode.Informative,
    weight: weightForGrade(EvidenceGrade.C, AuditTier.Informative),
    evidenceGrade: EvidenceGrade.C,
    tier: AuditTier.Informative,
    dossier: "docs/evidence/audits/answer-readiness/faq-sections.md",
    requires: [
      EvidenceKey.OriginReachable,
      EvidenceKey.UnblockedFetches,
      EvidenceKey.RenderedBody,
      EvidenceKey.SampleAdequate,
    ],
    defaultPriority: CheckPriority.Medium,
    guidance: {
      impact:
        "A question heading followed by its answer can help readers find existing information.",
      fix: "Where readers frequently ask the same questions, use a clear heading and put a concise answer immediately below each question.",
      code: "<h2>Frequently Asked Questions</h2>\n<h3>What is your return policy?</h3>\n<p>We offer a 30-day money-back guarantee on all products.</p>\n<h3>How long does shipping take?</h3>\n<p>Standard shipping takes 3-5 business days within the US.</p>",
      effort: FixEffort.Easy,
      tags: ["content-structure", "faq", "answer-engine"],
    },
  };

  audit(ctx: CheckContext): AuditResult {
    for (const page of ctx.pages) {
      const $ = page.$;
      const labels = $("h1,h2,h3,h4,h5,h6,details > summary")
        .toArray()
        .map((el) => readerText($, el).replace(/\s+/g, " ").trim())
        .filter((text) => FAQ_TEXT.test(text));
      if (labels.length) {
        return this.pass(
          `Found ${labels.length} readable FAQ label(s).`,
          EXPECTED,
          labels.join("; "),
          page.url,
        );
      }

      const questions = $("details")
        .toArray()
        .filter((el) => {
          if (hiddenFromReaders($, el)) return false;
          const summary = $(el).children("summary").first()[0];
          if (!summary || !/[?？؟]\s*$/.test(readerText($, summary)))
            return false;
          const answer = $(el).clone();
          answer.children("summary").remove();
          return readerText($, answer[0]!).trim() !== "";
        });
      if (questions.length) {
        return this.pass(
          `Found ${questions.length} question accordion(s) with answer text.`,
          EXPECTED,
          `${questions.length} answered question accordion(s)`,
          page.url,
        );
      }
    }

    return this.notApplicable(
      ctx.pages.length
        ? "No FAQ section was detected on the sampled pages."
        : "No pages were scanned.",
      EXPECTED,
      ctx.pages.length
        ? "No readable FAQ labels or question accordions found"
        : "No pages scanned",
    );
  }
}
