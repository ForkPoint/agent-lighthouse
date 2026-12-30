import {
  AuditTier,
  ScoreDisplayMode,
  type ScanConditions,
} from "@forkpoint/agent-lighthouse-core";

/** Explain every unscored check, including reports with older reason sets. */
export function formatUnscoredReasons({
  totalCount,
  reasons,
}: ScanConditions["unscored"]): string {
  const labels = new Map<string, string>([
    [ScoreDisplayMode.Informative, "informative"],
    [AuditTier.Obsolete, "obsolete"],
    ["skipped-no-evidence", "missing evidence"],
    ["skipped-page-type", "outside page scope"],
    ["skipped-scan-budget", "scan budget reached"],
    ["not-applicable", "not applicable"],
  ]);
  const parts: string[] = [];
  let remaining = totalCount;
  for (const [key, label] of labels) {
    const count = reasons?.[key] ?? 0;
    if (!Number.isSafeInteger(count) || count <= 0) continue;
    if (count > remaining) return "";
    parts.push(count + " " + label);
    remaining -= count;
  }
  // A newer core may record only reasons this version cannot name; show
  // those as "other" rather than dropping the breakdown. With no recorded
  // reason at all, the report predates the breakdown and shows none.
  let recorded = 0;
  for (const count of Object.values(reasons ?? {})) {
    if (!Number.isSafeInteger(count) || count < 0) return "";
    recorded += count;
  }
  if (!recorded || recorded > totalCount) return "";
  if (remaining > 0) parts.push(remaining + " other");
  return " (" + parts.join(", ") + ")";
}
