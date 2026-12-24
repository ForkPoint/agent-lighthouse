import { describe, it, expect } from "vitest";
import { LandmarkUniqueAudit } from "./landmark-unique";
import { mockCheckContext } from "#core/__tests__/test-utils";
import { pageWithA11y, runA11yAudit } from "./_test-utils";
import { runA11yForHtml } from "./runner";
import { AuditTier, CheckStatus, EvidenceGrade } from "#core/types";
import { RuleStatus } from "./engine/rules";
import { AuditResultSchema } from "#core/schemas";
import { mockPageContext } from "#core/__tests__/test-utils";

const doc = (body: string) =>
  `<!doctype html><html lang="en"><head><title>t</title></head><body>${body}</body></html>`;

/** Run the real rule engine for the one rule this audit wires. */
const landmarkRule = async (body: string) =>
  (
    await runA11yForHtml(doc(body), "https://example.com/", ["landmark-unique"])
  )["landmark-unique"];

describe("LandmarkUniqueAudit", () => {
  it("registers under the landmark-unique id with its dossier and grade", () => {
    expect(LandmarkUniqueAudit.meta.id).toBe(
      "operability-safety/landmark-unique",
    );
    expect(LandmarkUniqueAudit.meta.dossier).toBe(
      "docs/evidence/audits/operability-safety/landmark-unique.md",
    );
    expect(LandmarkUniqueAudit.meta.evidenceGrade).toBe(EvidenceGrade.A);
    expect(LandmarkUniqueAudit.meta.tier).toBe(AuditTier.Scored);
  });

  it("wires exactly its a11y rule(s)", () => {
    const ctx = mockCheckContext([
      pageWithA11y("https://example.com/", {
        "landmark-unique": { status: CheckStatus.Pass, nodes: [] },
      }),
    ]);
    const result = runA11yAudit(LandmarkUniqueAudit, ctx);
    expect(result.expected).toBe("accessibility rules pass: landmark-unique");
  });

  it("fails when the `landmark-unique` rule reports a violation", () => {
    const ctx = mockCheckContext([
      pageWithA11y("https://example.com/", {
        "landmark-unique": {
          status: CheckStatus.Fail,
          nodes: [{ target: "#offender", summary: "violation" }],
        },
      }),
    ]);
    const result = runA11yAudit(LandmarkUniqueAudit, ctx);
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.found).toContain("#offender");
  });

  it("passes when every constituent rule passes", () => {
    const ctx = mockCheckContext([
      pageWithA11y("https://example.com/", {
        "landmark-unique": { status: CheckStatus.Pass, nodes: [] },
      }),
    ]);
    expect(runA11yAudit(LandmarkUniqueAudit, ctx).status).toBe(
      CheckStatus.Pass,
    );
  });

  it("is na when no constituent rule applies", () => {
    const ctx = mockCheckContext([
      pageWithA11y("https://example.com/", {
        "landmark-unique": { status: RuleStatus.Inapplicable, nodes: [] },
      }),
    ]);
    expect(runA11yAudit(LandmarkUniqueAudit, ctx).status).toBe(
      CheckStatus.NotApplicable,
    );
  });

  // Absorbed from 7.3 (nav-aria-label): the nav-labelling signal is measured
  // here, by role + accessible name, over the real rule engine. These lock the
  // three behaviours 7.3's required fix asked for.
  describe("the absorbed <nav> signal (7.3)", () => {
    it("fails two <nav> landmarks that share the empty accessible name", async () => {
      const rule = await landmarkRule(
        '<nav><a href="/">a</a></nav><nav><a href="/b">b</a></nav>',
      );
      expect(rule?.status).toBe(CheckStatus.Fail);
      expect(rule?.nodes[0]?.target).toContain("nav");
    });

    it("passes two <nav> landmarks with distinct labels", async () => {
      const rule = await landmarkRule(
        '<nav aria-label="Primary"><a href="/">a</a></nav><nav aria-label="Footer"><a href="/b">b</a></nav>',
      );
      expect(rule?.status).toBe(CheckStatus.Pass);
    });

    it("does not punish a single unlabeled <nav> — nothing is ambiguous", async () => {
      const rule = await landmarkRule('<nav><a href="/">a</a></nav>');
      expect(rule?.status).toBe(CheckStatus.Pass);
    });

    it("resolves a name given through aria-labelledby", async () => {
      const rule = await landmarkRule(
        '<nav aria-labelledby="nav-h"><h2 id="nav-h">Primary</h2><a href="/">a</a></nav>' +
          '<nav aria-label="Footer"><a href="/b">b</a></nav>',
      );
      expect(rule?.status).toBe(CheckStatus.Pass);
    });

    it("covers landmark types beyond <nav>", async () => {
      const rule = await landmarkRule("<aside>a</aside><aside>b</aside>");
      expect(rule?.status).toBe(CheckStatus.Fail);
    });
  });
});

