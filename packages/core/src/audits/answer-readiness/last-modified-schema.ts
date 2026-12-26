import { ARTICLE_GRAPH_TYPES, asArticleDate } from "./_article-content";
import { graphNodesByType } from "#core/schema-fields";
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

const EXPECTED =
  "A dateModified value when declared in article structured data.";

export class LastModifiedSchemaAudit extends Audit {
  static override meta: AuditMeta = {
    id: "answer-readiness/last-modified-schema",
    category: "answer-readiness",
    title: "Last modified date in schema",
    failureTitle: "Last modified date in schema",
    description:
      "Reports declared modification dates in article structured data.",
    // Grade C: Google reads datePublished and/or dateModified, so either field
    // serves its byline date, which dates-on-content scores. No source documents
    // a consumer of dateModified on its own.
    scoreDisplayMode: ScoreDisplayMode.Informative,
    weight: weightForGrade(EvidenceGrade.C, AuditTier.Informative),
    evidenceGrade: EvidenceGrade.C,
    tier: AuditTier.Informative,
    dossier: "docs/evidence/audits/answer-readiness/last-modified-schema.md",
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
        "Date extractors can read dateModified as one source for the article byline date.",
      fix: "Set dateModified to the actual date of a substantial revision and keep it consistent with the visible date.",
      code: '{\n  "@type": "Article",\n  "datePublished": "2025-01-01T10:00:00Z",\n  "dateModified": "2025-01-20T10:00:00Z"\n}',
      effort: FixEffort.Easy,
      docsUrl: "https://schema.org/dateModified",
      tags: ["freshness", "json-ld", "schema", "generative-engine"],
    },
  };

  audit(ctx: CheckContext): AuditResult {
    for (const page of ctx.pages) {
      const articles = graphNodesByType(
        page.structuredData ?? page.jsonLd,
        ARTICLE_GRAPH_TYPES,
      );
      for (const article of articles) {
        const modifiedValue = asArticleDate(article["dateModified"]);
        if (!modifiedValue) continue;
        const published = asArticleDate(article["datePublished"]);
        const comparison = published
          ? modifiedValue === published
            ? "equals datePublished"
            : "differs from datePublished"
          : "has no datePublished for comparison";
        return this.pass(
          `dateModified ("${modifiedValue}") ${comparison}.`,
          EXPECTED,
          `dateModified: ${modifiedValue}${published ? `, datePublished: ${published}` : ""}`,
          page.url,
        );
      }
    }

    return this.notApplicable(
      ctx.pages.length
        ? "No dateModified found in article structured data."
        : "No pages scanned.",
      EXPECTED,
      "Not found",
      ctx.pages[0]?.url,
    );
  }
}
