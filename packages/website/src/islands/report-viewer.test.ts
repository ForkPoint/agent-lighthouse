import { gzipSync } from "node:zlib";
import { describe, it, expect, vi } from "vitest";
import {
  ReportShapeError,
  readReport,
  scanLine,
  summarize,
  scoreClass,
} from "./report-viewer";
import {
  AttemptOutcome,
  AuditTier,
  CheckStatus,
  ClassificationConfidence,
  CoverageProvenance,
  PageType,
  PageTypeSource,
  PORTABLE_REPORT_MAX_REPORT_BYTES,
  ScoreTier,
  toPortableReport,
} from "@forkpoint/agent-lighthouse-core";

/**
 * `summarize` reads a file the visitor chose. Nothing about its contents is
 * known: it can be another tool's export, a truncated download, or something
 * written to break the page. These pin what it does with each of those.
 *
 * The pure half only — `mountReportViewer` is exercised against a DOM in
 * `report-viewer.dom.test.ts`.
 */
const REPORT = {
  scanId: "scan-1",
  url: "https://example.com/",
  domain: "example.com",
  overallScore: 74,
  scoreTier: ScoreTier.PartiallyReady,
  categories: [
    {
      id: "ai-discovery",
      name: "AI Discovery",
      weight: 1,
      score: 91,
      checks: [{ id: "a" }, { id: "b" }],
    },
    {
      id: "agentic-commerce",
      name: "Agentic Commerce",
      weight: 1,
      score: 42,
      checks: [],
    },
  ],
  pagesScanned: [
    { url: "https://example.com/", pageType: "home" },
    { url: "https://example.com/p/1", pageType: PageType.Product },
  ],
  durationMs: 4200,
  scannedAt: "2026-08-23T10:00:00.000Z",
};

