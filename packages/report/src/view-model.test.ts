import { describe, it, expect } from "vitest";
import type {
  CategoryResult,
  CheckResult,
  ScanReport,
} from "@forkpoint/agent-lighthouse-core";
import {
  CATEGORY_MASS,
  TAG_SCAN_ERROR,
  TAG_SKIPPED_NO_EVIDENCE,
  TAG_SKIPPED_PAGE_TYPE,
  AuditTier,
  CheckPriority,
  CheckStatus,
  CoverageProvenance,
  EvidenceGrade,
  EvidenceKey,
  NoticeKind,
  PageType,
  PageTypeSource,
  ScoreDisplayMode,
  ScoreTier,
} from "@forkpoint/agent-lighthouse-core";
import { buildReportView } from "./view-model";

// ── Fixtures ────────────────────────────────────────────────────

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

function report(
  categories: CategoryResult[],
  over: Partial<ScanReport> = {},
): ScanReport {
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
    ...over,
  };
}

/**
 * A category's real evidence mass, not a hand-written fraction.
 *
 * `CategoryResult.weight` carries the summed weight of the category's
 * registered audits, so a fixture that hard-codes 0.15 pins a number the
 * engine never produces and cannot notice when the real mass drifts.
 */
const mass = (id: string): number => {
  const value = CATEGORY_MASS[id];
  if (value === undefined)
    throw new Error(`no evidence mass for category ${id}`);
  return value;
};

// A report spanning two section groups with a mix of statuses on agent-interfaces.
function mixedReport(): ScanReport {
  return report([
    cat({
      id: "agent-interfaces",
      weight: mass("agent-interfaces"),
      assessedMass: mass("agent-interfaces"),
      score: 80,
      checks: [
        check({ id: "p1", status: CheckStatus.Pass }),
        check({
          id: "w1",
          status: CheckStatus.Warn,
          priority: CheckPriority.High,
        }),
        check({
          id: "f1",
          status: CheckStatus.Fail,
          priority: CheckPriority.Critical,
        }),
        check({
          id: "e1",
          status: CheckStatus.NotApplicable,
          tags: [TAG_SCAN_ERROR],
        }),
        check({
          id: "s1",
          status: CheckStatus.NotApplicable,
          tags: [TAG_SKIPPED_PAGE_TYPE],
        }),
        check({ id: "n1", status: CheckStatus.NotApplicable }),
      ],
    }),
    cat({
      id: "machine-discovery",
      weight: mass("machine-discovery"),
      assessedMass: mass("machine-discovery"),
      score: 60,
      checks: [
        check({
          id: "cd1",
          category: "machine-discovery",
          status: CheckStatus.Pass,
        }),
      ],
    }),
    cat({
      id: "answer-readiness",
      weight: mass("answer-readiness"),
      assessedMass: mass("answer-readiness"),
      score: 100,
      checks: [
        check({
          id: "ar1",
          category: "answer-readiness",
          status: CheckStatus.Pass,
        }),
      ],
    }),
  ]);
}

// ── Tests ───────────────────────────────────────────────────────

