import { gunzipSync, gzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { TAG_SKIPPED_NO_EVIDENCE } from "./constants";
import { hydratePortableReport, toPortableReport } from "./portable-report";
import {
  AuditTier,
  CheckPriority,
  CheckStatus,
  CoverageProvenance,
  EvidenceGrade,
  ScoreDisplayMode,
  ScoreTier,
} from "./types";
import {
  PORTABLE_REPORT_MAX_COMPRESSED_BYTES,
  PORTABLE_REPORT_MAX_REPORT_BYTES,
  type CheckResult,
  type ScanReport,
} from "./contracts";

const url = "https://example.test/";
const coverage = {
  provenance: CoverageProvenance.Declared,
  selectedUrls: [url],
  inputUrls: [url],
  unreadUrls: [],
};
const custom: CheckResult = {
  id: "custom/unknown-to-built-in-registry",
  category: "custom",
  title: "Custom finding",
  description: "A custom registry describes its own audits.",
  status: CheckStatus.Fail,
  score: 0,
  weight: 0.6,
  tier: AuditTier.Scored,
  evidenceGrade: EvidenceGrade.B,
  scoreDisplayMode: ScoreDisplayMode.Binary,
  priority: CheckPriority.Critical,
  impact: "The original impact",
  fix: "The configured remediation",
  details: {
    docsUrl: "https://example.test/docs",
    evidenceUrl: "https://example.test/source",
    customOutput: ["kept", "verbatim"],
  },
  coverage,
};

function makeReport(): ScanReport {
  const advisory = {
    ...custom,
    scoreDisplayMode: ScoreDisplayMode.Informative,
    weight: 0,
  };
  const skipped: CheckResult = {
    ...custom,
    id: "custom/skipped-finding",
    status: CheckStatus.NotApplicable,
    tags: [TAG_SKIPPED_NO_EVIDENCE],
    coverage: { ...coverage, inputUrls: [], unreadUrls: [url] },
    advisoryResults: [advisory],
  };
  return {
    scanId: "test",
    url,
    domain: "example.test",
    overallScore: 0,
    scoreTier: ScoreTier.NotReady,
    summary: "The recorded summary",
    categories: [
      {
        id: "custom",
        name: "Custom section",
        weight: 1.2,
        registryMass: 1.2,
        assessedMass: 0.6,
        score: 0,
        checks: [custom, skipped],
        passCount: 0,
        warnCount: 0,
        failCount: 1,
      },
      {
        id: "empty",
        name: "An empty section",
        weight: 0,
        score: 0,
        checks: [],
        passCount: 0,
        warnCount: 0,
        failCount: 0,
      },
    ],
    topPasses: [],
    topFails: [structuredClone(custom)],
    checkResults: [structuredClone(custom), skipped],
    categoryScores: { custom: 0, empty: 0 },
    recommendations: [
      custom,
      {
        description: "A standalone recommendation",
        priority: CheckPriority.Low,
      },
    ],
    pagesScanned: [],
    scannedAt: "2026-11-15T20:00:00.000Z",
    durationMs: 1200,
    readinessScore: 50,
    readinessVitals: {
      commerce: 100,
      content: 0,
      botAccessibility: 50,
      technical: 0,
    },
  };
}

describe("portable reports", () => {
  it("writes standard gzip and preserves custom audit metadata, advisory findings and scored stubs", () => {
    const report = makeReport();
    const portable = toPortableReport(report);

    expect(portable.byteLength).toBeLessThan(
      Buffer.byteLength(JSON.stringify(report)),
    );
    expect(JSON.parse(gunzipSync(portable).toString("utf8"))).toEqual(report);
    expect(hydratePortableReport(portable)).toEqual(report);
  });

  it("reads JSON independently compressed with gzip", () => {
    const report = makeReport();
    const compressed = gzipSync(JSON.stringify(report, null, 2));
    expect(hydratePortableReport(compressed)).toEqual(report);
  });

  it("rejects a malformed outcome at the hydration boundary", () => {
    const report = makeReport();
    report.categories[0]!.checks[0] = { ...custom, score: 8 };
    expect(() =>
      hydratePortableReport(gzipSync(JSON.stringify(report))),
    ).toThrow("categories.0.checks.0.score");
    expect(() => toPortableReport(report)).toThrow(
      "categories.0.checks.0.score",
    );
  });

  it("rejects files that are not valid gzip-compressed JSON", () => {
    const gzip = toPortableReport(makeReport());
    for (const invalid of [Buffer.alloc(40), gzip.subarray(0, -4)]) {
      expect(() => hydratePortableReport(invalid)).toThrow(
        "gzip-compressed JSON report (.json.gz)",
      );
    }
    for (const invalid of [
      gzipSync("not a JSON report"),
      gzipSync(Buffer.from([0xc3, 0x28])),
    ]) {
      expect(() => hydratePortableReport(invalid)).toThrow(
        "payload must be UTF-8 JSON",
      );
    }
  });

  it("rejects oversized compressed or expanded payloads", () => {
    const oversized = Buffer.alloc(PORTABLE_REPORT_MAX_COMPRESSED_BYTES + 1);
    expect(() => hydratePortableReport(oversized)).toThrow(
      "8 MiB portable report limit",
    );

    const expanded = gzipSync(
      Buffer.alloc(PORTABLE_REPORT_MAX_REPORT_BYTES + 1),
    );
    expect(() => hydratePortableReport(expanded)).toThrow(
      "32 MiB portable report limit",
    );
  });
});
