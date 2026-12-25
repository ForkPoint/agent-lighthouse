import { describe, it, expect } from "vitest";
import { MetaRefreshAudit } from "./meta-refresh";
import { mockCheckContext } from "#core/__tests__/test-utils";
import { pageWithA11y, runA11yAudit } from "./_test-utils";
import { runA11yForHtml } from "./runner";
import { AuditTier, CheckStatus, EvidenceGrade } from "#core/types";
import { RuleStatus } from "./engine/rules";
import { AuditResultSchema } from "#core/schemas";
import { mockPageContext } from "#core/__tests__/test-utils";

describe("MetaRefreshAudit", () => {
  it("registers under the meta-refresh id with its dossier and grade", () => {
    expect(MetaRefreshAudit.meta.id).toBe("operability-safety/meta-refresh");
    expect(MetaRefreshAudit.meta.dossier).toBe(
      "docs/evidence/audits/operability-safety/meta-refresh.md",
    );
    expect(MetaRefreshAudit.meta.evidenceGrade).toBe(EvidenceGrade.A);
    expect(MetaRefreshAudit.meta.tier).toBe(AuditTier.Scored);
  });

  it("wires exactly its a11y rule(s)", () => {
    const ctx = mockCheckContext([
      pageWithA11y("https://example.com/", {
        "meta-refresh": { status: CheckStatus.Pass, nodes: [] },
      }),
    ]);
    const result = runA11yAudit(MetaRefreshAudit, ctx);
    expect(result.expected).toBe("accessibility rules pass: meta-refresh");
  });

  it("fails when the `meta-refresh` rule reports a violation", () => {
    const ctx = mockCheckContext([
      pageWithA11y("https://example.com/", {
        "meta-refresh": {
          status: CheckStatus.Fail,
          nodes: [{ target: "#offender", summary: "violation" }],
        },
      }),
    ]);
    const result = runA11yAudit(MetaRefreshAudit, ctx);
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.found).toContain("#offender");
  });

  it("passes when every constituent rule passes", () => {
    const ctx = mockCheckContext([
      pageWithA11y("https://example.com/", {
        "meta-refresh": { status: CheckStatus.Pass, nodes: [] },
      }),
    ]);
    expect(runA11yAudit(MetaRefreshAudit, ctx).status).toBe(CheckStatus.Pass);
  });

  it("is na when no constituent rule applies", () => {
    const ctx = mockCheckContext([
      pageWithA11y("https://example.com/", {
        "meta-refresh": { status: RuleStatus.Inapplicable, nodes: [] },
      }),
    ]);
    expect(runA11yAudit(MetaRefreshAudit, ctx).status).toBe(
      CheckStatus.NotApplicable,
    );
  });
});

describe("MetaRefreshAudit — evidence pass 2026-12-24", () => {
  const RULES = ["meta-refresh"];
  const url = "https://example.test/";
  const one = (
    status: string,
    nodes: { target: string; summary: string }[] = [],
  ) =>
    mockCheckContext([
      pageWithA11y(url, {
        "meta-refresh": { status, nodes } as never,
      }),
    ]);
  /** Run the real rule engine on `body`, then the audit on its result. */
  const engine = async (body: string) => {
    const html = `<!doctype html><html lang="en"><head><title>t</title>${body.startsWith("<meta") ? body : ""}</head><body>${body.startsWith("<meta") ? "<p>x</p>" : body}</body></html>`;
    const ctx = mockCheckContext([
      pageWithA11y(url, await runA11yForHtml(html, url, RULES)),
    ]);
    return runA11yAudit(MetaRefreshAudit, ctx);
  };

  it("warns when the rule is only incomplete", () => {
    const result = runA11yAudit(MetaRefreshAudit, one(RuleStatus.Incomplete));
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.found).toBe("Incomplete (needs review)");
  });

  it("passes when one page is incomplete and another passes", () => {
    const ctx = mockCheckContext([
      pageWithA11y(url, {
        "meta-refresh": { status: RuleStatus.Incomplete, nodes: [] },
      }),
      pageWithA11y("https://example.test/b", {
        "meta-refresh": { status: RuleStatus.Pass, nodes: [] },
      }),
    ]);
    expect(runA11yAudit(MetaRefreshAudit, ctx).status).toBe(CheckStatus.Pass);
  });

  it("lists at most five failing targets and points at the first failing page", () => {
    const nodes = Array.from({ length: 7 }, (_v, i) => ({
      target: `#n${i}`,
      summary: "v",
    }));
    const ctx = mockCheckContext([
      pageWithA11y(url, {
        "meta-refresh": { status: RuleStatus.Pass, nodes: [] },
      }),
      pageWithA11y("https://example.test/bad", {
        "meta-refresh": { status: RuleStatus.Fail, nodes },
      }),
    ]);
    const result = runA11yAudit(MetaRefreshAudit, ctx);
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.found).toContain("#n4");
    expect(result.found).not.toContain("#n5");
    expect(result.pageUrl).toBe("https://example.test/bad");
  });

  it("is notApplicable when no page carries rule results", () => {
    const ctx = mockCheckContext([
      mockPageContext(url, "<html><body></body></html>"),
    ]);
    expect(runA11yAudit(MetaRefreshAudit, ctx).status).toBe(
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
        MetaRefreshAudit,
        one(status, [{ target: "#x", summary: "v" }]),
      );
      expect(() => AuditResultSchema.parse(result)).not.toThrow();
    }
  });

  describe("with the real rule engine", () => {
    it("fails a 5-second refresh redirect", async () => {
      const result = await engine(
        '<meta http-equiv="refresh" content="5;url=/next">',
      );
      expect(result.status).toBe(CheckStatus.Fail);
    });
    it("passes an instant (0-second) redirect", async () => {
      const result = await engine(
        '<meta http-equiv="refresh" content="0;url=/next">',
      );
      expect(result.status).toBe(CheckStatus.Pass);
    });
    it("fails a refresh at the 72000-second cap", async () => {
      const result = await engine(
        '<meta http-equiv="refresh" content="72000">',
      );
      expect(result.status).toBe(CheckStatus.Fail);
    });
    it("passes a refresh beyond the 72000-second cap", async () => {
      const result = await engine(
        '<meta http-equiv="refresh" content="72001">',
      );
      expect(result.status).toBe(CheckStatus.Pass);
    });
    it("passes an unparseable content value", async () => {
      const result = await engine('<meta http-equiv="refresh" content="soon">');
      expect(result.status).toBe(CheckStatus.Pass);
    });
    it("matches http-equiv case-insensitively, as browsers do", async () => {
      const result = await engine(
        '<meta http-equiv="Refresh" content="5;url=/next">',
      );
      expect(result.status).toBe(CheckStatus.Fail);
    });

    it("is notApplicable on a page with no refresh", async () => {
      const result = await engine("<p>Static page.</p>");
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
