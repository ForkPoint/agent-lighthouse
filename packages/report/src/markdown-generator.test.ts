import { describe, it, expect } from "vitest";
import type {
  CategoryResult,
  CheckResult,
  ScanReport,
} from "@forkpoint/agent-lighthouse-core";
import { generateMarkdownSummary } from "./markdown-generator";
import {
  AttemptOutcome,
  AuditTier,
  CheckPriority,
  CheckStatus,
  EvidenceKey,
  HostStopReason,
  NoticeKind,
  PageType,
  PageTypeSource,
  ScoreDisplayMode,
  ScoreTier,
  TAG_SCAN_ERROR,
  WafProvider,
} from "@forkpoint/agent-lighthouse-core";

function check(over: Partial<CheckResult> = {}): CheckResult {
  return {
    id: "c",
    category: "agent-interfaces",
    title: "title",
    description: "desc",
    status: CheckStatus.Pass,
    score: 1,
    scoreDisplayMode: ScoreDisplayMode.Binary,
    priority: CheckPriority.Medium,
    impact: "",
    fix: "",
    ...over,
  };
}

function cat(over: Partial<CategoryResult> & { id: string }): CategoryResult {
  const checks = over.checks ?? [];
  return {
    name: over.id,
    weight: 0.1,
    score: 0,
    passCount: 0,
    warnCount: 0,
    failCount: 0,
    ...over,
    checks,
  };
}

function report(categories: CategoryResult[]): ScanReport {
  return {
    scanId: "s1",
    url: "https://x.test/",
    domain: "x.test",
    overallScore: 42,
    scoreTier: ScoreTier.NeedsWork,
    categories,
    topPasses: [],
    topFails: [],
    recommendations: [],
    pagesScanned: [{ url: "https://x.test/", pageType: PageType.Homepage }],
    scannedAt: "2026-01-01T00:00:00.000Z",
    durationMs: 1234,
  };
}

