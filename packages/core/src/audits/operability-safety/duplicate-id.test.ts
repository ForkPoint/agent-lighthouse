import { describe, it, expect } from "vitest";
import { DuplicateIdAudit } from "./duplicate-id";
import { mockCheckContext } from "#core/__tests__/test-utils";
import { pageWithA11y, runA11yAudit } from "./_test-utils";
import { AuditTier, CheckStatus, EvidenceGrade } from "#core/types";
import { RuleStatus } from "./engine/rules";
import { AuditResultSchema } from "#core/schemas";
import { mockPageContext } from "#core/__tests__/test-utils";
import { runRules } from "./engine/rules";
import type { A11yPageResult } from "./runner";
import { JSDOM } from "jsdom";

describe("DuplicateIdAudit", () => {
  it("registers under the duplicate-id id with its dossier and grade", () => {
    expect(DuplicateIdAudit.meta.id).toBe("operability-safety/duplicate-id");
    expect(DuplicateIdAudit.meta.dossier).toBe(
      "docs/evidence/audits/operability-safety/duplicate-id.md",
    );
    expect(DuplicateIdAudit.meta.evidenceGrade).toBe(EvidenceGrade.A);
    expect(DuplicateIdAudit.meta.tier).toBe(AuditTier.Scored);
  });

  it("wires exactly its a11y rule(s)", () => {
    const ctx = mockCheckContext([
      pageWithA11y("https://example.com/", {
        "duplicate-id-aria": { status: CheckStatus.Pass, nodes: [] },
      }),
    ]);
    const result = runA11yAudit(DuplicateIdAudit, ctx);
    expect(result.expected).toBe("accessibility rules pass: duplicate-id-aria");
  });

  it("fails when the `duplicate-id-aria` rule reports a violation", () => {
    const ctx = mockCheckContext([
      pageWithA11y("https://example.com/", {
        "duplicate-id-aria": {
          status: CheckStatus.Fail,
          nodes: [{ target: "#offender", summary: "violation" }],
        },
      }),
    ]);
    const result = runA11yAudit(DuplicateIdAudit, ctx);
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.found).toContain("#offender");
  });

  it("passes when every constituent rule passes", () => {
    const ctx = mockCheckContext([
      pageWithA11y("https://example.com/", {
        "duplicate-id-aria": { status: CheckStatus.Pass, nodes: [] },
      }),
    ]);
    expect(runA11yAudit(DuplicateIdAudit, ctx).status).toBe(CheckStatus.Pass);
  });

  it("is na when no constituent rule applies", () => {
    const ctx = mockCheckContext([
      pageWithA11y("https://example.com/", {
        "duplicate-id-aria": { status: RuleStatus.Inapplicable, nodes: [] },
      }),
    ]);
    expect(runA11yAudit(DuplicateIdAudit, ctx).status).toBe(
      CheckStatus.NotApplicable,
    );
  });
});

