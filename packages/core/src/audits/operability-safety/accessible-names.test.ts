import { describe, it, expect } from "vitest";
import { AccessibleNamesAudit } from "./accessible-names";
import { mockCheckContext } from "#core/__tests__/test-utils";
import { pageWithA11y, runA11yAudit } from "./_test-utils";
import { AuditTier, CheckStatus, EvidenceGrade } from "#core/types";
import { RuleStatus } from "./engine/rules";
import { AuditResultSchema } from "#core/schemas";
import { mockPageContext } from "#core/__tests__/test-utils";
import type { A11yPageResult } from "./runner";

describe("AccessibleNamesAudit", () => {
  it("registers under the accessible-names id with its dossier and grade", () => {
    expect(AccessibleNamesAudit.meta.id).toBe(
      "operability-safety/accessible-names",
    );
    expect(AccessibleNamesAudit.meta.dossier).toBe(
      "docs/evidence/audits/operability-safety/accessible-names.md",
    );
    expect(AccessibleNamesAudit.meta.evidenceGrade).toBe(EvidenceGrade.A);
    expect(AccessibleNamesAudit.meta.tier).toBe(AuditTier.Scored);
  });

  it("wires exactly its a11y rule(s)", () => {
    const ctx = mockCheckContext([
      pageWithA11y("https://example.com/", {
        "button-name": { status: CheckStatus.Pass, nodes: [] },
        "link-name": { status: CheckStatus.Pass, nodes: [] },
      }),
    ]);
    const result = runA11yAudit(AccessibleNamesAudit, ctx);
    expect(result.expected).toBe(
      "accessibility rules pass: button-name, link-name",
    );
  });

  it("fails when the `button-name` rule reports a violation", () => {
    const ctx = mockCheckContext([
      pageWithA11y("https://example.com/", {
        "button-name": {
          status: CheckStatus.Fail,
          nodes: [{ target: "#offender", summary: "violation" }],
        },
        "link-name": { status: CheckStatus.Pass, nodes: [] },
      }),
    ]);
    const result = runA11yAudit(AccessibleNamesAudit, ctx);
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.found).toContain("#offender");
  });

  it("fails when the `link-name` rule reports a violation", () => {
    const ctx = mockCheckContext([
      pageWithA11y("https://example.com/", {
        "button-name": { status: CheckStatus.Pass, nodes: [] },
        "link-name": {
          status: CheckStatus.Fail,
          nodes: [{ target: "#offender", summary: "violation" }],
        },
      }),
    ]);
    const result = runA11yAudit(AccessibleNamesAudit, ctx);
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.found).toContain("#offender");
  });

  it("passes when every constituent rule passes", () => {
    const ctx = mockCheckContext([
      pageWithA11y("https://example.com/", {
        "button-name": { status: CheckStatus.Pass, nodes: [] },
        "link-name": { status: CheckStatus.Pass, nodes: [] },
      }),
    ]);
    expect(runA11yAudit(AccessibleNamesAudit, ctx).status).toBe(
      CheckStatus.Pass,
    );
  });

  it("is na when no constituent rule applies", () => {
    const ctx = mockCheckContext([
      pageWithA11y("https://example.com/", {
        "button-name": { status: RuleStatus.Inapplicable, nodes: [] },
        "link-name": { status: RuleStatus.Inapplicable, nodes: [] },
      }),
    ]);
    expect(runA11yAudit(AccessibleNamesAudit, ctx).status).toBe(
      CheckStatus.NotApplicable,
    );
  });
});

