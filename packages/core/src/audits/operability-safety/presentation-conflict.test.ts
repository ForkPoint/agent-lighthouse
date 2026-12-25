import { describe, it, expect } from "vitest";
import { PresentationConflictAudit } from "./presentation-conflict";
import { mockCheckContext } from "#core/__tests__/test-utils";
import { pageWithA11y, runA11yAudit } from "./_test-utils";
import { runA11yForHtml } from "./runner";
import { AuditTier, CheckStatus, EvidenceGrade } from "#core/types";
import { RuleStatus } from "./engine/rules";
import { AuditResultSchema } from "#core/schemas";
import { mockPageContext } from "#core/__tests__/test-utils";

describe("PresentationConflictAudit", () => {
  it("registers under the presentation-conflict id with its dossier and grade", () => {
    expect(PresentationConflictAudit.meta.id).toBe(
      "operability-safety/presentation-conflict",
    );
    expect(PresentationConflictAudit.meta.dossier).toBe(
      "docs/evidence/audits/operability-safety/presentation-conflict.md",
    );
    expect(PresentationConflictAudit.meta.evidenceGrade).toBe(EvidenceGrade.A);
    expect(PresentationConflictAudit.meta.tier).toBe(AuditTier.Scored);
  });

  it("wires exactly its a11y rule(s)", () => {
    const ctx = mockCheckContext([
      pageWithA11y("https://example.com/", {
        "presentation-role-conflict": { status: CheckStatus.Pass, nodes: [] },
      }),
    ]);
    const result = runA11yAudit(PresentationConflictAudit, ctx);
    expect(result.expected).toBe(
      "accessibility rules pass: presentation-role-conflict",
    );
  });

  it("fails when the `presentation-role-conflict` rule reports a violation", () => {
    const ctx = mockCheckContext([
      pageWithA11y("https://example.com/", {
        "presentation-role-conflict": {
          status: CheckStatus.Fail,
          nodes: [{ target: "#offender", summary: "violation" }],
        },
      }),
    ]);
    const result = runA11yAudit(PresentationConflictAudit, ctx);
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.found).toContain("#offender");
  });

  it("passes when every constituent rule passes", () => {
    const ctx = mockCheckContext([
      pageWithA11y("https://example.com/", {
        "presentation-role-conflict": { status: CheckStatus.Pass, nodes: [] },
      }),
    ]);
    expect(runA11yAudit(PresentationConflictAudit, ctx).status).toBe(
      CheckStatus.Pass,
    );
  });

  it("is na when no constituent rule applies", () => {
    const ctx = mockCheckContext([
      pageWithA11y("https://example.com/", {
        "presentation-role-conflict": {
          status: RuleStatus.Inapplicable,
          nodes: [],
        },
      }),
    ]);
    expect(runA11yAudit(PresentationConflictAudit, ctx).status).toBe(
      CheckStatus.NotApplicable,
    );
  });
});

describe("PresentationConflictAudit — evidence pass 2026-12-24", () => {
  const RULES = ["presentation-role-conflict"];
  const url = "https://example.test/";
  const one = (
    status: string,
    nodes: { target: string; summary: string }[] = [],
  ) =>
    mockCheckContext([
      pageWithA11y(url, {
        "presentation-role-conflict": { status, nodes } as never,
      }),
    ]);
  /** Run the real rule engine on `body`, then the audit on its result. */
  const engine = async (body: string) => {
    const html = `<!doctype html><html lang="en"><head><title>t</title>${body.startsWith("<meta") ? body : ""}</head><body>${body.startsWith("<meta") ? "<p>x</p>" : body}</body></html>`;
    const ctx = mockCheckContext([
      pageWithA11y(url, await runA11yForHtml(html, url, RULES)),
    ]);
    return runA11yAudit(PresentationConflictAudit, ctx);
  };

  it("warns when the rule is only incomplete", () => {
    const result = runA11yAudit(
      PresentationConflictAudit,
      one(RuleStatus.Incomplete),
    );
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.found).toBe("Incomplete (needs review)");
  });

  it("passes when one page is incomplete and another passes", () => {
    const ctx = mockCheckContext([
      pageWithA11y(url, {
        "presentation-role-conflict": {
          status: RuleStatus.Incomplete,
          nodes: [],
        },
      }),
      pageWithA11y("https://example.test/b", {
        "presentation-role-conflict": { status: RuleStatus.Pass, nodes: [] },
      }),
    ]);
    expect(runA11yAudit(PresentationConflictAudit, ctx).status).toBe(
      CheckStatus.Pass,
    );
  });

  it("lists at most five failing targets and points at the first failing page", () => {
    const nodes = Array.from({ length: 7 }, (_v, i) => ({
      target: `#n${i}`,
      summary: "v",
    }));
    const ctx = mockCheckContext([
      pageWithA11y(url, {
        "presentation-role-conflict": { status: RuleStatus.Pass, nodes: [] },
      }),
      pageWithA11y("https://example.test/bad", {
        "presentation-role-conflict": { status: RuleStatus.Fail, nodes },
      }),
    ]);
    const result = runA11yAudit(PresentationConflictAudit, ctx);
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.found).toContain("#n4");
    expect(result.found).not.toContain("#n5");
    expect(result.pageUrl).toBe("https://example.test/bad");
  });

  it("is notApplicable when no page carries rule results", () => {
    const ctx = mockCheckContext([
      mockPageContext(url, "<html><body></body></html>"),
    ]);
    expect(runA11yAudit(PresentationConflictAudit, ctx).status).toBe(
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
        PresentationConflictAudit,
        one(status, [{ target: "#x", summary: "v" }]),
      );
      expect(() => AuditResultSchema.parse(result)).not.toThrow();
    }
  });

  describe("with the real rule engine", () => {
    it("fails a focusable element marked presentational", async () => {
      const result = await engine(
        '<img id="i" src="x.png" alt="" role="presentation" tabindex="0">',
      );
      expect(result.status).toBe(CheckStatus.Fail);
      expect(result.found).toContain("#i");
    });
    it("passes a presentational image with no conflict", async () => {
      const result = await engine(
        '<img src="x.png" alt="" role="presentation">',
      );
      expect(result.status).toBe(CheckStatus.Pass);
    });

    it("does not throw on an empty or malformed body", async () => {
      for (const body of ["", "<<<", "<table><tr><td", "\u0000\uFFFF"]) {
        const result = await engine(body);
        expect(result.status).toBeDefined();
      }
    });
  });
});