describe("generateMarkdownSummary", () => {
  it("renders distinct access, sample, and action rows", () => {
    const r = report([
      cat({
        id: "agent-interfaces",
        checks: [
          check({
            id: "scan-error",
            status: CheckStatus.NotApplicable,
            tags: [TAG_SCAN_ERROR],
            fix: "No pseudo-fix.",
          }),
          check({
            id: "warning",
            status: CheckStatus.Warn,
            title: "Warning",
            fix: "Review the warning.",
          }),
        ],
      }),
    ]);
    r.wafProtection = {
      isBlocked: true,
      provider: WafProvider.ConnectionDrop,
      statusCode: 0,
      name: "Connection drop",
      reason: "Timed out before a response",
    };
    r.pageAttempts = [
      {
        url: r.url,
        status: 0,
        outcome: AttemptOutcome.Unread,
        source: PageTypeSource.Detected,
        pageType: PageType.Homepage,
      },
    ];
    const md = generateMarkdownSummary(r);
    expect(md).toContain("**Homepage response unavailable**");
    expect(md).toContain("0 of 1 sampled page read");
    expect(md).toContain("1 audit was not assessed because of scanner errors.");
    expect(md).toContain("#### Prioritized actions");
    expect(md).toContain("warning to review");
    expect(md).toContain("Review the warning.");
    expect(md).not.toContain("No pseudo-fix.");
  });

  it.each([
    [0, "🔴"],
    [49, "🔴"],
    [50, "🟡"],
    [69, "🟡"],
    [70, "🔵"],
    [89, "🔵"],
    [90, "🟢"],
    [100, "🟢"],
  ])("renders the assessed score %i with %s", (score, emoji) => {
    const md = generateMarkdownSummary(
      report([
        cat({
          id: "agent-interfaces",
          name: "Agent Interfaces",
          score: score,
          assessedMass: 1,
          checks: [check()],
        }),
      ]),
    );
    expect(md).toContain(
      `| **Agent Interfaces** | **${score} / 100** | ${emoji} 1✓ 0! 0✗ |`,
    );
  });

  it.each([1, 2])(
    "explains %i audits skipped for missing evidence",
    (count) => {
      const md = generateMarkdownSummary({
        ...report([
          cat({
            id: "agent-interfaces",
            checks: Array.from({ length: count }, (_, i) =>
              check({
                id: `skipped-${i}`,
                status: CheckStatus.NotApplicable,
                tags: ["skipped:no-evidence"],
              }),
            ),
          }),
        ]),
        scanValidity: {
          judgeable: false,
          evidence: {
            [EvidenceKey.OriginReachable]: false,
            [EvidenceKey.UnblockedFetches]: true,
            [EvidenceKey.RenderedBody]: false,
            [EvidenceKey.SampleAdequate]: false,
          },
          reasons: {
            [EvidenceKey.OriginReachable]: "The homepage answered HTTP 403.",
          },
        },
      });
      expect(md).toContain(
        `${count} ${count === 1 ? "audit was" : "audits were"} not assessed because the scan lacked evidence.`,
      );
      expect(md).toContain(
        "the scan lacked evidence. The homepage answered HTTP 403.",
      );
    },
  );

  it("explains missing evidence in older reports without reason text", () => {
    const md = generateMarkdownSummary(
      report([
        cat({
          id: "agent-interfaces",
          checks: [
            check({
              status: CheckStatus.NotApplicable,
              tags: ["skipped:no-evidence"],
            }),
          ],
        }),
      ]),
    );
    expect(md).toContain(
      "1 audit was not assessed because the scan lacked evidence.\n",
    );
    expect(md).not.toContain("undefined");
  });

  it("uses the default explanation for an unscored legacy report", () => {
    const md = generateMarkdownSummary({
      ...report([]),
      overallScore: null,
      scoreTier: null,
    });
    expect(md).toContain(
      "_Not scored_ — this scan obtained too little evidence to judge the site.",
    );
    expect(md).not.toContain("null/100");
  });

  it("adds the project mark and keeps a readable plain-text identity", () => {
    const input = report([]);
    const before = structuredClone(input);
    const md = generateMarkdownSummary(input);
    expect(md).toContain(
      '[![Agent Lighthouse](https://forkpoint.github.io/agent-lighthouse/brand/kit/icons/icon-64.png "Agent Lighthouse logo")](https://forkpoint.github.io/agent-lighthouse/)',
    );
    expect(md).toContain("### Agent Lighthouse — AI readiness report");
    expect(md).toContain("Apache-2.0");
    expect(md).not.toContain("🗼");
    expect(input).toEqual(before);
  });

  it("prints an unassessed category as not assessed, not 0 / 100", () => {
    const md = generateMarkdownSummary(
      report([
        cat({
          id: "agentic-commerce",
          name: "Agentic Commerce",
          score: 0,
          assessedMass: 0,
        }),
      ]),
    );
    expect(md).toContain("| **Agentic Commerce** | _Not assessed_ | ⚪");
    expect(md).not.toContain("**0 / 100**");
  });

  it("states how many checks were advisory", () => {
    const md = generateMarkdownSummary(
      report([
        cat({
          id: "agent-interfaces",
          checks: [
            check({ tier: AuditTier.Scored }),
            check({
              id: "adv",
              tier: AuditTier.Informative,
              scoreDisplayMode: ScoreDisplayMode.Informative,
            }),
          ],
        }),
      ]),
    );
    expect(md).toContain("1 advisory check ran");
  });

  it("says nothing about advisories when there are none", () => {
    const md = generateMarkdownSummary(
      report([
        cat({
          id: "agent-interfaces",
          checks: [check({ tier: AuditTier.Scored })],
        }),
      ]),
    );
    expect(md).not.toContain("advisory");
  });

  it("pluralises the advisory count", () => {
    const md = generateMarkdownSummary(
      report([
        cat({
          id: "agent-interfaces",
          checks: [
            check({
              id: "a",
              tier: AuditTier.Informative,
              scoreDisplayMode: ScoreDisplayMode.Informative,
            }),
            check({ id: "b", tier: AuditTier.Experimental }),
          ],
        }),
      ]),
    );
    expect(md).toContain("2 advisory checks ran");
  });
});

describe("generateMarkdownSummary — an unscored scan", () => {
  it("says not scored, with the reason, instead of printing a number", () => {
    const md = generateMarkdownSummary({
      ...report([]),
      overallScore: null,
      scoreTier: null,
      scanValidity: {
        judgeable: false,
        evidence: {
          [EvidenceKey.OriginReachable]: false,
          [EvidenceKey.UnblockedFetches]: true,
          [EvidenceKey.RenderedBody]: false,
          [EvidenceKey.SampleAdequate]: false,
        },
        reasons: {
          [EvidenceKey.OriginReachable]: "The homepage answered HTTP 403.",
        },
        unscoredReason: "The homepage answered HTTP 403.",
      },
    });

    expect(md).toContain("_Not scored_");
    expect(md).toContain("HTTP 403");
    expect(md).not.toContain("/100");
  });
});