describe("AccessibleNamesAudit aggregation across pages", () => {
  const RULES = ["button-name", "link-name"];
  const FIRST = RULES[0] ?? "";
  const SECOND = RULES[1] ?? "";
  const LAST = RULES[RULES.length - 1] ?? "";
  const allRules = (status: string): A11yPageResult =>
    Object.fromEntries(
      RULES.map((r) => [r, { status, nodes: [] }]),
    ) as A11yPageResult;

  it("warns when a rule is incomplete and no rule passes", () => {
    const ctx = mockCheckContext([
      pageWithA11y("https://example.test/", allRules(RuleStatus.Incomplete)),
    ]);
    const result = runA11yAudit(AccessibleNamesAudit, ctx);
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.found).toBe("Incomplete (needs review)");
    expect(result.message).toContain("manual review advised");
    expect(AuditResultSchema.safeParse(result).success).toBe(true);
  });

  it("passes when an incomplete result sits beside a passing one", () => {
    const ctx = mockCheckContext([
      pageWithA11y("https://example.test/a", allRules(RuleStatus.Incomplete)),
      pageWithA11y("https://example.test/b", allRules(RuleStatus.Pass)),
    ]);
    const result = runA11yAudit(AccessibleNamesAudit, ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toBe("No violations");
  });

  it("passes when one rule is incomplete and another rule passes on the same page", () => {
    const results = allRules(RuleStatus.Inapplicable);
    results[FIRST] = { status: RuleStatus.Incomplete, nodes: [] };
    results[SECOND] = { status: RuleStatus.Pass, nodes: [] };
    const ctx = mockCheckContext([
      pageWithA11y("https://example.test/", results),
    ]);
    expect(runA11yAudit(AccessibleNamesAudit, ctx).status).toBe(
      CheckStatus.Pass,
    );
  });

  it("is na when no page carries a11y results", () => {
    const page = mockPageContext(
      "https://example.test/",
      "<!doctype html><html><body></body></html>",
    );
    const result = runA11yAudit(AccessibleNamesAudit, mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.message).toContain("no applicable elements");
  });

  it("is na on an empty scan", () => {
    const result = runA11yAudit(AccessibleNamesAudit, mockCheckContext([]));
    expect(result.status).toBe(CheckStatus.NotApplicable);
  });

  it("ignores rules it does not own", () => {
    const ctx = mockCheckContext([
      pageWithA11y("https://example.test/", {
        "some-other-rule": {
          status: CheckStatus.Fail,
          nodes: [{ target: "#elsewhere", summary: "violation" }],
        },
      }),
    ]);
    expect(runA11yAudit(AccessibleNamesAudit, ctx).status).toBe(
      CheckStatus.NotApplicable,
    );
  });

  it("fails if any page fails, names the first failing page and caps selectors at five", () => {
    const failing = (prefix: string): A11yPageResult => ({
      ...allRules(RuleStatus.Pass),
      [FIRST]: {
        status: CheckStatus.Fail,
        nodes: Array.from({ length: 4 }, (_, i) => ({
          target: `#${prefix}${i}`,
          summary: "violation",
        })),
      },
    });
    const ctx = mockCheckContext([
      pageWithA11y("https://example.test/ok", allRules(RuleStatus.Pass)),
      pageWithA11y("https://example.test/first", failing("a")),
      pageWithA11y("https://example.test/second", failing("b")),
    ]);
    const result = runA11yAudit(AccessibleNamesAudit, ctx);
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.pageUrl).toBe("https://example.test/first");
    expect(result.found).toBe("Failing element(s): #a0; #a1; #a2; #a3; #b0");
    expect(result.found).not.toContain("#b1");
    expect(AuditResultSchema.safeParse(result).success).toBe(true);
  });

  it("falls back to 'see report' when a failing rule lists no nodes", () => {
    const ctx = mockCheckContext([
      pageWithA11y("https://example.test/", {
        ...allRules(RuleStatus.Pass),
        [LAST]: { status: CheckStatus.Fail, nodes: [] },
      }),
    ]);
    const result = runA11yAudit(AccessibleNamesAudit, ctx);
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.found).toBe("Failing element(s): see report");
  });

  it("fails over an incomplete result on another page", () => {
    const ctx = mockCheckContext([
      pageWithA11y("https://example.test/a", allRules(RuleStatus.Incomplete)),
      pageWithA11y("https://example.test/b", {
        ...allRules(RuleStatus.Inapplicable),
        [FIRST]: {
          status: CheckStatus.Fail,
          nodes: [{ target: "#x", summary: "violation" }],
        },
      }),
    ]);
    expect(runA11yAudit(AccessibleNamesAudit, ctx).status).toBe(
      CheckStatus.Fail,
    );
  });
});