describe("DuplicateIdAudit aggregation across pages", () => {
  const RULES = ["duplicate-id-aria"];
  const FIRST = RULES[0] ?? "";
  const LAST = RULES[RULES.length - 1] ?? "";
  const allRules = (status: string): A11yPageResult =>
    Object.fromEntries(
      RULES.map((r) => [r, { status, nodes: [] }]),
    ) as A11yPageResult;

  it("warns when a rule is incomplete and no rule passes", () => {
    const ctx = mockCheckContext([
      pageWithA11y("https://example.test/", allRules(RuleStatus.Incomplete)),
    ]);
    const result = runA11yAudit(DuplicateIdAudit, ctx);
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
    const result = runA11yAudit(DuplicateIdAudit, ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toBe("No violations");
  });

  it("is na when no page carries a11y results", () => {
    const page = mockPageContext(
      "https://example.test/",
      "<!doctype html><html><body></body></html>",
    );
    const result = runA11yAudit(DuplicateIdAudit, mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.message).toContain("no applicable elements");
  });

  it("is na on an empty scan", () => {
    const result = runA11yAudit(DuplicateIdAudit, mockCheckContext([]));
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
    expect(runA11yAudit(DuplicateIdAudit, ctx).status).toBe(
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
    const result = runA11yAudit(DuplicateIdAudit, ctx);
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
    const result = runA11yAudit(DuplicateIdAudit, ctx);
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
    expect(runA11yAudit(DuplicateIdAudit, ctx).status).toBe(CheckStatus.Fail);
  });
});

describe("DuplicateIdAudit over real markup", () => {
  const scan = (...bodies: string[]) =>
    runA11yAudit(
      DuplicateIdAudit,
      mockCheckContext(
        bodies.map((body, i) =>
          pageWithA11y(
            `https://example.test/${i}`,
            runRules(
              new JSDOM(`<!doctype html><html><body>${body}</body></html>`)
                .window.document,
              ["duplicate-id-aria"],
            ) as A11yPageResult,
          ),
        ),
      ),
    );
  const CLEAN =
    '<span id="ok">Close</span><button aria-labelledby="ok"></button>';
  const WRONG_NAME =
    '<h2 id="t">Cart</h2><section aria-labelledby="t"></section><h2 id="t">Login</h2><section aria-labelledby="t"></section>';

  it("fails when a name reference resolves to one of two different texts", () => {
    const result = scan(WRONG_NAME);
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.found).toContain("h2#t");
    expect(AuditResultSchema.safeParse(result).success).toBe(true);
  });

  it("fails when an element holds a duplicate the reference does not reach", () => {
    // Two cards, each labelled by its own title: the second reads the first.
    expect(
      scan(
        '<a aria-labelledby="c"><h2 id="c">Diapers</h2></a><a aria-labelledby="c"><h2 id="c">Wipes</h2></a>',
      ).status,
    ).toBe(CheckStatus.Fail);
    // A dialog that repeats its title's id labels itself with all of its text.
    expect(
      scan(
        '<div id="m" aria-labelledby="m"><h2 id="m">Remove?</h2><p>Are you sure?</p></div>',
      ).status,
    ).toBe(CheckStatus.Fail);
  });

  it("still fails when another sampled page is clean", () => {
    expect(scan(CLEAN, WRONG_NAME).status).toBe(CheckStatus.Fail);
  });

  it("fails when a duplicated field id leaves the second field unnamed", () => {
    expect(
      scan(
        '<label for="e">Email</label><input id="e"><label for="e">Email</label><input id="e">',
      ).status,
    ).toBe(CheckStatus.Fail);
  });

  it.each([
    [
      "repeated icons with the same title",
      '<svg aria-labelledby="i"><title id="i">Star</title></svg><svg aria-labelledby="i"><title id="i">Star</title></svg>',
    ],
    [
      "an aria-controls target, which never feeds a name",
      '<button aria-controls="m">Menu</button><ul id="m"><li>A</li></ul><ul id="m"><li>B</li></ul>',
    ],
    [
      "one reference whose first match can be the one it means",
      '<a id="p">Offers</a><ul aria-labelledby="p"></ul><a id="p"></a><div id="p">All offers</div>',
    ],
    [
      "a dialog that holds the title it reads",
      '<div aria-labelledby="d"><h2 id="d">Saved cards</h2></div><h2 id="d">Card details</h2>',
    ],
    [
      "one description reference beside a button that only controls the id",
      '<button aria-controls="tip">?</button><input aria-label="Email" aria-describedby="tip"><div id="tip">Use work email</div><div id="tip">Unrelated</div>',
    ],
    [
      "a second field that names itself",
      '<label for="q">Search</label><input id="q"><input id="q" aria-label="Search">',
    ],
  ])("does not fail %s", (_name, body) => {
    expect(scan(body).status).toBe(CheckStatus.Warn);
    expect(scan(CLEAN, body).status).toBe(CheckStatus.Pass);
  });

  it("ignores a duplicated id that nothing references", () => {
    expect(scan('<p id="x">A</p><p id="x">B</p>').status).toBe(
      CheckStatus.NotApplicable,
    );
  });
});
