import { describe, expect, it } from "vitest";
import {
  AttemptOutcome,
  CheckPriority,
  CheckStatus,
  PageType,
  PageTypeSource,
  ScoreDisplayMode,
  TAG_SKIPPED_NO_EVIDENCE,
  WafProvider,
  type ScanReport,
} from "@forkpoint/agent-lighthouse-core";
import {
  buildReportView,
  buildFindingSummary,
} from "@forkpoint/agent-lighthouse-report";
import { findingLines } from "./finding-block";

describe("terminal findings", () => {
  it("explains unread pages, scanner rate limits and priorities without repeating terminal controls", () => {
    const url = "https://example.com/";
    const report: ScanReport = {
      scanId: "fixture",
      url,
      domain: "example.com",
      durationMs: 1,
      scannedAt: "2026-01-01T00:00:00.000Z",
      overallScore: null,
      scoreTier: null,
      pagesScanned: [],
      pageAttempts: [
        {
          url,
          pageType: PageType.Homepage,
          source: PageTypeSource.Detected,
          outcome: AttemptOutcome.Unread,
          status: 429,
        },
      ],
      topPasses: [],
      topFails: [],
      recommendations: [],
      wafProtection: {
        isBlocked: true,
        provider: WafProvider.RateLimited,
        name: "Rate limit",
        reason: "HTTP 429 at robots.txt\x1b[2J",
      },
      categories: [
        {
          id: "agent-interfaces",
          name: "Agent interfaces",
          weight: 1,
          score: 0,
          passCount: 0,
          warnCount: 1,
          failCount: 0,
          checks: [
            {
              id: "agent-interfaces/warning",
              category: "agent-interfaces",
              title: "Check the declaration",
              description: "The audit inspected the declaration.",
              status: CheckStatus.Warn,
              score: 0.5,
              scoreDisplayMode: ScoreDisplayMode.Binary,
              priority: CheckPriority.High,
              impact: "",
              fix: "Review the declaration.\x1b[2J",
            },
            {
              id: "agent-interfaces/gated",
              category: "agent-interfaces",
              title: "Unavailable audit",
              description: "",
              status: CheckStatus.NotApplicable,
              score: 0,
              scoreDisplayMode: ScoreDisplayMode.Binary,
              priority: CheckPriority.High,
              impact: "",
              fix: "Do not prescribe this.",
              tags: [TAG_SKIPPED_NO_EVIDENCE],
            },
          ],
        },
      ],
    };
    const output = findingLines(
      buildFindingSummary(buildReportView(report)),
    ).join("\n");
    expect(output).toContain("Scan rate limited");
    expect(output).toContain(
      "1 sampled page was unavailable for page analysis (1 HTTP 429).",
    );
    expect(output).toContain(
      "1 audit was not assessed because the scan lacked evidence.",
    );
    expect(output).toContain(
      "Check the declaration · high priority · warning to review",
    );
    expect(output).toContain("Review the declaration.");
    expect(output).not.toContain("Do not prescribe this.");
    expect(output).not.toContain("\x1b");
  });
});
