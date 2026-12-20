import { describe, it, expect } from "vitest";
import type { AuditMeta, AuditResult } from "./types";
import { getTierLabel } from "./constants";
import { Audit } from "./audit";
import type { CheckContext } from "./check-context";
import {
  CheckPriority,
  CheckStatus,
  FixEffort,
  ScoreDisplayMode,
  ScoreTier,
} from "./types";

// ---------------------------------------------------------------------------
// Concrete test subclasses that expose the protected helpers.
// ---------------------------------------------------------------------------

const META_WITH_GUIDANCE: AuditMeta = {
  id: "a1",
  category: "machine-discovery",
  title: "Passing Title",
  failureTitle: "Failing Title",
  description: "Some description",
  scoreDisplayMode: ScoreDisplayMode.Ternary,
  weight: 1.0,
  defaultPriority: CheckPriority.Medium,
  guidance: {
    impact: "Guidance impact",
    fix: "Guidance fix",
    code: "guidance-code",
    effort: FixEffort.Easy,
    docsUrl: "https://docs.example.com",
    tags: ["tag-a", "tag-b"],
  },
};

const META_NO_GUIDANCE: AuditMeta = {
  id: "a2",
  category: "machine-discovery",
  title: "Passing Title 2",
  failureTitle: "Failing Title 2",
  description: "Description fallback",
  scoreDisplayMode: ScoreDisplayMode.Binary,
  weight: 1.0,
  defaultPriority: CheckPriority.High,
};

class WithGuidanceAudit extends Audit {
  static override meta = META_WITH_GUIDANCE;
  audit(_ctx: CheckContext): AuditResult {
    return this.pass("ok", "expected", "found");
  }
  // Public passthroughs to the protected helpers.
  callPass(message: string, expected: string, found: string, pageUrl?: string) {
    return this.pass(message, expected, found, pageUrl);
  }
  callNotApplicable(
    message: string,
    expected: string,
    found: string,
    pageUrl?: string,
  ) {
    return this.notApplicable(message, expected, found, pageUrl);
  }
  callWarn(
    message: string,
    expected: string,
    found: string,
    rec?: { priority: CheckPriority; [key: string]: unknown } | string,
    pageUrl?: string,
  ) {
    return this.warn(message, expected, found, rec, pageUrl);
  }
  callFail(
    message: string,
    expected: string,
    found: string,
    rec?: { priority: CheckPriority; [key: string]: unknown } | string,
    pageUrl?: string,
  ) {
    return this.fail(message, expected, found, rec, pageUrl);
  }
}

class NoGuidanceAudit extends Audit {
  static override meta = META_NO_GUIDANCE;
  audit(_ctx: CheckContext): AuditResult {
    return this.fail("bad", "expected", "found");
  }
}

// ---------------------------------------------------------------------------
// pass / notApplicable
// ---------------------------------------------------------------------------

describe("Audit.pass", () => {
  const a = new WithGuidanceAudit();

  it("builds a passing result without pageUrl", () => {
    const r = a.callPass("m", "e", "f");
    expect(r).toEqual({
      status: CheckStatus.Pass,
      score: 1.0,
      message: "m",
      expected: "e",
      found: "f",
      pageUrl: undefined,
    });
  });

  it("builds a passing result with pageUrl", () => {
    const r = a.callPass("m", "e", "f", "https://example.com/p");
    expect(r.status).toBe(CheckStatus.Pass);
    expect(r.pageUrl).toBe("https://example.com/p");
  });
});

describe("Audit.notApplicable", () => {
  const a = new WithGuidanceAudit();

  it("builds an na result without pageUrl", () => {
    const r = a.callNotApplicable("m", "e", "f");
    expect(r.status).toBe(CheckStatus.NotApplicable);
    expect(r.score).toBe(0);
    expect(r.pageUrl).toBeUndefined();
  });

  it("builds an na result with pageUrl", () => {
    const r = a.callNotApplicable("m", "e", "f", "/relative");
    expect(r.status).toBe(CheckStatus.NotApplicable);
    expect(r.pageUrl).toBe("/relative");
  });
});

