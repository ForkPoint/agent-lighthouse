import type {
  CategoryResult,
  CheckRecommendation,
  CheckResult,
  ReadinessVitals,
  ScanReport,
  ScoreTier,
} from "@forkpoint/agent-lighthouse-core";
import {
  CATEGORY_MASS,
  CATEGORY_NAMES,
  countCategoryStatuses,
  hydratePortableReport,
  isInformative,
  CheckStatus,
} from "@forkpoint/agent-lighthouse-core";
import { CATEGORY_ORDER } from "./sections";
import { generateScanSummary } from "./summary";

export {
  hydratePortableReport,
  toPortableReport,
} from "@forkpoint/agent-lighthouse-core";

/**
 * Structural view of a persisted `scans` row. Kept dependency-free (no drizzle
 * import) so this lib stays client-safe and pure.
 */
export interface PersistedScanRow {
  browserAssessment?: ScanReport["browserAssessment"] | null;
  id: string;
  url: string;
  domain: string;
  overallScore: number | null;
  scoreTier: string | null;
  categoryScores: Record<string, number> | null;
  checkResults: CheckResult[] | null;
  recommendations: CheckRecommendation[] | null;
  pagesData: ScanReport["pagesScanned"] | null;
  pageAttempts?: ScanReport["pageAttempts"] | null;
  durationMs: number | null;
  readinessScore: number | null;
  readinessVitals: ReadinessVitals | null;
  productFields?: ScanReport["productFields"] | null;
  originEvidence?: ScanReport["originEvidence"] | null;
  conditions?: import("@forkpoint/agent-lighthouse-core").ScanConditions | null;
  previousScore?: number | null;
  scoreDelta?: number | null;
  createdAt?: Date | string | null;
  completedAt?: Date | string | null;
}

/**
 * Reconstruct the canonical nested `ScanReport` from a flattened DB row or
 * a compact PortableScanReport.
 *
 * The DB stores `checkResults` flat plus a `categoryScores` map; previously each
 * web surface (report page, pdf, shared report) re-grouped these by hand. This
 * helper does it once so they can all go through `buildReportView`.
 */
export function hydrateReport(
  row: PersistedScanRow | Parameters<typeof hydratePortableReport>[0],
): ScanReport {
  if ("schemaVersion" in row && "checks" in row) {
    return hydratePortableReport(row);
  }

  const checkResults = row.checkResults ?? [];
  const categoryScores = row.categoryScores ?? {};

  const present = new Set(checkResults.map((c) => c.category));
  // Canonical order first, then any unexpected categories not in the map.
  const orderedIds = [
    ...CATEGORY_ORDER.filter((id) => present.has(id) || id in categoryScores),
    ...[...present].filter((id) => !CATEGORY_ORDER.includes(id)),
  ];

  const categories: CategoryResult[] = orderedIds.map((id) => {
    const checks = checkResults.filter((c) => c.category === id);
    return {
      id,
      name: CATEGORY_NAMES[id] ?? id,
      weight: CATEGORY_MASS[id] ?? 0,
      score: categoryScores[id] ?? 0,
      checks,
      ...countCategoryStatuses(checks),
    };
  });

  const recommendations = row.recommendations ?? [];
  const order: Record<string, number> = {
    critical: 0,
    high: 1,
    medium: 2,
    low: 3,
  };
  // Informative checks are advisory-only: they never rank as a top fail or pass.
  const topFails = checkResults
    .filter(
      (c) =>
        (c.status === CheckStatus.Fail || c.status === CheckStatus.Warn) &&
        !isInformative(c),
    )
    .slice()
    .sort((a, b) => (order[a.priority] ?? 3) - (order[b.priority] ?? 3))
    .slice(0, 10);
  const topPasses = checkResults
    .filter((c) => c.status === CheckStatus.Pass && !isInformative(c))
    .slice()
    .sort(
      (a, b) =>
        (CATEGORY_MASS[b.category] ?? 0) - (CATEGORY_MASS[a.category] ?? 0),
    )
    .slice(0, 10);

  const createdAt =
    row.createdAt instanceof Date ? row.createdAt.toISOString() : row.createdAt;
  const report: ScanReport = {
    ...(row.browserAssessment != null && {
      browserAssessment: row.browserAssessment,
    }),
    scanId: row.id,
    url: row.url,
    domain: row.domain,
    // A stored row with no score is a scan that was not judgeable, not a scan
    // that scored zero. Keep the null; the renderers have a shape for it.
    overallScore: row.overallScore ?? null,
    scoreTier: (row.scoreTier as ScoreTier | null) ?? null,
    summary: "",
    categories,
    topPasses,
    topFails,
    categoryScores,
    checkResults,
    recommendations,
    pagesScanned: row.pagesData ?? [],
    pagesData: row.pagesData ?? [],
    ...(row.pageAttempts ? { pageAttempts: row.pageAttempts } : {}),
    scannedAt:
      (row.completedAt instanceof Date
        ? row.completedAt.toISOString()
        : row.completedAt) ?? "",
    ...(createdAt != null && { createdAt }),
    durationMs: row.durationMs ?? 0,
    // A stored null means the field was never recorded: the report omits it.
    ...(row.previousScore != null && { previousScore: row.previousScore }),
    ...(row.scoreDelta != null && { scoreDelta: row.scoreDelta }),
    ...(row.readinessScore != null && { readinessScore: row.readinessScore }),
    ...(row.readinessVitals != null && {
      readinessVitals: row.readinessVitals,
    }),
    ...(row.productFields != null && { productFields: row.productFields }),
    ...(row.originEvidence != null && { originEvidence: row.originEvidence }),
    ...(row.conditions != null && { conditions: row.conditions }),
  };

  report.summary = generateScanSummary(report);
  return report;
}
