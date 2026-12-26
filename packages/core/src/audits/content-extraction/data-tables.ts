import type { AuditMeta, AuditResult } from "#core/types";
import { Audit } from "#core/audit";
import type { CheckContext } from "#core/check-context";
import { weightForGrade } from "#core/scorer";
import { scanReadPageText, unreadPageTextReason } from "#core/scan-evidence";
import {
  AuditTier,
  CheckPriority,
  EvidenceGrade,
  EvidenceKey,
  FixEffort,
  ScoreDisplayMode,
} from "#core/types";

// Worded to what the dossier documents: Readability classifies a table with
// <th> or <thead> as data and keeps it, and the accessibility tree maps <th>
// to a header role. No source measures the effect on answers, so the text
// claims no extraction failure.
const TABLE_DESCRIPTION =
  "Content extractors such as Mozilla Readability treat a table with <th> or <thead> as a data table and keep it, while a table without them may be removed as layout. In the accessibility tree, <th> becomes a column or row header, so each cell keeps its header.";

// HTML-AAM gives a table with role="presentation" or role="none" no table
// role, and Readability treats it as layout. It is not a data table, so it
// neither earns nor costs the site anything here.
const LAYOUT_ROLES = new Set(["presentation", "none"]);

export class DataTablesAudit extends Audit {
  static override meta: AuditMeta = {
    id: "content-extraction/data-tables",
    category: "content-extraction",
    title: "Data tables properly structured",
    failureTitle: "Data tables properly structured",
    description: TABLE_DESCRIPTION,
    scoreDisplayMode: ScoreDisplayMode.Ternary,
    weight: weightForGrade(EvidenceGrade.B, AuditTier.Scored),
    evidenceGrade: EvidenceGrade.B,
    tier: AuditTier.Scored,
    dossier: "docs/evidence/audits/content-extraction/data-tables.md",
    requires: [
      EvidenceKey.OriginReachable,
      EvidenceKey.UnblockedFetches,
      EvidenceKey.RenderedBody,
      EvidenceKey.SampleAdequate,
    ],
    defaultPriority: CheckPriority.Medium,
    guidance: {
      impact:
        "Mozilla Readability keeps a table that carries <th> or <thead> as data, and may remove a table without them as layout before the text reaches a model. The accessibility tree maps <th> to a column or row header, so header-to-cell association survives. No source measures the effect on answer accuracy.",
      fix: "Add a <thead> section containing a <tr> with <th> elements for each column header. Place data rows inside a <tbody> section. Use the scope attribute on <th> elements for complex tables with row and column headers.",
      code: '<table>\n  <thead>\n    <tr><th scope="col">Feature</th><th scope="col">Value</th></tr>\n  </thead>\n  <tbody>\n    <tr><td>Speed</td><td>100ms</td></tr>\n  </tbody>\n</table>',
      effort: FixEffort.Easy,
      docsUrl:
        "https://developer.mozilla.org/en-US/docs/Web/HTML/Element/table",
      tags: ["tables", "structure", "semantic", "html"],
    },
  };

  audit(ctx: CheckContext): AuditResult {
    let totalTables = 0;
    let properTables = 0;

    for (const page of ctx.pages) {
      const $ = page.$;
      $("table").each((_, el) => {
        // ARIA takes the first token of a role list as the element's role.
        const role =
          ($(el).attr("role") ?? "").trim().toLowerCase().split(/\s+/)[0] ?? "";
        if (LAYOUT_ROLES.has(role)) return;
        totalTables++;
        const hasTh = $(el).find("th").length > 0;
        const hasThead = $(el).find("thead").length > 0;
        // Accept tables with th in thead (column headers) or tbody (row headers)
        if (hasTh && (hasThead || $(el).find("tbody th").length > 0))
          properTables++;
      });
    }

    if (totalTables === 0) {
      // A shell serves an empty body, so "no tables" is the scan finding
      // nothing to look at rather than the page having nothing to fix.
      if (!scanReadPageText(ctx.evidence)) {
        return this.notApplicable(
          "The scanned page served no readable text, so it held no tables to judge.",
          "Tables have <thead> and <th> elements",
          unreadPageTextReason(ctx.evidence),
        );
      }
      // Absent artifact, absent verdict: a site with no data tables never
      // needed the convention, and a pass would give it free scored weight.
      return this.notApplicable(
        "No data tables found on the sampled pages.",
        "Tables have <thead> and <th> elements",
        "No <table> elements other than layout tables",
      );
    }

    const allProper = properTables === totalTables;
    const majorityProper = properTables > totalTables / 2;

    if (allProper) {
      return this.pass(
        `All ${totalTables} table(s) have proper <thead> and <th> structure.`,
        "All <table> elements have <thead> and <th>",
        `${properTables}/${totalTables} properly structured tables`,
      );
    }

    if (majorityProper) {
      return this.warn(
        `${properTables}/${totalTables} table(s) have proper <thead> and <th> structure.`,
        "All <table> elements have <thead> and <th>",
        `${properTables}/${totalTables} properly structured tables`,
        {
          priority: CheckPriority.Medium,
          description: TABLE_DESCRIPTION,
          code: "<table>\n  <thead><tr><th>Feature</th><th>Value</th></tr></thead>\n  <tbody><tr><td>Speed</td><td>100ms</td></tr></tbody>\n</table>",
        },
      );
    }

    return this.fail(
      `${properTables}/${totalTables} table(s) have proper <thead> and <th> structure.`,
      "All <table> elements have <thead> and <th>",
      `${properTables}/${totalTables} properly structured tables`,
      {
        priority: CheckPriority.Medium,
        description: TABLE_DESCRIPTION,
        code: "<table>\n  <thead><tr><th>Feature</th><th>Value</th></tr></thead>\n  <tbody><tr><td>Speed</td><td>100ms</td></tr></tbody>\n</table>",
      },
    );
  }
}