// ---------------------------------------------------------------------------
// warn / fail — priority resolution branches
// ---------------------------------------------------------------------------

describe("Audit.warn", () => {
  const a = new WithGuidanceAudit();

  it("resolves a known string priority via PRIORITY_MAP", () => {
    const r = a.callWarn("m", "e", "f", "high");
    expect(r.status).toBe(CheckStatus.Warn);
    expect(r.score).toBe(0.5);
    expect(r.priority).toBe(CheckPriority.High);
  });

  // A string that is not one of the four tokens is a fix sentence, not a
  // priority. It used to land in `priority` and make the result unschemable.
  it("reads an unknown string as the remediation, not as the priority", () => {
    const r = a.callWarn("m", "e", "f", "bogus");
    expect(r.priority).toBeUndefined();
    expect(r.remediation).toBe("bogus");
  });

  it("resolves priority from an object form", () => {
    const r = a.callWarn("m", "e", "f", {
      priority: CheckPriority.Critical,
      extra: 1,
    });
    expect(r.priority).toBe(CheckPriority.Critical);
  });

  it("leaves priority undefined when no recommendation given", () => {
    const r = a.callWarn("m", "e", "f");
    expect(r.priority).toBeUndefined();
  });

  it("passes through pageUrl", () => {
    const r = a.callWarn("m", "e", "f", undefined, "https://example.com/p");
    expect(r.pageUrl).toBe("https://example.com/p");
  });
});

describe("Audit.fail", () => {
  const a = new WithGuidanceAudit();

  it("resolves a known string priority via PRIORITY_MAP", () => {
    const r = a.callFail("m", "e", "f", "low");
    expect(r.status).toBe(CheckStatus.Fail);
    expect(r.score).toBe(0.0);
    expect(r.priority).toBe(CheckPriority.Low);
  });

  it("reads an unknown string as the remediation, not as the priority", () => {
    const r = a.callFail("m", "e", "f", "weird");
    expect(r.priority).toBeUndefined();
    expect(r.remediation).toBe("weird");
  });

  it("resolves priority from an object form", () => {
    const r = a.callFail("m", "e", "f", { priority: CheckPriority.Critical });
    expect(r.priority).toBe(CheckPriority.Critical);
  });

  it("leaves priority undefined when no recommendation given", () => {
    const r = a.callFail("m", "e", "f");
    expect(r.priority).toBeUndefined();
  });

  it("passes through pageUrl", () => {
    const r = a.callFail("m", "e", "f", undefined, "/p");
    expect(r.pageUrl).toBe("/p");
  });
});

// ---------------------------------------------------------------------------
// toCheckResult
// ---------------------------------------------------------------------------

