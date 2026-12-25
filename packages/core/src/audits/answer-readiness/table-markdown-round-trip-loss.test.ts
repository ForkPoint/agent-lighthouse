import { describe, it, expect } from "vitest";
import { TableMarkdownRoundTripLossAudit } from "./table-markdown-round-trip-loss";
import { mockCheckContext, mockPageContext } from "#core/__tests__/test-utils";
import { expectNotApplicableOnEmpty } from "#core/tests/na-contract";
import type { CheckContext } from "#core/check-context";
import { AuditTier, CheckStatus, EvidenceGrade } from "#core/types";
import { AuditResultSchema } from "#core/schemas";

/** A page whose main content is `markup`. */
function page(markup: string): CheckContext {
  return mockCheckContext([
    mockPageContext(
      "https://example.com/",
      `<html><body><main>${markup}</main></body></html>`,
    ),
  ]);
}

const CLEAN = `<table>
  <tr><th>Plan</th><th>Price</th></tr>
  <tr><td>Starter</td><td>29 USD</td></tr>
  <tr><td>Team</td><td>99 USD</td></tr>
</table>`;

describe("TableMarkdownRoundTripLossAudit", () => {
  const audit = new TableMarkdownRoundTripLossAudit();

  it("is notApplicable on an empty site", async () => {
    await expectNotApplicableOnEmpty(audit);
  });

  it("is notApplicable when the main content carries no data table", async () => {
    const result = audit.audit(
      page("<p>Prose only.</p><table><tr><td>one</td></tr></table>"),
    );
    expect(result.status).toBe(CheckStatus.NotApplicable);
  });

  it("round-trips cells that hold backslashes and pipes", async () => {
    const result = audit.audit(
      page(`<table>
  <tr><th>Path</th><th>Rule</th></tr>
  <tr><td>C:\\data\\</td><td>a|b</td></tr>
  <tr><td>\\|</td><td>x\\y</td></tr>
</table>`),
    );
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("passes a clean two-column table with zero loss", async () => {
    const result = audit.audit(page(CLEAN));
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.details?.["lostCells"]).toBe(0);
    expect(result.details?.["score"]).toBe(1);
  });

  // GFM has no colspan: the second column it headed comes back empty.
  it("reports a spanned header by coordinate and cell text", async () => {
    const result = audit.audit(
      page(`<table>
        <tr><th colspan="2">Revenue</th><th>Region</th></tr>
        <tr><td>2025</td><td>2026</td><td>EMEA</td></tr>
      </table>`),
    );
    expect(result.details?.["lostCells"]).toBe(1);
    const findings = result.details?.["findings"] as string[];
    expect(findings[0]).toContain("row 1, column 2");
    expect(findings[0]).toContain("Revenue");
  });

  it("fails a table with no header cell and two numeric columns", async () => {
    const result = audit.audit(
      page(`<table>
        <tr><td>2024</td><td>1200</td><td>Berlin</td></tr>
        <tr><td>2025</td><td>1450</td><td>Lisbon</td></tr>
        <tr><td>2026</td><td>1610</td><td>Dublin</td></tr>
      </table>`),
    );
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.details?.["headerlessNumericTables"]).toBe(1);
    expect((result.details!["findings"] as string[]).join(" ")).toContain(
      "no header cell",
    );
  });

  it("fails a table whose currency lives only in the caption", async () => {
    const result = audit.audit(
      page(`<table>
        <caption>Monthly price in $</caption>
        <tr><th>Plan</th><th>Price</th></tr>
        <tr><td>Starter</td><td>29</td></tr>
        <tr><td>Team</td><td>99</td></tr>
      </table>`),
    );
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.details?.["strandedUnitTables"]).toBe(1);
    expect((result.details!["findings"] as string[]).join(" ")).toContain(
      "arrive unitless",
    );
  });

  it("reports a paragraph or list inside a cell", async () => {
    const result = audit.audit(
      page(`<table>
        <tr><th>Plan</th><th>What you get</th></tr>
        <tr><td>Team</td><td><ul><li>Ten seats</li><li>Audit log</li></ul></td></tr>
      </table>`),
    );
    expect(result.details?.["blockContentCells"]).toBe(1);
    expect((result.details!["findings"] as string[]).join(" ")).toContain(
      "block content",
    );
  });

  it("reports a row whose cell count differs from the header", async () => {
    const result = audit.audit(
      page(`<table>
        <tr><th>Plan</th><th>Price</th><th>Region</th></tr>
        <tr><td>Starter</td><td>29 USD</td></tr>
        <tr><td>Team</td><td>99 USD</td><td>EMEA</td></tr>
      </table>`),
    );
    expect(result.details?.["raggedRows"]).toBe(1);
    expect((result.details!["findings"] as string[]).join(" ")).toContain(
      "declares 2 cell(s)",
    );
  });

  it("scores tables with zero loss over all main-content tables", async () => {
    const result = audit.audit(
      page(`${CLEAN}<table>
        <tr><th colspan="2">Revenue</th></tr>
        <tr><td>2025</td><td>2026</td></tr>
      </table>`),
    );
    expect(result.details?.["tables"]).toBe(2);
    expect(result.details?.["survivingTables"]).toBe(1);
    expect(result.details?.["score"]).toBe(0.5);
    expect(result.displayValue).toBe("1/2 tables survive");
  });

  it("is a scored grade B audit", () => {
    const { meta } = TableMarkdownRoundTripLossAudit;
    expect(meta.evidenceGrade).toBe(EvidenceGrade.B);
    expect(meta.tier).toBe(AuditTier.Scored);
    expect(meta.weight).toBeCloseTo(0.6);
  });
  const SPANNED = `<table>
    <tr><th colspan="2">Revenue</th><th>Region</th></tr>
    <tr><td>North</td><td>South</td><td>EMEA</td></tr>
  </table>`;

  it("warns at exactly half the tables surviving", () => {
    const result = audit.audit(page(CLEAN + SPANNED));
    expect(result.details?.["score"]).toBe(0.5);
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toBe(
      "1 of 2 table(s) lose cells on the way to markdown.",
    );
  });

  it("fails when fewer than half the tables survive", () => {
    const result = audit.audit(page(CLEAN + SPANNED + SPANNED));
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toBe(
      "Only 1 of 3 table(s) survive conversion to markdown.",
    );
    expect(result.displayValue).toBe("1/3 tables survive");
    expect(() => AuditResultSchema.parse(result)).not.toThrow();
  });

  it("does not take a single-row table as a data grid", () => {
    const result = audit.audit(
      page("<table><tr><th>Plan</th><th>Price</th></tr></table>"),
    );
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.found).toContain("none of them a data grid");
  });

  it("reports a nested table", () => {
    const result = audit.audit(
      page(`<table>
        <tr><th>Plan</th><th>Detail</th></tr>
        <tr><td>Starter</td><td><table><tr><td>a</td><td>b</td></tr></table></td></tr>
        <tr><td>Team</td><td>plain</td></tr>
      </table>`),
    );
    const findings = ((result.details?.["findings"] ?? []) as string[]).join(
      " ",
    );
    expect(findings).toContain("nested table");
    expect(result.status).not.toBe(CheckStatus.Pass);
  });

  it("does not throw on a huge colspan", () => {
    const result = audit.audit(
      page(`<table>
        <tr><th colspan="100000">Wide</th></tr>
        <tr><td>1</td><td>2</td></tr>
        <tr><td>3</td><td>4</td></tr>
      </table>`),
    );
    expect(Object.values(CheckStatus)).toContain(result.status);
  });
});
