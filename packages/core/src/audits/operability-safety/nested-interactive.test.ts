import { describe, it, expect } from "vitest";
import { NestedInteractiveAudit } from "./nested-interactive";
import { mockCheckContext } from "#core/__tests__/test-utils";
import { pageWithA11y, runA11yAudit } from "./_test-utils";
import { runA11yForHtml } from "./runner";
import { AuditTier, CheckStatus, EvidenceGrade } from "#core/types";
import { RuleStatus } from "./engine/rules";
import { AuditResultSchema } from "#core/schemas";
import { mockPageContext } from "#core/__tests__/test-utils";

describe("NestedInteractiveAudit", () => {
  it("registers under the nested-interactive id with its dossier and grade", () => {
    expect(NestedInteractiveAudit.meta.id).toBe(
      "operability-safety/nested-interactive",
    );
    expect(NestedInteractiveAudit.meta.dossier).toBe(
      "docs/evidence/audits/operability-safety/nested-interactive.md",
    );
    expect(NestedInteractiveAudit.meta.evidenceGrade).toBe(EvidenceGrade.A);
    expect(NestedInteractiveAudit.meta.tier).toBe(AuditTier.Scored);
  });

  it("wires exactly its a11y rule(s)", () => {
    const ctx = mockCheckContext([
      pageWithA11y("https://example.com/", {
        "nested-interactive": { status: CheckStatus.Pass, nodes: [] },
      }),
    ]);
    const result = runA11yAudit(NestedInteractiveAudit, ctx);
    expect(result.expected).toBe(
      "accessibility rules pass: nested-interactive",
    );
  });

  it("fails when the `nested-interactive` rule reports a violation", () => {
    const ctx = mockCheckContext([
      pageWithA11y("https://example.com/", {
        "nested-interactive": {
          status: CheckStatus.Fail,
          nodes: [{ target: "#offender", summary: "violation" }],
        },
      }),
    ]);
    const result = runA11yAudit(NestedInteractiveAudit, ctx);
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.found).toContain("#offender");
  });

  it("passes when every constituent rule passes", () => {
    const ctx = mockCheckContext([
      pageWithA11y("https://example.com/", {
        "nested-interactive": { status: CheckStatus.Pass, nodes: [] },
      }),
    ]);
    expect(runA11yAudit(NestedInteractiveAudit, ctx).status).toBe(
      CheckStatus.Pass,
    );
  });

  it("is na when no constituent rule applies", () => {
    const ctx = mockCheckContext([
      pageWithA11y("https://example.com/", {
        "nested-interactive": { status: RuleStatus.Inapplicable, nodes: [] },
      }),
    ]);
    expect(runA11yAudit(NestedInteractiveAudit, ctx).status).toBe(
      CheckStatus.NotApplicable,
    );
  });
});

describe("NestedInteractiveAudit — evidence pass 2026-12-24", () => {
  const RULES = ["nested-interactive"];
  const url = "https://example.test/";
  const one = (
    status: string,
    nodes: { target: string; summary: string }[] = [],
  ) =>
    mockCheckContext([
      pageWithA11y(url, {
        "nested-interactive": { status, nodes } as never,
      }),
    ]);
  /** Run the real rule engine on `body`, then the audit on its result. */
  const engine = async (body: string) => {
    const html = `<!doctype html><html lang="en"><head><title>t</title>${body.startsWith("<meta") ? body : ""}</head><body>${body.startsWith("<meta") ? "<p>x</p>" : body}</body></html>`;
    const ctx = mockCheckContext([
      pageWithA11y(url, await runA11yForHtml(html, url, RULES)),
    ]);
    return runA11yAudit(NestedInteractiveAudit, ctx);
  };

  it("warns when the rule is only incomplete", () => {
    const result = runA11yAudit(
      NestedInteractiveAudit,
      one(RuleStatus.Incomplete),
    );
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.found).toBe("Incomplete (needs review)");
  });

  it("passes when one page is incomplete and another passes", () => {
    const ctx = mockCheckContext([
      pageWithA11y(url, {
        "nested-interactive": { status: RuleStatus.Incomplete, nodes: [] },
      }),
      pageWithA11y("https://example.test/b", {
        "nested-interactive": { status: RuleStatus.Pass, nodes: [] },
      }),
    ]);
    expect(runA11yAudit(NestedInteractiveAudit, ctx).status).toBe(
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
        "nested-interactive": { status: RuleStatus.Pass, nodes: [] },
      }),
      pageWithA11y("https://example.test/bad", {
        "nested-interactive": { status: RuleStatus.Fail, nodes },
      }),
    ]);
    const result = runA11yAudit(NestedInteractiveAudit, ctx);
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.found).toContain("#n4");
    expect(result.found).not.toContain("#n5");
    expect(result.pageUrl).toBe("https://example.test/bad");
  });

  it("is notApplicable when no page carries rule results", () => {
    const ctx = mockCheckContext([
      mockPageContext(url, "<html><body></body></html>"),
    ]);
    expect(runA11yAudit(NestedInteractiveAudit, ctx).status).toBe(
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
        NestedInteractiveAudit,
        one(status, [{ target: "#x", summary: "v" }]),
      );
      expect(() => AuditResultSchema.parse(result)).not.toThrow();
    }
  });

  describe("with the real rule engine", () => {
    it("fails a link nested inside a button", async () => {
      const result = await engine(
        '<button id="b">Buy <a href="/x">now</a></button>',
      );
      expect(result.status).toBe(CheckStatus.Fail);
      expect(result.found).toContain("#b");
    });
    it("passes a button holding only text and an icon", async () => {
      const result = await engine(
        '<button>Buy <svg aria-hidden="true"></svg></button>',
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