describe("Audit.toCheckResult", () => {
  it("uses left-hand sources (displayValue/explanation/details/guidance) for a pass", () => {
    const a = new WithGuidanceAudit();
    const result: AuditResult = {
      status: CheckStatus.Pass,
      score: 1.0,
      displayValue: "DV",
      explanation: "EX",
      details: { expected: "d-exp", found: "d-found", code: "d-code" },
      priority: CheckPriority.Critical,
    };
    const c = a.toCheckResult(result);

    expect(c.id).toBe("a1");
    expect(c.title).toBe("Passing Title"); // pass → meta.title
    expect(c.status).toBe(CheckStatus.Pass);
    expect(c.displayValue).toBe("DV");
    expect(c.explanation).toBe("EX");
    expect(c.priority).toBe(CheckPriority.Critical); // result.priority wins
    expect(c.impact).toBe("Guidance impact");
    expect(c.fix).toBe("Guidance fix");
    expect(c.details?.expected).toBe("d-exp");
    expect(c.details?.found).toBe("d-found");
    expect(c.details?.code).toBe("d-code");
    expect(c.details?.docsUrl).toBe("https://docs.example.com");
    expect(c.details?.["effort"]).toBe(FixEffort.Easy);
    expect(c.tags).toEqual(["tag-a", "tag-b"]);
  });

  // An informative check reports a number without moving the score. Its
  // weight is what keeps it out of every sum; the score it measured stays.
  it("keeps the measured score on an informative check, with weight 0", () => {
    const a = new NoGuidanceAudit();
    const c = a.toCheckResult(
      {
        status: CheckStatus.Warn,
        score: 0.5,
        found: "f",
        expected: "e",
        message: "MSG",
      },
      ScoreDisplayMode.Informative,
    );
    expect(c.score).toBe(0.5);
    expect(c.weight).toBe(0);
    expect(c.scoreDisplayMode).toBe(ScoreDisplayMode.Informative);
  });

  // `failureTitle` names what went wrong. A not-applicable check did not go
  // wrong — its precondition was absent — so it keeps the plain title.
  it("titles a not-applicable result with the plain title, not the failure title", () => {
    const a = new NoGuidanceAudit();
    const c = a.toCheckResult({
      status: CheckStatus.NotApplicable,
      score: 0,
      found: "nothing to evaluate",
      expected: "something to evaluate",
      message: "MSG",
    });
    expect(c.title).toBe("Passing Title 2");
    expect(c.status).toBe(CheckStatus.NotApplicable);
  });

  it("falls back to found/message/meta when optional fields absent (fail, no guidance)", () => {
    const a = new NoGuidanceAudit();
    const result: AuditResult = {
      status: CheckStatus.Fail,
      score: 0.0,
      found: "top-found",
      expected: "top-expected",
      message: "MSG",
    };
    const c = a.toCheckResult(result);

    expect(c.title).toBe("Failing Title 2"); // fail → failureTitle
    expect(c.displayValue).toBe("top-found"); // no displayValue → found
    expect(c.explanation).toBe("MSG"); // no explanation → message
    expect(c.details?.expected).toBe("top-expected"); // no details → result.expected
    expect(c.details?.found).toBe("top-found"); // no details → result.found
    expect(c.details?.code).toBeUndefined(); // no details, no guidance
    expect(c.details?.docsUrl).toBeUndefined();
    expect(c.details?.["effort"]).toBeUndefined();
    expect(c.priority).toBe(CheckPriority.High); // no result.priority → meta.defaultPriority
    expect(c.impact).toBe("Description fallback"); // no guidance → meta.description
    expect(c.fix).toBe("No fix instructions available.");
    expect(c.tags).toBeUndefined();
  });

  it("falls back displayValue to message and code to guidance.code", () => {
    const a = new WithGuidanceAudit();
    const result: AuditResult = {
      status: CheckStatus.Warn,
      score: 0.5,
      message: "only-message",
    };
    const c = a.toCheckResult(result);

    expect(c.displayValue).toBe("only-message"); // no displayValue, no found → message
    expect(c.explanation).toBe("only-message");
    expect(c.details?.code).toBe("guidance-code"); // no details.code → guidance.code
  });
});

describe("Audit — structured details and per-result code", () => {
  it("carries unknown details keys through validation into the CheckResult", () => {
    const a = new WithGuidanceAudit();
    const result: AuditResult = {
      status: CheckStatus.Pass,
      score: 1,
      message: "ok",
      expected: "e",
      found: "f",
      details: {
        expected: "e",
        found: "f",
        trainingAgents: 3,
        hasCatchAll: false,
        note: "kept",
      },
    };
    const c = a.toCheckResult(result);

    expect(c.details).toMatchObject({
      trainingAgents: 3,
      hasCatchAll: false,
      note: "kept",
    });
  });

  it("carries a per-result code from fail() into the check details", () => {
    const a = new WithGuidanceAudit();
    const c = a.toCheckResult(
      a.callFail("m", "e", "f", {
        priority: CheckPriority.High,
        code: "SITE-SPECIFIC",
      }),
    );

    expect(c.details?.code).toBe("SITE-SPECIFIC");
    expect(c.priority).toBe(CheckPriority.High);
  });

  it("carries a per-result code from warn() into the check details", () => {
    const a = new WithGuidanceAudit();
    const c = a.toCheckResult(
      a.callWarn("m", "e", "f", {
        priority: CheckPriority.Low,
        code: "WARN-SNIPPET",
      }),
    );

    expect(c.details?.code).toBe("WARN-SNIPPET");
    expect(c.priority).toBe(CheckPriority.Low);
  });

  it("still falls back to guidance.code when the result carries none", () => {
    const a = new WithGuidanceAudit();
    const c = a.toCheckResult(
      a.callFail("m", "e", "f", { priority: CheckPriority.High }),
    );

    expect(c.details?.code).toBe("guidance-code");
  });
});