describe("buildReportView", () => {
  it("groups categories into their section groups with a weighted roll-up score", () => {
    const v = buildReportView(mixedReport());
    // technicalFoundation has no categories present → dropped.
    expect(v.groups.map((g) => g.key)).toEqual([
      "agenticReadiness",
      "aiSearchOptimization",
    ]);
    // agenticReadiness = the two categories' scores weighted by their real
    // evidence mass, computed here from the same source the fixture uses.
    const ai = mass("agent-interfaces");
    const md = mass("machine-discovery");
    expect(v.groups[0]!.score).toBe(
      Math.round((80 * ai + 60 * md) / (ai + md)),
    );
    expect(v.groups[0]!.label).toBe("Agentic Readiness");
    // aiSearchOptimization has one category, so its roll-up is that score.
    expect(v.groups[1]!.score).toBe(100);
  });

  it("marks a category with no scored verdict as not assessed", () => {
    const v = buildReportView(
      report([
        cat({
          id: "agentic-commerce",
          weight: mass("agentic-commerce"),
          assessedMass: 0,
          score: 0,
          checks: [check({ id: "na1", status: CheckStatus.NotApplicable })],
        }),
        cat({
          id: "content-extraction",
          weight: mass("content-extraction"),
          score: 100,
          checks: [
            check({ id: "s1", status: CheckStatus.Pass, weight: 1 }),
            // A scored-tier audit the scan ran as informative: no weight.
            check({
              id: "i1",
              status: CheckStatus.Fail,
              weight: 0,
              scoreDisplayMode: ScoreDisplayMode.Informative,
            }),
          ],
        }),
      ]),
    );
    const byId = new Map(v.categories.map((c) => [c.id, c]));
    expect(byId.get("agentic-commerce")!.assessed).toBe(false);
    expect(byId.get("content-extraction")!.assessed).toBe(true);
    expect(byId.get("content-extraction")!.counts.advisory).toBe(1);
  });

  it("leaves an unassessed category out of its group's roll-up", () => {
    const v = buildReportView(
      report([
        cat({
          id: "agent-interfaces",
          weight: mass("agent-interfaces"),
          assessedMass: 2,
          score: 80,
        }),
        cat({
          id: "machine-discovery",
          weight: mass("machine-discovery"),
          assessedMass: 0,
          score: 0,
        }),
      ]),
    );
    expect(v.groups[0]!.score).toBe(80);
    expect(v.groups[0]!.assessed).toBe(true);
  });

  it("marks a group with no assessed category as not assessed", () => {
    const v = buildReportView(
      report([cat({ id: "agent-interfaces", assessedMass: 0, score: 0 })]),
    );
    expect(v.groups[0]!.assessed).toBe(false);
  });

  it("returns categories flat in canonical order regardless of input order", () => {
    const v = buildReportView(
      report([
        cat({ id: "answer-readiness" }),
        cat({ id: "agent-interfaces" }),
      ]),
    );
    // agent-interfaces precedes answer-readiness in CATEGORY_ORDER.
    expect(v.categories.map((c) => c.id)).toEqual([
      "agent-interfaces",
      "answer-readiness",
    ]);
  });

  it("splits assessed checks from not-applicable and counts them", () => {
    const v = buildReportView(mixedReport());
    const at = v.categories.find((c) => c.id === "agent-interfaces")!;
    expect(at.checks.map((c) => c.id)).toEqual(["p1", "w1", "f1"]); // assessed only
    expect(at.notApplicable.map((c) => c.id)).toEqual(["e1", "s1", "n1"]);
    expect(at.counts).toEqual({
      pass: 1,
      warn: 1,
      fail: 1,
      na: 3,
      advisory: 0,
      obsolete: 0,
      total: 3,
    });
  });

  it("buckets coverage by na tag across all categories", () => {
    const v = buildReportView(mixedReport());
    expect(v.coverage).toMatchObject({
      ran: 5, // p1,w1,f1 + cd1 + ar1
      errored: 1, // e1
      skippedByPageType: 1, // s1
      notApplicable: 1, // n1 (untagged na)
    });
    expect(v.coverage.erroredChecks.map((c) => c.id)).toEqual(["e1"]);
  });

  it("counts gated checks apart, and carries the reason that explains the number", () => {
    const v = buildReportView(
      report(
        [
          cat({
            id: "agent-interfaces",
            checks: [
              check({
                id: "g1",
                status: CheckStatus.NotApplicable,
                score: 0,
                tags: ["skipped:no-evidence"],
              }),
              check({
                id: "g2",
                status: CheckStatus.NotApplicable,
                score: 0,
                tags: ["skipped:no-evidence"],
              }),
              check({ id: "p1" }),
            ],
          }),
        ],
        {
          scanValidity: {
            judgeable: true,
            evidence: {
              [EvidenceKey.OriginReachable]: true,
              [EvidenceKey.UnblockedFetches]: true,
              [EvidenceKey.RenderedBody]: false,
              [EvidenceKey.SampleAdequate]: false,
            },
            reasons: {
              [EvidenceKey.RenderedBody]:
                "None of the 3 fetched page(s) served readable text.",
            },
          },
        },
      ),
    );

    expect(v.coverage.skippedNoEvidence).toBe(2);
    // The gated checks must not also be counted as plain not-applicable.
    expect(v.coverage.notApplicable).toBe(0);
    expect(v.coverage.noEvidenceReasons).toEqual([
      "None of the 3 fetched page(s) served readable text.",
    ]);
  });

  it("carries a null score through as null, never as zero", () => {
    const v = buildReportView(
      report([cat({ id: "agent-interfaces", checks: [check({ id: "p1" })] })], {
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
      }),
    );

    expect(v.overallScore).toBeNull();
    expect(v.scoreTier).toBeNull();
    expect(v.unscoredReason).toBe("The homepage answered HTTP 403.");
  });

  it("orders topFixes by priority (fail+warn) and topPasses by category weight", () => {
    const v = buildReportView(mixedReport());
    expect(v.topFixes.map((c) => c.id)).toEqual(["f1", "w1"]); // critical before high
    // Passes sort by owning category mass, descending. The expected order is
    // derived from the live masses rather than written out, so it stays true
    // when the registry moves audits between categories or adds them.
    const expectedOrder = (
      [
        ["p1", "agent-interfaces"],
        ["cd1", "machine-discovery"],
        ["ar1", "answer-readiness"],
      ] as const
    )
      .slice()
      .sort((a, b) => mass(b[1]) - mass(a[1]))
      .map(([id]) => id);
    expect(v.topPasses.map((c) => c.id)).toEqual(expectedOrder);
  });

  it("excludes informative checks from topFixes and topPasses", () => {
    const v = buildReportView(
      report([
        cat({
          id: "agent-interfaces",
          weight: mass("agent-interfaces"),
          checks: [
            check({
              id: "inf-fail",
              status: CheckStatus.Fail,
              priority: CheckPriority.Critical,
              scoreDisplayMode: ScoreDisplayMode.Informative,
            }),
            check({
              id: "norm-fail",
              status: CheckStatus.Fail,
              priority: CheckPriority.High,
            }),
            check({
              id: "inf-pass",
              status: CheckStatus.Pass,
              scoreDisplayMode: ScoreDisplayMode.Informative,
            }),
            check({ id: "norm-pass", status: CheckStatus.Pass }),
          ],
        }),
      ]),
    );
    expect(v.topFixes.map((c) => c.id)).toEqual(["norm-fail"]);
    expect(v.topPasses.map((c) => c.id)).toEqual(["norm-pass"]);
  });

  it("ranks ties by verdict and available evidence without changing the report", () => {
    const scoped = {
      provenance: CoverageProvenance.All,
      selectedUrls: [],
      inputUrls: [],
      unreadUrls: [],
    };
    const r = report([
      cat({
        id: "agent-interfaces",
        checks: [
          check({
            id: "warning",
            status: CheckStatus.Warn,
            coverage: scoped,
            evidenceGrade: EvidenceGrade.A,
          }),
          check({
            id: "partial",
            status: CheckStatus.Fail,
            coverage: { ...scoped, unsentUrls: ["https://example.com/held"] },
            evidenceGrade: EvidenceGrade.A,
          }),
          check({
            id: "recorded-b",
            status: CheckStatus.Fail,
            coverage: scoped,
            evidenceGrade: EvidenceGrade.B,
          }),
          check({
            id: "recorded-a",
            status: CheckStatus.Fail,
            coverage: scoped,
            evidenceGrade: EvidenceGrade.A,
          }),
          check({ id: "legacy", status: CheckStatus.Fail }),
          check({
            id: "experimental",
            status: CheckStatus.Fail,
            tier: AuditTier.Experimental,
          }),
        ],
      }),
    ]);
    const original = structuredClone(r);
    expect(buildReportView(r).topFixes.map((c) => c.id)).toEqual([
      "recorded-a",
      "recorded-b",
      "legacy",
      "partial",
      "warning",
    ]);
    expect(r).toEqual(original);
  });

  it("honours topN for topFixes / topPasses", () => {
    const many = report([
      cat({
        id: "agent-interfaces",
        checks: Array.from({ length: 5 }, (_v, i) =>
          check({
            id: `f${i}`,
            status: CheckStatus.Fail,
            priority: CheckPriority.High,
          }),
        ),
      }),
    ]);
    expect(buildReportView(many, { topN: 2 }).topFixes).toHaveLength(2);
  });

  it("applies the priority filter to checks, categories, and recommendations", () => {
    const v = buildReportView(mixedReport(), {
      priority: CheckPriority.Critical,
    });
    // only f1 (critical) survives → only agent-interfaces remains.
    expect(v.categories.map((c) => c.id)).toEqual(["agent-interfaces"]);
    expect(v.categories[0]!.checks.map((c) => c.id)).toEqual(["f1"]);
    expect(v.groups.map((g) => g.key)).toEqual(["agenticReadiness"]);
  });

  it("filters recommendations by priority when requested", () => {
    const r = report(
      [
        cat({
          id: "agent-interfaces",
          checks: [
            check({ status: CheckStatus.Fail, priority: CheckPriority.Low }),
          ],
        }),
      ],
      {
        recommendations: [
          { priority: CheckPriority.Critical, description: "crit" },
          { priority: CheckPriority.Low, description: "low" },
        ],
      },
    );
    expect(
      buildReportView(r, { priority: CheckPriority.Low }).recommendations,
    ).toEqual([{ priority: CheckPriority.Low, description: "low" }]);
  });

  it("guards the group roll-up against a zero total weight", () => {
    const v = buildReportView(
      report([cat({ id: "agent-interfaces", weight: 0, score: 90 })]),
    );
    expect(v.groups[0]!.score).toBe(0);
  });

  it("fills defaults for optional report fields", () => {
    const {
      summary: _summary,
      readinessVitals: _vitals,
      readinessScore: _readiness,
      ...bare
    } = report([cat({ id: "agent-interfaces" })], { overallScore: 55 });
    const v = buildReportView(bare);
    expect(v.summary).toBe("");
    expect(v.vitals).toEqual({
      commerce: 0,
      content: 0,
      botAccessibility: 0,
      technical: 0,
    });
    expect(v.readinessScore).toBe(55); // falls back to overallScore
  });
});