describe("generateMarkdownSummary — scan conditions", () => {
  it("renders the scan conditions section when conditions are present", () => {
    const md = generateMarkdownSummary({
      ...report([]),
      conditions: {
        url: "https://x.test/",
        pageType: { type: PageType.Homepage, source: PageTypeSource.Detected },
        origin: {
          origin: "https://x.test",
          version: "v1",
          readAt: "2026-09-02T08:00:00.000Z",
          cached: true,
        },
        coverage: {
          registryMass: 102.6,
          assessedMass: 94.2,
          pageMass: 70.8,
          originMass: 31.8,
          gatedMass: 0,
        },
        unscored: {
          totalCount: 15,
          informativeCount: 8,
          gatedCount: 0,
          reasons: { informative: 8, "not-applicable": 7 },
        },
      },
    });

    expect(md).toContain("**Scan Conditions:**");
    expect(md).toContain("`homepage` (detected)");
    expect(md).toContain("`cached` (version: `v1`");
    expect(md).toContain("`94.2 / 102.6` mass (92%)");
    expect(md).toContain("`15` (8 informative, 7 not applicable)");
  });

  it("handles zero registryMass cleanly in markdown without NaN%", () => {
    const md = generateMarkdownSummary({
      ...report([]),
      conditions: {
        url: "https://x.test/",
        pageType: { type: PageType.Homepage, source: PageTypeSource.Detected },
        origin: {
          origin: "https://x.test",
          version: "v1",
          readAt: "2026-09-02T08:00:00.000Z",
          cached: false,
        },
        coverage: {
          registryMass: 0,
          assessedMass: 0,
          pageMass: 0,
          originMass: 0,
          gatedMass: 0,
        },
        unscored: {
          totalCount: 0,
          informativeCount: 0,
          gatedCount: 0,
          reasons: {},
        },
      },
    });

    expect(md).not.toContain("NaN%");
    expect(md).toContain("`0 / 0` mass (0%)");
    expect(md).toContain("`fresh`");
  });
});

describe("scan conditions — the budget line", () => {
  const conditions = {
    url: "https://x.test/",
    pageType: { type: "homepage" as const, source: PageTypeSource.Detected },
    origin: {
      origin: "https://x.test",
      version: "v1",
      readAt: "2026-09-02T08:00:00.000Z",
      cached: false,
    },
    coverage: {
      registryMass: 100,
      assessedMass: 50,
      pageMass: 70,
      originMass: 30,
      gatedMass: 0,
    },
    unscored: {
      totalCount: 10,
      informativeCount: 8,
      gatedCount: 0,
      reasons: { informative: 8, "skipped-scan-budget": 2 },
    },
  };

  it("names the budget the scan stayed inside", () => {
    const md = generateMarkdownSummary({
      ...report([]),
      conditions: {
        ...conditions,
        budget: {
          limitMs: 180_000,
          elapsedMs: 42_400,
          exhausted: false,
          skippedCount: 0,
        },
      },
    });
    expect(md).toContain("- **Budget:** `42 s` of 180 s");
  });

  it("says the budget ran out and how many audits it cut", () => {
    const md = generateMarkdownSummary({
      ...report([]),
      conditions: {
        ...conditions,
        budget: {
          limitMs: 180_000,
          elapsedMs: 180_210,
          exhausted: true,
          skippedCount: 37,
        },
      },
    });
    expect(md).toContain(
      "- **Budget:** `ran out` at 180 s — 37 audits not assessed",
    );
  });

  it("says there was no budget when it was disabled", () => {
    const md = generateMarkdownSummary({
      ...report([]),
      conditions: {
        ...conditions,
        budget: {
          limitMs: 0,
          elapsedMs: 9_000,
          exhausted: false,
          skippedCount: 0,
        },
      },
    });
    expect(md).toContain("- **Budget:** `none` (9 s elapsed)");
  });

  it("prints no budget line for a report written before the budget existed", () => {
    const md = generateMarkdownSummary({ ...report([]), conditions });
    expect(md).not.toContain("**Budget:**");
  });

  it("states a scheduler stop that cost the audits requests", () => {
    const md = generateMarkdownSummary({
      ...report([]),
      conditions: {
        ...conditions,
        requestStop: {
          stopped: true,
          reason: HostStopReason.TooManyRequests,
          unsentCount: 41,
          affectedAuditCount: 12,
          affectedMass: 7.4,
        },
      },
    });
    expect(md).toContain(
      "- **Request Stop:** The site paused the scan after HTTP 429: 41 audit request(s) were not sent, affecting at least 12 audit(s) and 7.4 scored mass.",
    );
  });

  it("prints no stop line when nothing was held back", () => {
    const md = generateMarkdownSummary({
      ...report([]),
      conditions: {
        ...conditions,
        requestStop: {
          stopped: true,
          reason: HostStopReason.Forbidden,
          unsentCount: 0,
          affectedAuditCount: 0,
          affectedMass: 0,
        },
      },
    });
    expect(md).not.toContain("**Request Stop:**");
  });
});

