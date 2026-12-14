import type { ScanReport } from "./types";
import { SCORE_TIER_LABELS } from "./constants";
import { isCategoryAssessed } from "./scorer";
import { CheckPriority } from "./types";
import { readinessVitalsForDisplay } from "./readiness-vitals";

/**
 * Generates a pragmatic, rule-based summary for a scan report.
 * Provides immediate business context without LLM latency.
 */
export function generateScanSummary(report: Partial<ScanReport>): string {
  const {
    domain,
    overallScore,
    scoreTier,
    categories = [],
    recommendations = [],
  } = report;

  const tierLabel = scoreTier ? SCORE_TIER_LABELS[scoreTier] : "N/A";
  const criticalCount = recommendations.filter(
    (r) => r.priority === CheckPriority.Critical,
  ).length;
  const highCount = recommendations.filter(
    (r) => r.priority === CheckPriority.High,
  ).length;

  const passCount = categories.reduce((sum, cat) => sum + cat.passCount, 0);
  const totalChecks = categories.reduce(
    (sum, cat) => sum + cat.passCount + cat.warnCount + cat.failCount,
    0,
  );

  // Find strongest and weakest categories
  // An unassessed category's 0 is "no data", not the weakest result.
  const sortedCategories = categories
    .filter(isCategoryAssessed)
    .sort((a, b) => b.score - a.score);
  const strongest =
    sortedCategories.length > 0 ? sortedCategories[0] : undefined;
  const weakest =
    sortedCategories.length > 1
      ? sortedCategories[sortedCategories.length - 1]
      : undefined;

  const v = readinessVitalsForDisplay(report);
  const unscored = overallScore == null;
  const reason =
    report.scanValidity?.unscoredReason ??
    "this scan obtained too little evidence to judge the site.";
  const vital = (score: number | null) =>
    score === null
      ? "not assessed"
      : `${score}%${unscored ? " (sample only)" : ""}`;
  const summary = [
    unscored
      ? `Scan Report for ${domain}: not scored — ${reason}`
      : `Scan Report for ${domain}: Overall Readiness ${overallScore}% (${tierLabel}).`,
    `Readiness Vitals: Commerce ${vital(v.commerce)}, Content ${vital(v.content)}, AI Bot Accessibility ${vital(v.botAccessibility)}, Technical Readiness ${vital(v.technical)}.`,
    `Audit Statistics: ${passCount} of ${totalChecks} checks passed.`,
    `Key Issues: ${criticalCount} critical, ${highCount} high priority findings.`,
    strongest ? `Top Strength: ${strongest.name} (${strongest.score}%).` : null,
    weakest && strongest && weakest.id !== strongest.id
      ? `Primary Improvement Area: ${weakest.name} (${weakest.score}%).`
      : null,
  ]
    .filter(Boolean)
    .join(" ");

  return summary;
}