describe("tier counts", () => {
  it("counts advisory checks per category", () => {
    const view = buildReportView(
      report([
        cat({
          id: "agent-interfaces",
          checks: [
            check({ id: "agent-interfaces/a", tier: AuditTier.Scored }),
            check({
              id: "structured-data/claimreview-advisory",
              tier: AuditTier.Informative,
              scoreDisplayMode: ScoreDisplayMode.Informative,
              status: CheckStatus.Fail,
              score: 0,
            }),
          ],
        }),
      ]),
    );
    expect(view.categories[0]!.counts.advisory).toBe(1);
  });

  it("does not count a not-applicable advisory check", () => {
    const view = buildReportView(
      report([
        cat({
          id: "agent-interfaces",
          checks: [
            check({
              tier: AuditTier.Informative,
              scoreDisplayMode: ScoreDisplayMode.Informative,
              status: CheckStatus.NotApplicable,
              score: 0,
            }),
          ],
        }),
      ]),
    );
    expect(view.categories[0]!.counts.advisory).toBe(0);
  });

  it("counts an experimental check as advisory", () => {
    const view = buildReportView(
      report([
        cat({
          id: "agent-interfaces",
          checks: [check({ tier: AuditTier.Experimental })],
        }),
      ]),
    );
    expect(view.categories[0]!.counts.advisory).toBe(1);
  });

  it("passes through conditions from ScanReport to ReportView", () => {
    const conditions = {
      url: "https://x.test/",
      pageType: { type: "homepage" as const, source: PageTypeSource.Detected },
      origin: {
        origin: "https://x.test",
        version: "v1",
        readAt: "2026-09-02T08:00:00.000Z",
        cached: true,
      },
      coverage: {
        registryMass: 100,
        assessedMass: 85,
        pageMass: 60,
        originMass: 40,
        gatedMass: 0,
      },
      unscored: {
        totalCount: 10,
        informativeCount: 4,
        gatedCount: 0,
        reasons: { informative: 4, "not-applicable": 6 },
      },
    };

    const view = buildReportView({
      ...report([]),
      conditions,
    });

    expect(view.conditions).toEqual(conditions);
  });

  it("handles reports without conditions gracefully (backward compatibility)", () => {
    const view = buildReportView(report([]));
    expect(view.conditions).toBeUndefined();
  });
});

