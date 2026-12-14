import type { AuditMeta, AuditResult } from "#core/types";
import { Audit } from "#core/audit";
import type { CheckContext } from "#core/check-context";
import {
  JSON_LD_REPAIR,
  summarizeMalformedJsonLd,
} from "#core/json-ld-diagnostics";
import { weightForGrade } from "#core/scorer";
import { flattenJsonLd } from "#core/parser";
import {
  AuditTier,
  CheckPriority,
  EvidenceGrade,
  EvidenceKey,
  FixEffort,
  ScoreDisplayMode,
} from "#core/types";

export class SchemaValidationAudit extends Audit {
  static override meta: AuditMeta = {
    id: "structured-data/schema-validation",
    category: "structured-data",
    title: "Schema validation",
    failureTitle: "Schema validation",
    description:
      "Checks JSON-LD script syntax and whether readable structured-data entities declare @context and @type.",
    scoreDisplayMode: ScoreDisplayMode.Binary,
    weight: weightForGrade(EvidenceGrade.A, AuditTier.Scored),
    evidenceGrade: EvidenceGrade.A,
    tier: AuditTier.Scored,
    dossier: "docs/evidence/audits/structured-data/schema-validation.md",
    requires: [
      EvidenceKey.OriginReachable,
      EvidenceKey.UnblockedFetches,
      EvidenceKey.RenderedBody,
      EvidenceKey.SampleAdequate,
    ],
    defaultPriority: CheckPriority.Critical,
    guidance: {
      impact:
        "Malformed JSON-LD scripts cannot be read as JSON documents. A context maps entity properties to a vocabulary, and a type identifies the kind of entity being described.",
      fix: 'Ensure each top-level entity has an active "@context" and the "@type" that describes it. An @graph can share its context with child entities.',
      code: `<script type="application/ld+json">
{
  "@context": "https://schema.org",
  "@type": "WebPage",
  "name": "Page Title",
  "description": "Page description"
}
</script>`,
      effort: FixEffort.Trivial,
      docsUrl: "https://json-ld.org/spec/latest/json-ld/",
      tags: ["json-ld", "schema", "validation", "foundation"],
    },
  };

  audit(ctx: CheckContext): AuditResult {
    // Keep each block tied to the page it came from, so a failure can name
    // *which* blocks (by @type) and *where* they are — not just a count.
    // `@graph` containers are JSON-LD document wrappers, not schema entities:
    // they legitimately carry only @context + @graph and no @type, so they must
    // not be validated as blocks (their children are flattened out separately).
    const flat: Array<{ obj: Record<string, unknown>; pageUrl: string }> = [];
    for (const p of ctx.pages) {
      for (const b of flattenJsonLd(p.structuredData ?? p.jsonLd)) {
        const obj = b as Record<string, unknown>;
        if ("@graph" in obj) continue;
        // Pure node references (e.g. `{ "@id": "..." }`) are references, not entity blocks
        const keys = Object.keys(obj);
        if (
          !obj["@type"] &&
          keys.every((k) => k === "@id" || k === "@context")
        ) {
          continue;
        }
        flat.push({ obj, pageUrl: p.url });
      }
    }

    const invalid = flat.filter(({ obj }) => !obj["@context"] || !obj["@type"]);
    const malformed = summarizeMalformedJsonLd(ctx.pages);
    if (malformed.count > 0) {
      const validEntities = flat.length - invalid.length;
      const readable =
        flat.length === 0
          ? "No readable entities to validate"
          : `${validEntities}/${flat.length} readable entities valid`;
      return this.fail(
        `${malformed.message} ${readable}.`,
        "Readable JSON-LD scripts and checked entities with @context and @type.",
        `${malformed.count} malformed. ${readable}`,
        { priority: CheckPriority.Critical, description: JSON_LD_REPAIR },
        malformed.firstPageUrl,
      );
    }

    if (flat.length === 0) {
      return this.fail(
        "No JSON-LD blocks to validate.",
        "All JSON-LD blocks have @context and @type.",
        "No JSON-LD blocks found.",
        {
          priority: CheckPriority.Critical,
          description:
            'AI agents parse @context and @type to determine the schema vocabulary and entity type. Without these properties, the JSON-LD block is meaningless to any machine reader. Ensure every JSON-LD block includes "@context": "https://schema.org" and a valid @type.',
          code: `<script type="application/ld+json">
{
  "@context": "https://schema.org",
  "@type": "WebPage",
  "name": "Page Title"
}
</script>`,
        },
      );
    }

    if (invalid.length === 0) {
      return this.pass(
        `All ${flat.length} schema block(s) have valid @context and @type.`,
        "All JSON-LD blocks have @context and @type.",
        `${flat.length}/${flat.length} valid`,
      );
    }

    // Name the offenders — "<@type> on <path>" — deduped and capped so the
    // one-line reason stays scannable in the report.
    const offenders = [
      ...new Set(
        invalid.map(
          ({ obj, pageUrl }) =>
            `${schemaType(obj["@type"])} on ${pathOf(pageUrl)}`,
        ),
      ),
    ];
    const shown = offenders.slice(0, 4).join(", ");
    const more = offenders.length > 4 ? ` +${offenders.length - 4} more` : "";

    return this.fail(
      `${invalid.length} of ${flat.length} schema block(s) missing @context or @type — ${shown}${more}.`,
      "All JSON-LD blocks have @context and @type.",
      `${flat.length - invalid.length}/${flat.length} valid`,
      {
        priority: CheckPriority.High,
        description: SchemaValidationAudit.meta.guidance?.fix,
        code: `"@context": "https://schema.org",
"@type": "WebPage"`,
      },
    );
  }
}

/** Short label for a JSON-LD `@type` (first of an array; last path segment). */
function schemaType(type: unknown): string {
  const t = Array.isArray(type)
    ? type.find((v) => typeof v === "string" && v)
    : type;
  if (typeof t === "string" && t.trim()) return t.split(/[/#]/).pop() || t;
  return "(untyped)";
}

/** Path portion of a page URL, for compact "on /path" labels. */
function pathOf(url: string): string {
  try {
    return new URL(url).pathname || "/";
  } catch {
    return url;
  }
}
