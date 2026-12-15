import type { AuditMeta, AuditResult } from "#core/types";
import { Audit } from "#core/audit";
import type { CheckContext } from "#core/check-context";
import {
  JSON_LD_REPAIR,
  summarizeMalformedJsonLd,
} from "#core/json-ld-diagnostics";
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
    title: "JSON-LD present",
    failureTitle: "JSON-LD present",
    description:
      "Checks for a readable JSON-LD block on the scanned pages. Google Search uses structured data to understand page content and support eligible rich results.",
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
        "Readable JSON-LD lets documented consumers such as Google Search extract structured information about the page.",
      fix: "Add a JSON-LD script describing the page content. For example, use Organization markup to identify the organization on the homepage.",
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
    const allBlocks = ctx.pages.flatMap((p) => p.jsonLd);
    const found = allBlocks.length > 0;

    if (found) {
      return this.pass(
        `Found ${allBlocks.length} JSON-LD block(s) across ${ctx.pages.length} page(s).`,
        "At least one readable JSON-LD block across all pages.",
        `${allBlocks.length} JSON-LD block(s)`,
      );
    }

    const malformed = summarizeMalformedJsonLd(ctx.pages);
    if (malformed.count > 0) {
      return this.fail(
        malformed.message,
        "At least one readable JSON-LD block across all pages.",
        "No readable JSON-LD blocks.",
        { priority: CheckPriority.Critical, description: JSON_LD_REPAIR },
        malformed.firstPageUrl,
      );
    }
    return this.fail(
      "No JSON-LD structured data found on any page.",
      "At least one readable JSON-LD block across all pages.",
      "None",
      {
        priority: CheckPriority.Critical,
        description: JsonLdPresentAudit.meta.guidance?.fix,
        code: `<script type="application/ld+json">
{
  "@context": "https://schema.org",
  "@type": "Organization",
  "name": "Your Company",
  "url": "https://yoursite.com",
  "logo": "https://yoursite.com/logo.png"
}
</script>`,
        docsUrl:
          "https://developers.google.com/search/docs/appearance/structured-data/intro-structured-data",
      },
    );
  }
}
