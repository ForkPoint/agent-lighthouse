import { describe, it, expect } from "vitest";
import { LabelAudit } from "./label";
import { mockCheckContext } from "#core/__tests__/test-utils";
import { pageWithA11y, runA11yAudit } from "./_test-utils";
import { runA11yForHtml } from "./runner";
import { AuditTier, CheckStatus, EvidenceGrade } from "#core/types";
import { RuleStatus } from "./engine/rules";
import { AuditResultSchema } from "#core/schemas";
import { mockPageContext } from "#core/__tests__/test-utils";

describe("LabelAudit", () => {
  it("registers under the label id with its dossier and grade", () => {
    expect(LabelAudit.meta.id).toBe("operability-safety/label");
    expect(LabelAudit.meta.dossier).toBe(
      "docs/evidence/audits/operability-safety/label.md",
    );
    expect(LabelAudit.meta.evidenceGrade).toBe(EvidenceGrade.A);
    expect(LabelAudit.meta.tier).toBe(AuditTier.Scored);
  });

  it("wires exactly its a11y rule(s)", () => {
    const ctx = mockCheckContext([
      pageWithA11y("https://example.com/", {
        label: { status: CheckStatus.Pass, nodes: [] },
        "select-name": { status: CheckStatus.Pass, nodes: [] },
      }),
    ]);
    const result = runA11yAudit(LabelAudit, ctx);
    expect(result.expected).toBe(
      "accessibility rules pass: label, select-name",
    );
  });

  it("fails when the `label` rule reports a violation", () => {
    const ctx = mockCheckContext([
      pageWithA11y("https://example.com/", {
        label: {
          status: CheckStatus.Fail,
          nodes: [{ target: "#offender", summary: "violation" }],
        },
        "select-name": { status: CheckStatus.Pass, nodes: [] },
      }),
    ]);
    const result = runA11yAudit(LabelAudit, ctx);
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.found).toContain("#offender");
  });

  it("fails when the `select-name` rule reports a violation", () => {
    const ctx = mockCheckContext([
      pageWithA11y("https://example.com/", {
        label: { status: CheckStatus.Pass, nodes: [] },
        "select-name": {
          status: CheckStatus.Fail,
          nodes: [{ target: "#offender", summary: "violation" }],
        },
      }),
    ]);
    const result = runA11yAudit(LabelAudit, ctx);
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.found).toContain("#offender");
  });

  it("passes when every constituent rule passes", () => {
    const ctx = mockCheckContext([
      pageWithA11y("https://example.com/", {
        label: { status: CheckStatus.Pass, nodes: [] },
        "select-name": { status: CheckStatus.Pass, nodes: [] },
      }),
    ]);
    expect(runA11yAudit(LabelAudit, ctx).status).toBe(CheckStatus.Pass);
  });

  it("is na when no constituent rule applies", () => {
    const ctx = mockCheckContext([
      pageWithA11y("https://example.com/", {
        label: { status: RuleStatus.Inapplicable, nodes: [] },
        "select-name": { status: RuleStatus.Inapplicable, nodes: [] },
      }),
    ]);
    expect(runA11yAudit(LabelAudit, ctx).status).toBe(
      CheckStatus.NotApplicable,
    );
  });
});

describe("LabelAudit — evidence pass 2026-12-24", () => {
  const RULES = ["label", "select-name"];
  const url = "https://example.test/";
  const one = (
    status: string,
    nodes: { target: string; summary: string }[] = [],
  ) =>
    mockCheckContext([
      pageWithA11y(url, {
        label: { status, nodes } as never,
        "select-name": { status: RuleStatus.Inapplicable, nodes: [] },
      }),
    ]);
  /** Run the real rule engine on `body`, then the audit on its result. */
  const engine = async (body: string) => {
    const html = `<!doctype html><html lang="en"><head><title>t</title>${body.startsWith("<meta") ? body : ""}</head><body>${body.startsWith("<meta") ? "<p>x</p>" : body}</body></html>`;
    const ctx = mockCheckContext([
      pageWithA11y(url, await runA11yForHtml(html, url, RULES)),
    ]);
    return runA11yAudit(LabelAudit, ctx);
  };

  it("warns when the rule is only incomplete", () => {
    const result = runA11yAudit(LabelAudit, one(RuleStatus.Incomplete));
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.found).toBe("Incomplete (needs review)");
  });

  it("passes when one page is incomplete and another passes", () => {
    const ctx = mockCheckContext([
      pageWithA11y(url, {
        label: { status: RuleStatus.Incomplete, nodes: [] },
      }),
      pageWithA11y("https://example.test/b", {
        label: { status: RuleStatus.Pass, nodes: [] },
      }),
    ]);
    expect(runA11yAudit(LabelAudit, ctx).status).toBe(CheckStatus.Pass);
  });

  it("lists at most five failing targets and points at the first failing page", () => {
    const nodes = Array.from({ length: 7 }, (_v, i) => ({
      target: `#n${i}`,
      summary: "v",
    }));
    const ctx = mockCheckContext([
      pageWithA11y(url, { label: { status: RuleStatus.Pass, nodes: [] } }),
      pageWithA11y("https://example.test/bad", {
        label: { status: RuleStatus.Fail, nodes },
      }),
    ]);
    const result = runA11yAudit(LabelAudit, ctx);
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.found).toContain("#n4");
    expect(result.found).not.toContain("#n5");
    expect(result.pageUrl).toBe("https://example.test/bad");
  });

  it("is notApplicable when no page carries rule results", () => {
    const ctx = mockCheckContext([
      mockPageContext(url, "<html><body></body></html>"),
    ]);
    expect(runA11yAudit(LabelAudit, ctx).status).toBe(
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
        LabelAudit,
        one(status, [{ target: "#x", summary: "v" }]),
      );
      expect(() => AuditResultSchema.parse(result)).not.toThrow();
    }
  });

  describe("with the real rule engine", () => {
    it("fails an unlabeled text input", async () => {
      const result = await engine('<form><input type="text" id="q"></form>');
      expect(result.status).toBe(CheckStatus.Fail);
      expect(result.found).toContain("#q");
    });
    it("passes an input named by <label for>", async () => {
      const result = await engine(
        '<label for="e">Email</label><input id="e" type="email">',
      );
      expect(result.status).toBe(CheckStatus.Pass);
    });
    it("passes an input named by aria-label", async () => {
      const result = await engine('<input type="text" aria-label="Search">');
      expect(result.status).toBe(CheckStatus.Pass);
    });
    it("fails an unnamed <select> through select-name", async () => {
      const result = await engine('<select id="s"><option>A</option></select>');
      expect(result.status).toBe(CheckStatus.Fail);
      expect(result.found).toContain("#s");
    });
    it("is notApplicable when the only input is hidden", async () => {
      const result = await engine('<input type="hidden" name="t" value="1">');
      expect(result.status).toBe(CheckStatus.NotApplicable);
    });

    it("does not throw on an empty or malformed body", async () => {
      for (const body of ["", "<<<", "<table><tr><td", "\u0000\uFFFF"]) {
        const result = await engine(body);
        expect(result.status).toBeDefined();
      }
    });
  });
});
