import { describe, it, expect } from "vitest";
import { TableHeadersAudit } from "./table-headers";
import { mockCheckContext } from "#core/__tests__/test-utils";
import { pageWithA11y, runA11yAudit } from "./_test-utils";
import { runA11yForHtml } from "./runner";
import { AuditTier, CheckStatus, EvidenceGrade } from "#core/types";
import { RuleStatus } from "./engine/rules";
import { AuditResultSchema } from "#core/schemas";
import { mockPageContext } from "#core/__tests__/test-utils";

describe("TableHeadersAudit", () => {
  it("registers under the table-headers id with its dossier and grade", () => {
    expect(TableHeadersAudit.meta.id).toBe("operability-safety/table-headers");
    expect(TableHeadersAudit.meta.dossier).toBe(
      "docs/evidence/audits/operability-safety/table-headers.md",
    );
    expect(TableHeadersAudit.meta.evidenceGrade).toBe(EvidenceGrade.B);
    expect(TableHeadersAudit.meta.tier).toBe(AuditTier.Scored);
  });

  it("wires exactly its a11y rule(s)", () => {
    const ctx = mockCheckContext([
      pageWithA11y("https://example.com/", {
        "td-has-header": { status: CheckStatus.Pass, nodes: [] },
        "th-has-data-cells": { status: CheckStatus.Pass, nodes: [] },
        "td-headers-attr": { status: CheckStatus.Pass, nodes: [] },
        "scope-attr-valid": { status: CheckStatus.Pass, nodes: [] },
      }),
    ]);
    const result = runA11yAudit(TableHeadersAudit, ctx);
    expect(result.expected).toBe(
      "accessibility rules pass: td-has-header, th-has-data-cells, td-headers-attr, scope-attr-valid",
    );
  });

  it("fails when the `td-has-header` rule reports a violation", () => {
    const ctx = mockCheckContext([
      pageWithA11y("https://example.com/", {
        "td-has-header": {
          status: CheckStatus.Fail,
          nodes: [{ target: "#offender", summary: "violation" }],
        },
        "th-has-data-cells": { status: CheckStatus.Pass, nodes: [] },
        "td-headers-attr": { status: CheckStatus.Pass, nodes: [] },
        "scope-attr-valid": { status: CheckStatus.Pass, nodes: [] },
      }),
    ]);
    const result = runA11yAudit(TableHeadersAudit, ctx);
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.found).toContain("#offender");
  });

  it("fails when the `th-has-data-cells` rule reports a violation", () => {
    const ctx = mockCheckContext([
      pageWithA11y("https://example.com/", {
        "td-has-header": { status: CheckStatus.Pass, nodes: [] },
        "th-has-data-cells": {
          status: CheckStatus.Fail,
          nodes: [{ target: "#offender", summary: "violation" }],
        },
        "td-headers-attr": { status: CheckStatus.Pass, nodes: [] },
        "scope-attr-valid": { status: CheckStatus.Pass, nodes: [] },
      }),
    ]);
    const result = runA11yAudit(TableHeadersAudit, ctx);
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.found).toContain("#offender");
  });

  it("fails when the `td-headers-attr` rule reports a violation", () => {
    const ctx = mockCheckContext([
      pageWithA11y("https://example.com/", {
        "td-has-header": { status: CheckStatus.Pass, nodes: [] },
        "th-has-data-cells": { status: CheckStatus.Pass, nodes: [] },
        "td-headers-attr": {
          status: CheckStatus.Fail,
          nodes: [{ target: "#offender", summary: "violation" }],
        },
        "scope-attr-valid": { status: CheckStatus.Pass, nodes: [] },
      }),
    ]);
    const result = runA11yAudit(TableHeadersAudit, ctx);
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.found).toContain("#offender");
  });

  it("fails when the `scope-attr-valid` rule reports a violation", () => {
    const ctx = mockCheckContext([
      pageWithA11y("https://example.com/", {
        "td-has-header": { status: CheckStatus.Pass, nodes: [] },
        "th-has-data-cells": { status: CheckStatus.Pass, nodes: [] },
        "td-headers-attr": { status: CheckStatus.Pass, nodes: [] },
        "scope-attr-valid": {
          status: CheckStatus.Fail,
          nodes: [{ target: "#offender", summary: "violation" }],
        },
      }),
    ]);
    const result = runA11yAudit(TableHeadersAudit, ctx);
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.found).toContain("#offender");
  });

  it("passes when every constituent rule passes", () => {
    const ctx = mockCheckContext([
      pageWithA11y("https://example.com/", {
        "td-has-header": { status: CheckStatus.Pass, nodes: [] },
        "th-has-data-cells": { status: CheckStatus.Pass, nodes: [] },
        "td-headers-attr": { status: CheckStatus.Pass, nodes: [] },
        "scope-attr-valid": { status: CheckStatus.Pass, nodes: [] },
      }),
    ]);
    expect(runA11yAudit(TableHeadersAudit, ctx).status).toBe(CheckStatus.Pass);
  });

  it("is na when no constituent rule applies", () => {
    const ctx = mockCheckContext([
      pageWithA11y("https://example.com/", {
        "td-has-header": { status: RuleStatus.Inapplicable, nodes: [] },
        "th-has-data-cells": { status: RuleStatus.Inapplicable, nodes: [] },
        "td-headers-attr": { status: RuleStatus.Inapplicable, nodes: [] },
        "scope-attr-valid": { status: RuleStatus.Inapplicable, nodes: [] },
      }),
    ]);
    expect(runA11yAudit(TableHeadersAudit, ctx).status).toBe(
      CheckStatus.NotApplicable,
    );
  });

  // Ported from the former _a11y.test.ts (aggregation cases).
  it("returns na when every constituent rule is inapplicable / unseen", () => {
    const ctx = mockCheckContext([
      pageWithA11y("https://example.com/", {
        "td-has-header": { status: RuleStatus.Inapplicable, nodes: [] },
        "th-has-data-cells": { status: RuleStatus.Inapplicable, nodes: [] },
      }),
    ]);
    const result = runA11yAudit(TableHeadersAudit, ctx);
    expect(result.status).toBe(CheckStatus.NotApplicable);
  });
});

