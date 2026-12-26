import { describe, it, expect } from "vitest";
import { defaultConfig } from "#core/audit-config";
import { planAudits } from "#core/audit-runner";
import { DataTablesAudit } from "./data-tables";
import {
  attributableFixture,
  mockCheckContext,
  shellSiteContext,
  mockPageContext,
  unreachedSiteContext,
} from "#core/__tests__/test-utils";
import { CheckStatus } from "#core/types";
import { AuditResultSchema } from "#core/schemas";

describe("DataTablesAudit", () => {
  const audit = new DataTablesAudit();

  // Absent artifact, absent verdict: a site without tables did nothing
  // wrong, and a pass would hand it free scored weight.
  it("is not applicable when a readable page has no tables", () => {
    const page = mockPageContext(
      "https://example.com",
      "<html><body><p>No tables</p></body></html>",
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.message ?? "").toContain("No data tables");
  });

  it("passes when all tables have <thead> and <th>", () => {
    const page = mockPageContext(
      "https://example.com",
      `<html><body><table>
        <thead><tr><th scope="col">Feature</th><th scope="col">Value</th></tr></thead>
        <tbody><tr><td>Speed</td><td>100ms</td></tr></tbody>
      </table></body></html>`,
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toContain("1/1");
  });

  it("warns when a majority but not all tables are structured", () => {
    const page = mockPageContext(
      "https://example.com",
      `<html><body>
        <table><thead><tr><th>A</th></tr></thead><tbody><tr><td>1</td></tr></tbody></table>
        <table><tbody><tr><th>RowHdr</th><td>2</td></tr></tbody></table>
        <table><tbody><tr><td>plain</td></tr></tbody></table>
      </body></html>`,
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.found).toContain("2/3");
  });

  it("fails when no table has proper header structure", () => {
    const page = mockPageContext(
      "https://example.com",
      "<html><body><table><tbody><tr><td>plain</td></tr></tbody></table></body></html>",
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.found).toContain("0/1");
  });

  // The scan may hold a readable page that is not this site's — a broker's
  // parking page, a foreign interstitial. Attribution is the gate's decision,
  // and the runner has to honour it rather than run this audit anyway.
  it("declines when no response can be attributed to this site", async () => {
    const { pages, rootFiles } = attributableFixture();
    const instance = new DataTablesAudit();
    const reached = instance.audit(mockCheckContext(pages, rootFiles));
    expect(reached.status, "the same input reached is judged").not.toBe(
      CheckStatus.NotApplicable,
    );

    const plan = planAudits(
      unreachedSiteContext(pages, rootFiles),
      defaultConfig,
    );
    expect(plan.runnable.map((entry) => entry.reg.meta.id)).not.toContain(
      DataTablesAudit.meta.id,
    );
    expect(
      plan.skipped.find((stub) => stub.id === DataTablesAudit.meta.id)?.status,
    ).toBe(CheckStatus.NotApplicable);
  });

  // A JS shell serves a head and an empty body. No table arrived, so "no data
  // tables" would be the scan reporting its own silence as the page's shape.
  it("declines a page that served no readable text", async () => {
    const { pages, rootFiles } = attributableFixture();
    const instance = new DataTablesAudit();
    const rendered = instance.audit(mockCheckContext(pages, rootFiles));
    expect(rendered.status, "the same input rendered is judged").not.toBe(
      CheckStatus.NotApplicable,
    );

    const shell = instance.audit(shellSiteContext());
    expect(shell.status).toBe(CheckStatus.NotApplicable);
  });

  const GOOD =
    "<table><thead><tr><th>A</th></tr></thead><tbody><tr><td>1</td></tr></tbody></table>";
  const BAD = "<table><tr><td>A</td></tr><tr><td>1</td></tr></table>";
  const judge = (body: string) =>
    audit.audit(
      mockCheckContext([
        mockPageContext(
          "https://example.test/",
          `<html><body>${body}</body></html>`,
        ),
      ]),
    );

  it("fails at exactly half structured and warns just above half", () => {
    const half = judge(GOOD + BAD);
    expect(half.status).toBe(CheckStatus.Fail);
    expect(half.found).toBe("1/2 properly structured tables");
    const above = judge(GOOD + GOOD + BAD);
    expect(above.status).toBe(CheckStatus.Warn);
    expect(above.found).toBe("2/3 properly structured tables");
    expect(AuditResultSchema.safeParse(half).success).toBe(true);
    expect(AuditResultSchema.safeParse(above).success).toBe(true);
  });

  it("accepts row headers in a bare <tr>, which the parser wraps in <tbody>", () => {
    const result = judge(
      "<table><tr><th>Speed</th><td>100ms</td></tr></table>",
    );
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("All 1 table(s)");
  });

  it("does not accept a <thead> of <td> cells", () => {
    const result = judge(
      "<table><thead><tr><td>A</td></tr></thead><tbody><tr><td>1</td></tr></tbody></table>",
    );
    expect(result.status).toBe(CheckStatus.Fail);
  });

  it("does not credit caption or colgroup without <th>", () => {
    const result = judge(
      "<table><caption>Prices</caption><colgroup><col></colgroup><tr><td>A</td></tr></table>",
    );
    expect(result.status).toBe(CheckStatus.Fail);
  });

  it("counts tables across every sampled page", () => {
    const result = audit.audit(
      mockCheckContext([
        mockPageContext(
          "https://example.test/a",
          `<html><body>${GOOD}</body></html>`,
        ),
        mockPageContext(
          "https://example.test/b",
          `<html><body>${BAD}</body></html>`,
        ),
      ]),
    );
    expect(result.found).toBe("1/2 properly structured tables");
  });

  // HTML-AAM maps role="presentation" / role="none" tables to no table role,
  // and Readability treats them as layout, so they are not data tables.
  it("does not count layout tables marked role=presentation or role=none", () => {
    const layoutOnly = judge(
      '<table role="presentation"><tr><td>nav</td></tr></table>' +
        '<table role="none"><tr><td>side</td></tr></table>',
    );
    expect(layoutOnly.status).toBe(CheckStatus.NotApplicable);
    const mixed = judge(
      GOOD + '<table role="presentation"><tr><td>layout</td></tr></table>',
    );
    expect(mixed.status).toBe(CheckStatus.Pass);
    expect(mixed.found).toBe("1/1 properly structured tables");
  });

  it("makes no unsourced claim about garbled extraction", () => {
    const result = judge(BAD);
    expect(result.status).toBe(CheckStatus.Fail);
    expect(DataTablesAudit.meta.description).not.toContain("garbled");
    expect(DataTablesAudit.meta.guidance?.impact ?? "").not.toContain(
      "garbled",
    );
    expect(JSON.stringify(result)).not.toContain("garbled");
  });

  it("does not throw on empty, malformed or huge markup", () => {
    const pages = [
      mockPageContext("https://example.test/a", ""),
      mockPageContext("https://example.test/b", "<table><th<tr><td"),
      mockPageContext(
        "https://example.test/c",
        `<html><body>${GOOD.repeat(3000)}</body></html>`,
      ),
    ];
    expect(() => audit.audit(mockCheckContext(pages))).not.toThrow();
  });
});
