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
    // Only top-level entities and `@graph` members are judged: the graded
    // mechanism (a block with no active context yields no statements) holds
    // for those, while JSON-LD 1.1 makes `@type` optional on nested property
    // values such as an `offers` map. See the dossier's Counter-evidence.
    const flat: Array<{
      obj: Record<string, unknown>;
      pageUrl: string;
      hasContext: boolean;
    }> = [];
    for (const p of ctx.pages) {
      for (const { obj, hasContext } of topLevelEntities(p.jsonLd)) {
        // Pure node references (e.g. `{ "@id": "..." }`) are references, not entity blocks
        const keys = Object.keys(obj);
        if (
          !obj["@type"] &&
          keys.every((k) => k === "@id" || k === "@context")
        ) {
          continue;
        }
        flat.push({ obj, pageUrl: p.url, hasContext });
      }
    }

    const invalid = flat.filter(
      ({ obj, hasContext }) => !hasContext || !obj["@type"],
    );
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
      return this.notApplicable(
        "No JSON-LD blocks to validate.",
        "Readable JSON-LD entities with @context and @type.",
        "No checkable entities",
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

/**
 * Top-level JSON-LD entities with their active-context state: array members
 * and `@graph` members, never nested property values. Unlike `topLevelJsonLd`
 * in the parser, this does not write the inherited `@context` into the
 * objects, because the page's parsed JSON-LD is shared with later audits.
 * `@graph` wrappers are document containers, not entities, and value objects
 * (`@value`) are literals, so neither is returned.
 */
function topLevelEntities(
  blocks: object[],
): Array<{ obj: Record<string, unknown>; hasContext: boolean }> {
  const out: Array<{ obj: Record<string, unknown>; hasContext: boolean }> = [];
  const visit = (node: unknown, inherited: boolean): void => {
    if (Array.isArray(node)) {
      for (const item of node) visit(item, inherited);
      return;
    }
    if (!node || typeof node !== "object") return;
    const obj = node as Record<string, unknown>;
    const hasContext = Boolean(obj["@context"]) || inherited;
    if ("@graph" in obj) {
      visit(obj["@graph"], hasContext);
      return;
    }
    if ("@value" in obj) return;
    out.push({ obj, hasContext });
  };
  for (const block of blocks) visit(block, false);
  return out;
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
