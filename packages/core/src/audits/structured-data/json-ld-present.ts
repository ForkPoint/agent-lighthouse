import type { AuditMeta, AuditResult } from "#core/types";
import { Audit } from "#core/audit";
import type { CheckContext } from "#core/check-context";
import { isObject } from "#core/json-utils";
import { declaredTypes } from "#core/schema-fields";
import { weightForGrade } from "#core/scorer";
import {
  AuditTier,
  CheckPriority,
  EvidenceGrade,
  EvidenceKey,
  FixEffort,
  ScoreDisplayMode,
} from "#core/types";

export class JsonLdPresentAudit extends Audit {
  static override meta: AuditMeta = {
    id: "structured-data/json-ld-present",
    category: "structured-data",
    title: "Structured data present",
    failureTitle: "Structured data present",
    description:
      "Checks sampled pages for readable JSON-LD or typed Microdata or RDFa. Google Search uses structured data to understand page content and support eligible rich results.",
    scoreDisplayMode: ScoreDisplayMode.Binary,
    weight: weightForGrade(EvidenceGrade.A, AuditTier.Scored),
    evidenceGrade: EvidenceGrade.A,
    tier: AuditTier.Scored,
    dossier: "docs/evidence/audits/structured-data/json-ld-present.md",
    requires: [
      EvidenceKey.OriginReachable,
      EvidenceKey.UnblockedFetches,
      EvidenceKey.RenderedBody,
      EvidenceKey.SampleAdequate,
    ],
    defaultPriority: CheckPriority.Critical,
    guidance: {
      impact:
        "Google Search supports JSON-LD, Microdata and RDFa for structured data.",
      fix: "Add structured data that describes the page content. Google Search supports JSON-LD, Microdata and RDFa.",
      code: `<script type="application/ld+json">
{
  "@context": "https://schema.org",
  "@type": "Organization",
  "name": "Your Company",
  "url": "https://yoursite.com",
  "logo": "https://yoursite.com/logo.png"
}
</script>`,
      effort: FixEffort.Easy,
      docsUrl:
        "https://developers.google.com/search/docs/appearance/structured-data/intro-structured-data",
      tags: ["json-ld", "schema", "foundation"],
    },
  };

  audit(ctx: CheckContext): AuditResult {
    const expected = "Readable structured data in JSON-LD, Microdata or RDFa.";
    const jsonLdCount = ctx.pages.reduce(
      (count, page) => count + page.jsonLd.length,
      0,
    );
    if (jsonLdCount > 0) {
      return this.pass(
        `Found ${jsonLdCount} JSON-LD block(s) across ${ctx.pages.length} page(s).`,
        expected,
        `${jsonLdCount} JSON-LD block(s)`,
      );
    }

    const alternatePage = ctx.pages.find((page) =>
      page.structuredData?.some(
        (node) => isObject(node) && declaredTypes(node).length > 0,
      ),
    );
    if (alternatePage) {
      return this.pass(
        "Found typed Microdata or RDFa on a sampled page.",
        expected,
        "Microdata or RDFa",
        alternatePage.url,
      );
    }

    const malformedPage = ctx.pages.find(
      (page) => page.malformedJsonLdScripts?.length,
    );
    if (malformedPage) {
      return this.notApplicable(
        "JSON-LD was declared but unreadable. Schema validation reports the malformed scripts.",
        expected,
        "Unreadable JSON-LD",
        malformedPage.url,
      );
    }

    return this.fail(
      "No readable JSON-LD, Microdata or RDFa found on sampled pages.",
      expected,
      "None",
      {
        priority: CheckPriority.Critical,
        description: JsonLdPresentAudit.meta.guidance?.fix,
      },
    );
  }
}