describe("obsolete tier", () => {
  const notice = {
    kind: NoticeKind.Obsolete,
    notice: "The vendor retired this file.",
    link: "https://example.com/retired",
    replacement: "Publish the successor file.",
  };
  const obsolete = (over: Partial<CheckResult>): CheckResult =>
    check({
      tier: AuditTier.Obsolete,
      scoreDisplayMode: ScoreDisplayMode.Informative,
      weight: 0,
      deprecated: notice,
      ...over,
    });

  function obsoleteReport(): ScanReport {
    return report([
      cat({
        id: "agent-interfaces",
        checks: [
          check({ id: "agent-interfaces/live", status: CheckStatus.Pass }),
          obsolete({
            id: "agent-interfaces/retired-a",
            status: CheckStatus.NotApplicable,
            score: 0,
          }),
          obsolete({
            id: "agent-interfaces/retired-b",
            status: CheckStatus.Warn,
            score: 0.5,
          }),
        ],
      }),
      cat({
        id: "structured-data",
        checks: [
          obsolete({
            id: "structured-data/retired-c",
            status: CheckStatus.Warn,
            score: 0.5,
          }),
        ],
      }),
    ]);
  }

  it("keeps obsolete checks out of the category's counts and lists", () => {
    const v = buildReportView(obsoleteReport());
    const ai = v.categories.find((c) => c.id === "agent-interfaces")!;
    expect(ai.checks.map((c) => c.id)).toEqual(["agent-interfaces/live"]);
    expect(ai.notApplicable).toEqual([]);
    expect(ai.counts).toEqual({
      pass: 1,
      warn: 0,
      fail: 0,
      na: 0,
      advisory: 0,
      obsolete: 1,
      total: 1,
    });
  });

  it("collects every obsolete check into its own section, found first", () => {
    const v = buildReportView(obsoleteReport());
    expect(v.obsolete.found.map((c) => c.id)).toEqual([
      "agent-interfaces/retired-b",
      "structured-data/retired-c",
    ]);
    expect(v.obsolete.absent.map((c) => c.id)).toEqual([
      "agent-interfaces/retired-a",
    ]);
  });

  it("never offers an obsolete warn as a top fix", () => {
    const v = buildReportView(obsoleteReport());
    expect(v.topFixes).toEqual([]);
  });

  it("never counts an obsolete check that did not run as found nothing", () => {
    const base = obsoleteReport();
    const ran = base.categories[0]!;
    const v = buildReportView({
      ...base,
      categories: [
        {
          ...ran,
          checks: [
            ...ran.checks,
            obsolete({
              id: "agent-interfaces/retired-errored",
              status: CheckStatus.NotApplicable,
              score: 0,
              tags: [TAG_SCAN_ERROR],
            }),
            obsolete({
              id: "agent-interfaces/retired-skipped",
              status: CheckStatus.NotApplicable,
              score: 0,
              tags: [TAG_SKIPPED_NO_EVIDENCE],
            }),
          ],
        },
        ...base.categories.slice(1),
      ],
    });
    expect(v.obsolete.absent.map((c) => c.id)).toEqual([
      "agent-interfaces/retired-a",
    ]);
    expect(v.obsolete.unrun.map((c) => c.id)).toEqual([
      "agent-interfaces/retired-errored",
      "agent-interfaces/retired-skipped",
    ]);
  });
});