describe("notices", () => {
  const obsolete = check({
    id: "agent-interfaces/retired-file",
    title: "Retired file still published",
    status: CheckStatus.Warn,
    score: 0.5,
    tier: AuditTier.Obsolete,
    scoreDisplayMode: ScoreDisplayMode.Informative,
    weight: 0,
    deprecated: {
      kind: NoticeKind.Obsolete,
      notice: "The vendor retired this file in 2024.",
      link: "https://example.com/retired",
      replacement: "Publish the successor file.",
    },
  });
  const absentObsolete = check({
    ...obsolete,
    id: "agent-interfaces/other-retired",
    title: "Other retired file",
    status: CheckStatus.NotApplicable,
    score: 0,
  });
  const unconsumed = check({
    id: "machine-discovery/llms-thing",
    title: "Unread file is well formed",
    tier: AuditTier.Informative,
    scoreDisplayMode: ScoreDisplayMode.Informative,
    weight: 0,
    deprecated: {
      kind: NoticeKind.Unconsumed,
      notice: "No AI vendor documents reading this file.",
      link: "https://example.com/evidence",
    },
  });

  it("lists found obsolete artifacts in their own section with the fix", () => {
    const md = generateMarkdownSummary(
      report([
        cat({
          id: "agent-interfaces",
          checks: [obsolete, absentObsolete, check({ id: "a/live" })],
        }),
      ]),
    );
    expect(md).toContain("Obsolete (not scored)");
    expect(md).toContain("Retired file still published");
    expect(md).toContain("The vendor retired this file in 2024.");
    expect(md).toContain("Publish the successor file.");
    expect(md).toContain("https://example.com/retired");
    expect(md).toContain("1 more obsolete check found nothing.");
    expect(md).not.toContain("Other retired file");
    // The category row counts only the live check.
    expect(md).toContain("1✓ 0! 0✗");
  });

  it("says an obsolete check that did not run did not run, not that it found nothing", () => {
    const md = generateMarkdownSummary(
      report([
        cat({
          id: "agent-interfaces",
          checks: [
            obsolete,
            check({
              ...absentObsolete,
              id: "agent-interfaces/errored-retired",
              tags: [TAG_SCAN_ERROR],
            }),
          ],
        }),
      ]),
    );
    expect(md).not.toContain("found nothing");
    expect(md).toContain("1 obsolete check did not run.");
  });

  it("prints no obsolete section when nothing obsolete was found", () => {
    const md = generateMarkdownSummary(
      report([cat({ id: "agent-interfaces", checks: [absentObsolete] })]),
    );
    expect(md).not.toContain("Obsolete (not scored)");
  });

  it("prints the notice of an unconsumed check that ran", () => {
    const md = generateMarkdownSummary(
      report([cat({ id: "machine-discovery", checks: [unconsumed] })]),
    );
    expect(md).toContain("No AI vendor reads this");
    expect(md).toContain("No AI vendor documents reading this file.");
  });
});

it("shows evidence-backed optional advice without failed-check styling", () => {
  const advice = check({
    id: "optional-example",
    title: "Optional policy choices",
    status: CheckStatus.NotApplicable,
    tier: AuditTier.Informative,
    scoreDisplayMode: ScoreDisplayMode.Informative,
    fix: "Choose each purpose independently.",
    details: {
      optionalGuidance: true,
      declarations: ["search: Not declared"],
      verification: ["External compliance cannot be proven."],
    },
  });
  const output = generateMarkdownSummary(
    report([cat({ id: "agent-interfaces", checks: [advice] })]),
  );
  expect(output).toContain("Optional guidance (not scored)");
  expect(output).toContain("search: Not declared");
  expect(output).toContain("Choose each purpose independently.");
  expect(output).toContain("External compliance cannot be proven.");
  const skipped = generateMarkdownSummary(
    report([
      cat({
        id: "agent-interfaces",
        checks: [{ ...advice, tags: [TAG_SCAN_ERROR] }],
      }),
    ]),
  );
  expect(skipped).not.toContain("Optional guidance (not scored)");
});

it.each([CheckStatus.Pass, CheckStatus.Warn])(
  "renders declared %s policy evidence as literal text",
  (status) => {
    const evidence =
      "[link](https://evil.test) ![image](https://evil.test/pixel) `code` **bold** <img src=x> </pre>\n# heading";
    const result = generateMarkdownSummary(
      report([
        cat({
          id: "access-crawl-control",
          checks: [
            check({
              status,
              tier: AuditTier.Informative,
              details: {
                optionalGuidance: true,
                declarations: [evidence],
                syntaxErrors: [evidence],
                conditionalEdits: [evidence],
                verification: [evidence],
              },
            }),
          ],
        }),
      ]),
    );
    const literal =
      "<pre>[link](https://evil.test) ![image](https://evil.test/pixel) `code` **bold** &lt;img src=x&gt; &lt;/pre&gt;\n# heading</pre>";
    expect(result.split(literal)).toHaveLength(5);
    expect(result).not.toContain("<img src=x>");
    expect(result).toContain("Optional guidance (not scored)");
  },
);