describe("opening portable files", () => {
  const portable = toPortableReport({
    scanId: REPORT.scanId,
    url: REPORT.url,
    domain: REPORT.domain,
    overallScore: REPORT.overallScore,
    scoreTier: REPORT.scoreTier,
    categories: [],
    topPasses: [],
    topFails: [],
    recommendations: [],
    pagesScanned: [{ url: REPORT.url, pageType: PageType.Homepage }],
    durationMs: REPORT.durationMs,
    scannedAt: REPORT.scannedAt,
  });
  const file = (bytes: BlobPart) =>
    new File([bytes], "agent-lighthouse-report.json.gz");

  it("decompresses a valid portable report locally", async () => {
    await expect(readReport(file(portable))).resolves.toMatchObject({
      url: REPORT.url,
      score: REPORT.overallScore,
      pages: 1,
    });
  });

  it("reports malformed gzip and malformed report content", async () => {
    await expect(readReport(file(portable.subarray(0, -4)))).rejects.toThrow(
      "gzip-compressed JSON (.json.gz)",
    );
    const invalidReport = gzipSync('{"overallScore":500}');
    await expect(readReport(file(invalidReport))).rejects.toThrow(
      "invalid scan report",
    );
  });

  it("cancels decompression at the output limit", async () => {
    const oversized = gzipSync(
      Buffer.alloc(PORTABLE_REPORT_MAX_REPORT_BYTES + 1),
    );
    await expect(readReport(file(oversized))).rejects.toThrow(
      "decompressed report exceeds the 32 MiB limit",
    );
  });

  it("explains how to open portable reports on browsers without decompression", async () => {
    vi.stubGlobal("DecompressionStream", undefined);
    try {
      await expect(readReport(file(portable))).rejects.toThrow(
        "Decompress the .json.gz file",
      );
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("summarize", () => {
  it("uses recorded outcomes for the page sample beside the score", () => {
    const summary = summarize({
      ...REPORT,
      pageAttempts: [
        { outcome: AttemptOutcome.Read },
        { outcome: AttemptOutcome.Unread },
        { outcome: AttemptOutcome.Unread },
      ],
    });
    expect(summary.score).toBe(74);
    expect(scanLine(summary)).toBe("1 of 3 sampled pages read in 4.2s");
  });

  it("falls back to the scanned count when an outcome is missing", () => {
    const summary = summarize({
      ...REPORT,
      pageAttempts: [{ outcome: AttemptOutcome.Read }, {}],
    });
    expect(scanLine(summary)).toBe("2 pages scanned in 4.2s");
  });

  it("reads a real scan report", () => {
    const summary = summarize(REPORT);

    expect(summary.score).toBe(74);
    expect(summary.url).toBe("https://example.com/");
    expect(summary.tier).toBe("partially-ready");
    expect(summary.pages).toBe(2);
    expect(summary.durationMs).toBe(4200);
    expect(summary.categories).toEqual([
      { name: "AI Discovery", score: 91, checks: 2, assessed: true },
      { name: "Agentic Commerce", score: 42, checks: 0, assessed: true },
    ]);
  });

  it("refuses anything that is not a report, with a message a reader can act on", () => {
    for (const value of [
      null,
      42,
      "a string",
      [],
      {},
      { overallScore: "high" },
    ]) {
      expect(() => summarize(value)).toThrow(ReportShapeError);
    }
    expect(() => summarize({})).toThrow(/overallScore/);
  });

  it("accepts an explicit null score: that is a value, not an absence", () => {
    const summary = summarize({
      overallScore: null,
      url: "https://example.com/",
    });

    expect(summary.score).toBeNull();
    expect(summary.url).toBe("https://example.com/");
  });

  it("still refuses a report with no overallScore field at all", () => {
    expect(() => summarize({ url: "https://example.com/" })).toThrow(
      /overallScore/,
    );
  });

  it("survives a report missing everything but its score", () => {
    const summary = summarize({ overallScore: 0 });

    expect(summary.score).toBe(0);
    expect(summary.categories).toEqual([]);
    expect(summary.pages).toBe(0);
    expect(summary.durationMs).toBe(0);
    expect(summary.url).not.toBe("");
  });

  it("drops category entries that are not categories rather than throwing", () => {
    const summary = summarize({
      overallScore: 50,
      categories: [
        null,
        "x",
        { score: 10 },
        { name: "Real", score: 60, checks: "not an array" },
      ],
    });

    expect(summary.categories).toEqual([
      { name: "Unnamed category", score: 10, checks: 0, assessed: true },
      { name: "Real", score: 60, checks: 0, assessed: true },
    ]);
  });

  it("reads assessedMass 0 as a category with no score", () => {
    const summary = summarize({
      overallScore: 50,
      categories: [
        { name: "Agentic Commerce", score: 0, checks: [], assessedMass: 0 },
        { name: "AI Discovery", score: 80, checks: [], assessedMass: 4.2 },
      ],
    });
    expect(summary.categories.map((c) => c.assessed)).toEqual([false, true]);
  });

  it("pulls scores and durations back into a range the page can render", () => {
    const summary = summarize({
      overallScore: 10_000,
      durationMs: -5,
      categories: [
        { name: "Negative", score: -20 },
        { name: "NaN", score: Number.NaN },
      ],
    });

    expect(summary.score).toBe(100);
    expect(summary.durationMs).toBe(0);
    expect(summary.categories.map((c) => c.score)).toEqual([0, 0]);
  });

  it("truncates a field long enough to be a denial of service", () => {
    const summary = summarize({
      overallScore: 80,
      url: "https://example.com/".padEnd(50_000, "a"),
    });

    expect(summary.url.length).toBeLessThan(400);
  });

  it("does not treat report text as markup", () => {
    const summary = summarize({
      overallScore: 80,
      url: "<img src=x onerror=alert(1)>",
      categories: [{ name: "<script>alert(1)</script>", score: 10 }],
    });

    // Kept verbatim: escaping belongs at the DOM boundary, and the renderer
    // writes text nodes, so the value never reaches a markup parser.
    expect(summary.url).toBe("<img src=x onerror=alert(1)>");
    expect(summary.categories[0].name).toBe("<script>alert(1)</script>");
  });
});

describe("scoreClass", () => {
  it("follows the published badge bands, so one score has one colour", () => {
    expect(scoreClass(90)).toBe(scoreClass(100));
    expect(scoreClass(89)).not.toBe(scoreClass(90));
    expect(scoreClass(69)).not.toBe(scoreClass(70));
    expect(scoreClass(49)).not.toBe(scoreClass(50));
  });
});

describe("v7 scope preview", () => {
  it("keeps mixed advisory failures and unread URLs without counting another audit", () => {
    const report = {
      overallScore: 100,
      pagesScanned: [
        {
          url: "https://x.test/story",
          classification: {
            type: "article",
            source: PageTypeSource.Detected,
            confidence: ClassificationConfidence.Hint,
            signals: ["URL hint"],
          },
        },
      ],
      pageAttempts: [
        {
          url: "https://x.test/missing",
          pageType: PageType.Article,
          source: PageTypeSource.Declared,
          outcome: AttemptOutcome.Unread,
          status: 503,
        },
      ],
      categories: [
        {
          name: "Articles",
          score: 100,
          checks: [
            {
              id: "author",
              status: CheckStatus.Pass,
              coverage: {
                provenance: CoverageProvenance.Declared,
                selectedUrls: ["https://x.test/missing"],
                inputUrls: [],
                unreadUrls: ["https://x.test/missing"],
              },
              advisoryResults: [
                {
                  status: CheckStatus.Fail,
                  explanation: "Missing author",
                  coverage: {
                    provenance: CoverageProvenance.Detected,
                    selectedUrls: ["https://x.test/story"],
                    inputUrls: ["https://x.test/story"],
                    unreadUrls: [],
                  },
                },
              ],
            },
          ],
        },
      ],
    };
    const view = summarize(report);
    expect(view.categories[0]?.checks).toBe(1);
    for (const text of [
      "Advisory — not scored",
      "Missing author",
      "Unread URLs",
      "https://x.test/missing",
      "hint",
      "URL hint",
      "503",
    ])
      expect(view.pageScopeText).toContain(text);
  });
  it("labels obsolete and not-assessed results and says what was not recorded", () => {
    const report = {
      overallScore: 100,
      pageAttempts: [
        { url: "https://x.test/a", outcome: AttemptOutcome.Unread },
        {
          url: "https://x.test/b",
          outcome: AttemptOutcome.Read,
          status: 200,
          finalUrl: "https://www.x.test/b",
        },
      ],
      categories: [
        {
          name: "Mixed",
          checks: [
            null,
            {
              id: "old",
              tier: AuditTier.Obsolete,
              status: CheckStatus.Warn,
              coverage: {
                provenance: CoverageProvenance.Detected,
                selectedUrls: [],
                inputUrls: "https://x.test/a",
              },
            },
            {
              id: "na",
              status: CheckStatus.NotApplicable,
              displayValue: "0/3",
              coverage: { provenance: CoverageProvenance.Detected },
              advisoryResults: [
                { status: CheckStatus.Warn, explanation: "   " },
              ],
            },
          ],
        },
      ],
    };
    const lines = summarize(report).pageScopeText?.split("\n") ?? [];
    expect(lines).toContain(
      `Fetch: https://x.test/a — ${AttemptOutcome.Unread}, HTTP not recorded; not recorded (not recorded)`,
    );
    expect(lines).toContain(
      `Fetch: https://x.test/b (redirected to https://www.x.test/b) — ${AttemptOutcome.Read}, HTTP 200; not recorded (not recorded)`,
    );
    expect(lines).toContain(
      `[old] ${CheckStatus.Warn} — Obsolete — not scored`,
    );
    expect(lines).toContain("Selected URLs: none");
    expect(lines).toContain("Input URLs: not recorded");
    expect(lines).toContain(`[na] ${CheckStatus.NotApplicable} — Not assessed`);
    expect(lines).toContain("0/3");
    // The advisory result carries no coverage of its own; a blank explanation
    // is reported as missing rather than printed empty.
    expect(lines).toContain(`[na] ${CheckStatus.Warn} — Advisory — not scored`);
    expect(lines).toContain("Coverage not recorded.");
  });

  it("previews at most 300 audits across all categories", () => {
    const checks = (from: number) =>
      Array.from({ length: 200 }, (_, i) => ({
        id: `c${from + i}`,
        status: CheckStatus.Pass,
        coverage: { provenance: CoverageProvenance.Detected },
      }));
    const text = summarize({
      overallScore: 100,
      categories: [
        { name: "First", checks: checks(1) },
        { name: "Second", checks: checks(201) },
      ],
    }).pageScopeText;
    expect(text).toContain("[c300]");
    expect(text).not.toContain("[c301]");
  });

  it("does not invent scope for old files and tolerates malformed optional fields", () => {
    expect(summarize({ overallScore: 100 }).pageScopeText).toBeUndefined();
    expect(() =>
      summarize({
        overallScore: null,
        pageAttempts: [null, 2],
        categories: [
          {
            checks: [
              {
                coverage: { inputUrls: {}, selectedUrls: null },
                advisoryResults: [null, 2],
              },
            ],
          },
        ],
      }),
    ).not.toThrow();
  });
});

it.each([
  [-1, "text-red-400"],
  [0, "text-red-400"],
  [49, "text-red-400"],
  [49.5, "text-amber-300"],
  [50, "text-amber-300"],
  [69, "text-amber-300"],
  [69.5, "text-accent"],
  [70, "text-accent"],
  [89, "text-accent"],
  [89.5, "text-emerald-400"],
  [90, "text-emerald-400"],
  [101, "text-emerald-400"],
  [NaN, "text-red-400"],
  [Infinity, "text-red-400"],
])("maps score %s to the current viewer class", (score, tone) => {
  expect(scoreClass(score)).toBe(tone);
});