it("keeps optional absence advice out of counts, scores and top fixes", () => {
  const advice = check({
    id: "optional-example",
    status: CheckStatus.NotApplicable,
    tier: AuditTier.Informative,
    scoreDisplayMode: ScoreDisplayMode.Informative,
    details: { optionalGuidance: true },
  });
  const before = buildReportView(
    report([cat({ id: "agent-interfaces", checks: [] })]),
  );
  const view = buildReportView(
    report([cat({ id: "agent-interfaces", checks: [advice] })]),
  );
  expect(view.optionalGuidance).toEqual([advice]);
  expect(view.overallScore).toBe(before.overallScore);
  expect(view.topFixes).toEqual(before.topFixes);
  expect(view.categories[0]?.counts.total).toBe(0);
  expect(view.categories[0]?.checks).toEqual([]);
  for (const tags of [
    [TAG_SCAN_ERROR],
    [TAG_SKIPPED_NO_EVIDENCE],
    [TAG_SKIPPED_PAGE_TYPE],
  ]) {
    expect(
      buildReportView(
        report([
          cat({ id: "agent-interfaces", checks: [{ ...advice, tags }] }),
        ]),
      ).optionalGuidance,
    ).toEqual([]);
  }
  expect(
    buildReportView(
      report([
        cat({ id: "agent-interfaces", checks: [{ ...advice, details: {} }] }),
      ]),
    ).optionalGuidance,
  ).toEqual([]);
});