describe("TableHeadersAudit — evidence pass 2026-12-24", () => {
  const RULES = [
    "td-has-header",
    "th-has-data-cells",
    "td-headers-attr",
    "scope-attr-valid",
  ];
  const url = "https://example.test/";
  const one = (
    status: string,
    nodes: { target: string; summary: string }[] = [],
  ) =>
    mockCheckContext([
      pageWithA11y(url, {
        "td-has-header": { status, nodes } as never,
        "th-has-data-cells": { status: RuleStatus.Inapplicable, nodes: [] },
        "td-headers-attr": { status: RuleStatus.Inapplicable, nodes: [] },
        "scope-attr-valid": { status: RuleStatus.Inapplicable, nodes: [] },
      }),
    ]);
  /** Run the real rule engine on `body`, then the audit on its result. */
  const engine = async (body: string) => {
    const html = `<!doctype html><html lang="en"><head><title>t</title>${body.startsWith("<meta") ? body : ""}</head><body>${body.startsWith("<meta") ? "<p>x</p>" : body}</body></html>`;
    const ctx = mockCheckContext([
      pageWithA11y(url, await runA11yForHtml(html, url, RULES)),
    ]);
    return runA11yAudit(TableHeadersAudit, ctx);
  };

  it("warns when the rule is only incomplete", () => {
    const result = runA11yAudit(TableHeadersAudit, one(RuleStatus.Incomplete));
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.found).toBe("Incomplete (needs review)");
  });

  it("passes when one page is incomplete and another passes", () => {
    const ctx = mockCheckContext([
      pageWithA11y(url, {
        "td-has-header": { status: RuleStatus.Incomplete, nodes: [] },
      }),
      pageWithA11y("https://example.test/b", {
        "td-has-header": { status: RuleStatus.Pass, nodes: [] },
      }),
    ]);
    expect(runA11yAudit(TableHeadersAudit, ctx).status).toBe(CheckStatus.Pass);
  });

  it("lists at most five failing targets and points at the first failing page", () => {
    const nodes = Array.from({ length: 7 }, (_v, i) => ({
      target: `#n${i}`,
      summary: "v",
    }));
    const ctx = mockCheckContext([
      pageWithA11y(url, {
        "td-has-header": { status: RuleStatus.Pass, nodes: [] },
      }),
      pageWithA11y("https://example.test/bad", {
        "td-has-header": { status: RuleStatus.Fail, nodes },
      }),
    ]);
    const result = runA11yAudit(TableHeadersAudit, ctx);
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.found).toContain("#n4");
    expect(result.found).not.toContain("#n5");
    expect(result.pageUrl).toBe("https://example.test/bad");
  });

  it("is notApplicable when no page carries rule results", () => {
    const ctx = mockCheckContext([
      mockPageContext(url, "<html><body></body></html>"),
    ]);
    expect(runA11yAudit(TableHeadersAudit, ctx).status).toBe(
      CheckStatus.NotApplicable,
    );
  });

  it("parses through AuditResultSchema on every verdict", () => {
    for (const status of [
      RuleStatus.Fail,
      RuleStatus.Pass,
      RuleStatus.Incomplete,
      RuleStatus.Inapplicable,
    ]) {
      const result = runA11yAudit(
        TableHeadersAudit,
        one(status, [{ target: "#x", summary: "v" }]),
      );
      expect(() => AuditResultSchema.parse(result)).not.toThrow();
    }
  });

  describe("with the real rule engine", () => {
    it("passes a table whose th cells label its data", async () => {
      const result = await engine(
        '<table><thead><tr><th scope="col">Size</th><th scope="col">Price</th></tr></thead><tbody><tr><td>S</td><td>9</td></tr></tbody></table>',
      );
      expect(result.status).toBe(CheckStatus.Pass);
    });
    it("fails a headers attribute that points at no cell", async () => {
      const result = await engine(
        '<table><tr><th id="h">Size</th></tr><tr><td id="c" headers="missing">S</td></tr></table>',
      );
      expect(result.status).toBe(CheckStatus.Fail);
    });
    it("fails an invalid scope value", async () => {
      const result = await engine(
        '<table><tr><th scope="sideways" id="s">Size</th></tr><tr><td>S</td></tr></table>',
      );
      expect(result.status).toBe(CheckStatus.Fail);
    });

    it("does not throw on an empty or malformed body", async () => {
      for (const body of ["", "<<<", "<table><tr><td", "\u0000\uFFFF"]) {
        const result = await engine(body);
        expect(result.status).toBeDefined();
      }
    });
  });
});