// ---------------------------------------------------------------------------
// The fourth argument: priority token or remediation sentence
// ---------------------------------------------------------------------------

describe("Audit.fail / Audit.warn — the fourth argument", () => {
  const a = new WithGuidanceAudit();

  it("reads a priority token as the priority", () => {
    expect(a.callFail("m", "e", "f", "critical").priority).toBe(
      CheckPriority.Critical,
    );
    expect(a.callWarn("m", "e", "f", "low").priority).toBe(CheckPriority.Low);
  });

  // Thirty audits pass a sentence here. A sentence is not a CheckPriority, and
  // putting it in `priority` made toCheckResult throw on the schema — after the
  // audit had already run, so the failure surfaced only in a live scan.
  it("reads a sentence as the remediation, leaving the priority to the audit default", () => {
    const r = a.callFail("m", "e", "f", "Move the table out of the aside.");
    expect(r.priority).toBeUndefined();
    expect(r.remediation).toBe("Move the table out of the aside.");
    expect(() => a.toCheckResult(r)).not.toThrow();
    expect(a.toCheckResult(r).priority).toBe(CheckPriority.Medium);
  });

  it("lets that sentence replace the generic fix in the report", () => {
    const check = a.toCheckResult(
      a.callFail("m", "e", "f", "Name the section in the heading."),
    );
    expect(check.fix).toBe("Name the section in the heading.");
    expect(a.toCheckResult(a.callFail("m", "e", "f")).fix).toBe("Guidance fix");
  });

  it("reads an object’s description as the remediation and keeps its priority", () => {
    const r = a.callFail("m", "e", "f", {
      priority: CheckPriority.High,
      description: "Add a canonical.",
    });
    expect(r.priority).toBe(CheckPriority.High);
    expect(r.remediation).toBe("Add a canonical.");
  });
});

describe("own lookup keys", () => {
  it.each(["toString", "constructor", "__proto__", "unknown"])(
    "rejects inherited key %s",
    (key) => {
      expect(getTierLabel(key)).toBe("N/A");
      const audit = new WithGuidanceAudit();
      for (const result of [
        audit.callWarn("m", "e", "f", key),
        audit.callFail("m", "e", "f", key),
      ]) {
        expect(result.priority).toBeUndefined();
        expect(audit.toCheckResult(result).fix).toBe(key);
      }
    },
  );
});

it.each([
  [ScoreTier.AgentReady, "Agent Ready"],
  [ScoreTier.PartiallyReady, "Partially Ready"],
  [ScoreTier.NeedsWork, "Needs Work"],
  [ScoreTier.NotReady, "Not Ready"],
  [null, "N/A"],
])("keeps tier label %s", (tier, label) => {
  expect(getTierLabel(tier)).toBe(label);
});

describe("Audit.toCheckResult text caps", () => {
  it("cuts over-long text fields instead of throwing", () => {
    const audit = new WithGuidanceAudit();
    const long = "x".repeat(20000);
    const result = audit.toCheckResult({
      ...audit.callPass(long, long, long),
      remediation: long,
      details: { code: long },
    });

    expect(result.explanation?.length).toBeLessThanOrEqual(5000);
    expect(result.displayValue?.length).toBeLessThanOrEqual(1000);
    expect(result.details?.expected).toHaveLength(5000);
    expect(result.details?.found).toHaveLength(5000);
    expect(String(result.details?.found).endsWith("... (truncated)")).toBe(
      true,
    );
    expect(result.fix).toHaveLength(5000);
    expect(result.details?.code).toHaveLength(10000);
  });

  it("leaves text within the caps untouched", () => {
    const audit = new WithGuidanceAudit();
    const result = audit.toCheckResult(audit.callPass("ok", "exp", "found"));
    expect(result.explanation).toBe("ok");
    expect(result.details?.expected).toBe("exp");
    expect(result.details?.found).toBe("found");
  });
});
