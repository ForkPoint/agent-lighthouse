import { isArticleContentPage, readArticleDate } from "./_article-content";
import type { AuditMeta, AuditResult } from "#core/types";
import { Audit } from "#core/audit";
import { weightForGrade } from "#core/scorer";
import type { CheckContext } from "#core/check-context";
import {
  AuditTier,
  CheckPriority,
  EvidenceGrade,
  EvidenceKey,
  FixEffort,
  PageType,
  ScoreDisplayMode,
} from "#core/types";

const EXPECTED = "An explicitly identified publication date.";

export class PublicationDateAudit extends Audit {
  static override meta: AuditMeta = {
    id: "answer-readiness/publication-date",
    category: "answer-readiness",
    title: "Publication date visible",
    failureTitle: "Publication date visible",
    description:
      "Reports a publication date identified by a publication label or a publication-specific structured field.",
    // Grade C: Google reads datePublished and/or dateModified, so either field
    // serves its byline date, which dates-on-content scores. No source documents
    // a consumer of a publication date as distinct from an update date.
    scoreDisplayMode: ScoreDisplayMode.Informative,
    weight: weightForGrade(EvidenceGrade.C, AuditTier.Informative),
    evidenceGrade: EvidenceGrade.C,
    tier: AuditTier.Informative,
    dossier: "docs/evidence/audits/answer-readiness/publication-date.md",
    requires: [
      EvidenceKey.OriginReachable,
      EvidenceKey.UnblockedFetches,
      EvidenceKey.RenderedBody,
      EvidenceKey.SampleAdequate,
    ],
    applicablePageTypes: [PageType.Article],
    defaultPriority: CheckPriority.Medium,
    guidance: {
      impact:
        "An explicitly labelled date identifies when an article was first published.",
      fix: "When a publication date is available, label it near the title and use a machine-readable datetime value.",
      code: '<p>Published: <time datetime="2025-01-15">January 15, 2025</time></p>',
      effort: FixEffort.Trivial,
      docsUrl:
        "https://developers.google.com/search/docs/appearance/publication-dates",
      tags: ["freshness", "html", "generative-engine"],
    },
  };

  audit(ctx: CheckContext): AuditResult {
    const contentPages = ctx.pages.filter(isArticleContentPage);
    if (contentPages.length === 0) {
      return this.notApplicable(
        "No article pages were scanned, so publication dates do not apply.",
        EXPECTED,
        "No article pages",
      );
    }

    for (const page of contentPages) {
      const published = readArticleDate(page);
      if (published) {
        return this.pass(
          `Publication date found (${published.source}).`,
          EXPECTED,
          `${published.source}: "${published.value}"`,
          page.url,
        );
      }
    }

    return this.notApplicable(
      "No publication date was identified on the scanned article pages.",
      EXPECTED,
      "Not found",
      contentPages[0]?.url,
    );
  }
}