describe("LandmarkUniqueAudit — evidence pass 2026-12-24", () => {
  const RULES = ["landmark-unique"];
  const url = "https://example.test/";
  const one = (
    status: string,
    nodes: { target: string; summary: string }[] = [],
  ) =>
    mockCheckContext([
      pageWithA11y(url, {
        "landmark-unique": { status, nodes } as never,
      }),
    ]);
  /** Run the real rule engine on `body`, then the audit on its result. */
  const engine = async (body: string) => {
    const html = `<!doctype html><html lang="en"><head><title>t</title>${body.startsWith("<meta") ? body : ""}</head><body>${body.startsWith("<meta") ? "<p>x</p>" : body}</body></html>`;
    const ctx = mockCheckContext([
      pageWithA11y(url, await runA11yForHtml(html, url, RULES)),
    ]);
    return runA11yAudit(LandmarkUniqueAudit, ctx);
  };

  it("warns when the rule is only incomplete", () => {
    const result = runA11yAudit(
      LandmarkUniqueAudit,
      one(RuleStatus.Incomplete),
    );
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.found).toBe("Incomplete (needs review)");
  });

  it("passes when one page is incomplete and another passes", () => {
    const ctx = mockCheckContext([
      pageWithA11y(url, {
        "landmark-unique": { status: RuleStatus.Incomplete, nodes: [] },
      }),
      pageWithA11y("https://example.test/b", {
        "landmark-unique": { status: RuleStatus.Pass, nodes: [] },
      }),
    ]);
    expect(runA11yAudit(LandmarkUniqueAudit, ctx).status).toBe(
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
        "landmark-unique": { status: RuleStatus.Pass, nodes: [] },
      }),
      pageWithA11y("https://example.test/bad", {
        "landmark-unique": { status: RuleStatus.Fail, nodes },
      }),
    ]);
    const result = runA11yAudit(LandmarkUniqueAudit, ctx);
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.found).toContain("#n4");
    expect(result.found).not.toContain("#n5");
    expect(result.pageUrl).toBe("https://example.test/bad");
  });

  it("is notApplicable when no page carries rule results", () => {
    const ctx = mockCheckContext([
      mockPageContext(url, "<html><body></body></html>"),
    ]);
    expect(runA11yAudit(LandmarkUniqueAudit, ctx).status).toBe(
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
        LandmarkUniqueAudit,
        one(status, [{ target: "#x", summary: "v" }]),
      );
      expect(() => AuditResultSchema.parse(result)).not.toThrow();
    }
  });

  describe("with the real rule engine", () => {
    it("fails two unlabeled <aside> landmarks", async () => {
      const result = await engine("<aside>a</aside><aside>b</aside>");
      expect(result.status).toBe(CheckStatus.Fail);
    });
    it("passes one <main> and one labeled <nav>", async () => {
      const result = await engine(
        '<main>m</main><nav aria-label="Primary">n</nav>',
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
