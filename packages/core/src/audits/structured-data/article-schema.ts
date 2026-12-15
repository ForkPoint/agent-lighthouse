import { matchesAnyType } from "#core/schema-fields";
import type { AuditMeta, AuditResult } from "#core/types";
import { Audit } from "#core/audit";
import type { CheckContext } from "#core/check-context";
import { weightForGrade } from "#core/scorer";
import { flattenJsonLd } from "#core/parser";
import {
  AuditTier,
  CheckPriority,
  EvidenceGrade,
  EvidenceKey,
  FixEffort,
  PageType,
  ScoreDisplayMode,
} from "#core/types";

const ARTICLE_TYPES = ["Article", "NewsArticle", "BlogPosting"];

function hasProps(obj: Record<string, unknown>, keys: string[]): string[] {
  return keys.filter((k) => !obj[k]);
}

export class ArticleSchemaAudit extends Audit {
  static override meta: AuditMeta = {
    id: "structured-data/article-schema",
    category: "structured-data",
    title: "Article schema",
    failureTitle: "Article schema",
    description:
      "Checks Article schema for recommended headline and author fields. Google reads Article markup to understand the page and improve how it appears in search.",
    scoreDisplayMode: ScoreDisplayMode.Ternary,
    weight: weightForGrade(EvidenceGrade.A, AuditTier.Scored),
    evidenceGrade: EvidenceGrade.A,
    tier: AuditTier.Scored,
    dossier: "docs/evidence/audits/structured-data/article-schema.md",
    requires: [
      EvidenceKey.OriginReachable,
      EvidenceKey.UnblockedFetches,
      EvidenceKey.RenderedBody,
      EvidenceKey.SampleAdequate,
    ],
    applicablePageTypes: [PageType.Article],
    defaultPriority: CheckPriority.High,
    guidance: {
      impact:
        "Article markup gives Google Search a machine-readable description of the article, including the headline and author when available.",
      fix: "Add Article or BlogPosting structured data. Include a headline and the applicable author.",
      code: `{
  "@context": "https://schema.org",
  "@type": "Article",
  "headline": "Your Article Title",
  "datePublished": "2025-01-15",
  "dateModified": "2025-02-01",
  "author": {
    "@type": "Person",
    "name": "Author Name"
  }
}`,
      effort: FixEffort.Easy,
      docsUrl: "https://schema.org/Article",
      tags: ["json-ld", "schema", "content", "article", "blog"],
    },
  };

  audit(ctx: CheckContext): AuditResult {
    // The runner has already selected pages with article-purpose evidence.
    const blogPages = ctx.pages;

    if (blogPages.length === 0) {
      return this.notApplicable(
        "No article pages scanned to evaluate Article schema.",
        "Article schema with headline and author on article pages.",
        "No article pages or Article schema detected.",
      );
    }

    const recommendedProps = ["headline", "author"];
    let completeCount = 0;
    let partialCount = 0;

    for (const page of blogPages) {
      const schemas = flattenJsonLd(page.structuredData ?? page.jsonLd);
      const articles = schemas.filter((s) =>
        matchesAnyType(s as Record<string, unknown>, ARTICLE_TYPES),
      );

      if (articles.length > 0) {
        const art = articles[0] as Record<string, unknown>;
        const missing = hasProps(art, recommendedProps);
        if (missing.length === 0) {
          completeCount++;
        } else {
          partialCount++;
        }
      }
    }

    const allComplete = completeCount === blogPages.length;
    const someFound = completeCount + partialCount > 0;

    if (allComplete) {
      return this.pass(
        `Article schema with headline and author found on all ${blogPages.length} blog page(s).`,
        "Article schema with headline and author on article pages.",
        `${completeCount} complete, ${partialCount} partial, out of ${blogPages.length} blog page(s)`,
      );
    }

    if (someFound) {
      return this.warn(
        `Article schema found on ${completeCount + partialCount} of ${blogPages.length} blog page(s), ${completeCount} complete.`,
        "Article schema with headline and author on article pages.",
        `${completeCount} complete, ${partialCount} partial, out of ${blogPages.length} blog page(s)`,
        {
          priority: CheckPriority.High,
          description:
            "Checks Article schema for recommended headline and author fields. Google reads Article markup to understand the page and improve how it appears in search.",
          code: `{
  "@context": "https://schema.org",
  "@type": "Article",
  "headline": "Article Title",
  "datePublished": "2025-01-01",
  "dateModified": "2025-01-02",
  "author": { "@type": "Person", "name": "Author Name" }
}`,
        },
      );
    }

    return this.fail(
      `No Article schema found on ${blogPages.length} blog page(s).`,
      "Article schema with headline and author on article pages.",
      `${completeCount} complete, ${partialCount} partial, out of ${blogPages.length} blog page(s)`,
      {
        priority: CheckPriority.High,
        description:
          "Checks Article schema for recommended headline and author fields. Google reads Article markup to understand the page and improve how it appears in search.",
        code: `{
  "@context": "https://schema.org",
  "@type": "Article",
  "headline": "Article Title",
  "datePublished": "2025-01-01",
  "dateModified": "2025-01-02",
  "author": { "@type": "Person", "name": "Author Name" }
}`,
      },
    );
  }
}
