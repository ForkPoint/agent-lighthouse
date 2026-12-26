import { allSchemas } from "#core/schema-fields";
import type { AuditMeta, AuditResult } from "#core/types";
import { Audit } from "#core/audit";
import type { CheckContext } from "#core/check-context";
import { weightForGrade } from "#core/scorer";

import {
  AuditTier,
  CheckPriority,
  EvidenceGrade,
  EvidenceKey,
  FixEffort,
  PageType,
  ScoreDisplayMode,
} from "#core/types";

const ORG_TYPES = [
  "Organization",
  "Corporation",
  "LocalBusiness",
  "Store",
  "OnlineStore",
  "OnlineBusiness",
  "EducationalOrganization",
  "GovernmentOrganization",
  "NGO",
  "NewsMediaOrganization",
  "MedicalOrganization",
  "SportsOrganization",
];

function matchesOrgType(schema: Record<string, unknown>): boolean {
  const t = schema["@type"];
  if (typeof t === "string")
    return (
      ORG_TYPES.includes(t) ||
      t.endsWith("Organization") ||
      t.endsWith("Store") ||
      t.endsWith("Business")
    );
  if (Array.isArray(t))
    return t.some(
      (item) =>
        typeof item === "string" &&
        (ORG_TYPES.includes(item) ||
          item.endsWith("Organization") ||
          item.endsWith("Store") ||
          item.endsWith("Business")),
    );
  return false;
}

function hasProps(obj: Record<string, unknown>, keys: string[]): string[] {
  return keys.filter((k) => !obj[k]);
}

export class OrganizationSchemaAudit extends Audit {
  static override meta: AuditMeta = {
    id: "structured-data/organization-schema",
    category: "structured-data",
    title: "Organization schema",
    failureTitle: "Organization schema",
    description:
      "AI agents use Organization schema to identify your brand, logo, and contact info. Without it, agents cannot confidently attribute content to your organization or display your branding in AI-generated answers. Add this JSON-LD to your homepage <head>.",
    scoreDisplayMode: ScoreDisplayMode.Ternary,
    weight: weightForGrade(EvidenceGrade.A, AuditTier.Scored),
    evidenceGrade: EvidenceGrade.A,
    tier: AuditTier.Scored,
    dossier: "docs/evidence/audits/structured-data/organization-schema.md",
    requires: [
      EvidenceKey.OriginReachable,
      EvidenceKey.UnblockedFetches,
      EvidenceKey.RenderedBody,
      EvidenceKey.SampleAdequate,
    ],
    applicablePageTypes: [PageType.Homepage],
    defaultPriority: CheckPriority.High,
    guidance: {
      impact:
        "Without Organization schema, AI agents cannot confidently attribute content to your brand or display your logo in AI-generated answers. Your organization becomes anonymous in AI recommendations, losing brand visibility and trust signals.",
      fix: "Add Organization JSON-LD to your homepage <head>. Include name, url, and logo at minimum. Optionally add sameAs links to social profiles and contactPoint for customer service.",
      code: `{
  "@context": "https://schema.org",
  "@type": "Organization",
  "name": "Your Company",
  "url": "https://yoursite.com",
  "logo": "https://yoursite.com/logo.png",
  "sameAs": [
    "https://twitter.com/yourcompany",
    "https://linkedin.com/company/yourcompany"
  ]
}`,
      effort: FixEffort.Trivial,
      docsUrl: "https://schema.org/Organization",
      tags: ["json-ld", "schema", "organization", "brand"],
    },
  };

  audit(ctx: CheckContext): AuditResult {
    const schemas = allSchemas(ctx.pages);
    const orgSchemas = schemas.filter((s) =>
      matchesOrgType(s as Record<string, unknown>),
    );

    if (orgSchemas.length === 0) {
      return this.fail(
        "No Organization schema found.",
        "Organization schema with name, url, and logo.",
        "None",
        {
          priority: CheckPriority.High,
          description:
            "AI agents use Organization schema to identify your brand, logo, and contact info. Without it, agents cannot confidently attribute content to your organization or display your branding in AI-generated answers. Add this JSON-LD to your homepage <head>.",
          code: `<script type="application/ld+json">
{
  "@context": "https://schema.org",
  "@type": "Organization",
  "name": "Your Company",
  "url": "https://yoursite.com",
  "logo": "https://yoursite.com/logo.png"
}
</script>`,
        },
      );
    }

    const requiredProps = ["name", "url", "logo"];
    // Judge the best-covered node, not `orgSchemas[0]`. The walk is deep, so
    // a stub such as `WebSite.publisher: { "@type": "Organization", name }`
    // can come before the page's complete Organization block; the site is
    // credited for its most complete markup instead.
    const missing = orgSchemas
      .map((s) => hasProps(s as Record<string, unknown>, requiredProps))
      .reduce((a, b) => (b.length < a.length ? b : a));
    const valid = missing.length === 0;

    if (valid) {
      return this.pass(
        "Organization schema found with name, url, and logo.",
        "Organization schema with name, url, and logo.",
        "Complete Organization schema",
      );
    }

    return this.warn(
      `Organization schema found but missing: ${missing.join(", ")}.`,
      "Organization schema with name, url, and logo.",
      `Organization schema missing ${missing.join(", ")}`,
      {
        priority: CheckPriority.High,
        description: `AI agents use Organization schema properties to identify your brand, display your logo, and link to your site. Missing properties (${missing.join(", ")}) reduce your organization's visibility in AI-generated answers. Add them to your existing Organization schema.`,
        code: `{
  "@context": "https://schema.org",
  "@type": "Organization",
  "name": "Your Company",
  "url": "https://yoursite.com",
  "logo": "https://yoursite.com/logo.png"
}`,
      },
    );
  }
}
