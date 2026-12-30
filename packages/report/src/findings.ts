import {
  AttemptOutcome,
  AuditTier,
  CheckPriority,
  CheckStatus,
  EvidenceGrade,
  TAG_SCAN_ERROR,
  TAG_SKIPPED_NO_EVIDENCE,
  TAG_SKIPPED_PAGE_TYPE,
  TAG_SKIPPED_SCAN_BUDGET,
  WafProvider,
  isInformative,
  type CheckResult,
} from "@forkpoint/agent-lighthouse-core";
import type { ReportView } from "./view-model";

export const priorityOrder: Readonly<Record<CheckPriority, number>> = {
  [CheckPriority.Critical]: 0,
  [CheckPriority.High]: 1,
  [CheckPriority.Medium]: 2,
  [CheckPriority.Low]: 3,
};
const skippedTags = new Set<string>([
  TAG_SCAN_ERROR,
  TAG_SKIPPED_NO_EVIDENCE,
  TAG_SKIPPED_PAGE_TYPE,
  TAG_SKIPPED_SCAN_BUDGET,
]);

function limitedEvidence(check: CheckResult): boolean {
  return Boolean(
    check.coverage?.unreadUrls.length || check.coverage?.unsentUrls?.length,
  );
}

function gradeOrder(check: CheckResult): number {
  if (check.evidenceGrade === EvidenceGrade.A) return 0;
  if (check.evidenceGrade === EvidenceGrade.B) return 1;
  return 2;
}

function coverageOrder(check: CheckResult): number {
  if (!check.coverage) return 1;
  return limitedEvidence(check) ? 2 : 0;
}

/** Rank by audit priority first, then verdict, sample and published evidence. */
export function rankFixes(checks: CheckResult[]): CheckResult[] {
  return checks
    .filter(
      (check) =>
        (check.status === CheckStatus.Fail ||
          check.status === CheckStatus.Warn) &&
        !isInformative(check) &&
        (check.tier === undefined || check.tier === AuditTier.Scored),
    )
    .sort(
      (a, b) =>
        priorityOrder[a.priority] - priorityOrder[b.priority] ||
        Number(a.status === CheckStatus.Warn) -
          Number(b.status === CheckStatus.Warn) ||
        coverageOrder(a) - coverageOrder(b) ||
        gradeOrder(a) - gradeOrder(b) ||
        (b.weight ?? 0) * (1 - b.score) - (a.weight ?? 0) * (1 - a.score),
    );
}

const FIX_ORDER_NOTE =
  "Ordered by audit priority. Ties favor failed checks, complete recorded coverage and stronger published evidence. Findings apply to the observed sample.";

function prioritizedActions(view: ReportView) {
  return view.topFixes
    .filter((check) => check.fix.trim())
    .slice(0, 5)
    .map((check) => ({
      id: check.id,
      title: check.title,
      basis: [
        `${check.priority} priority`,
        check.status === CheckStatus.Fail
          ? "failed check"
          : "warning to review",
        ...(check.evidenceGrade
          ? [`published evidence grade ${check.evidenceGrade}`]
          : []),
        ...(limitedEvidence(check) ? ["partial evidence"] : []),
        ...(!check.coverage ? ["sample coverage not recorded"] : []),
      ].join(" · "),
      impact: check.impact.trim(),
      guidance: check.fix,
    }));
}

/** Describe access observed by this scan without extrapolating to other clients. */
function describeScanAccess(waf: ReportView["wafProtection"]) {
  if (!waf?.isBlocked) return undefined;
  if (
    waf.isRateLimit ||
    waf.provider === WafProvider.RateLimited ||
    waf.statusCode === 429
  )
    return {
      title: "Scan rate limited",
      reason: waf.reason,
      next: "Try again later. This response can be temporary.",
    };
  if (waf.provider === WafProvider.ConnectionDrop || waf.statusCode === 0)
    return {
      title: "Homepage response unavailable",
      reason: waf.reason,
      next: "Verify that the site is reachable and try again. A missing response does not establish a crawler policy.",
    };
  return {
    title: "Scan access refused",
    reason: `${waf.name} · ${waf.reason}`,
    next: "Ask the site owner to verify the access rules for this scanner.",
  };
}

function sampleCoverageLines(view: ReportView): string[] {
  const attempts = view.pageScope?.attempts;
  const unread = attempts?.filter((a) => a.outcome === AttemptOutcome.Unread);
  if (attempts && attempts.length === 0)
    return ["No page attempts were recorded."];
  if (!unread?.length) return [];
  const responses = new Map<number, number>();
  for (const { status } of unread)
    responses.set(status, (responses.get(status) ?? 0) + 1);
  const breakdown = [...responses]
    .sort(([a], [b]) => a - b)
    .map(
      ([status, count]) =>
        `${count} ${status > 0 ? `HTTP ${status}` : "without a recorded HTTP response"}`,
    );
  return [
    `${unread.length} sampled ${unread.length === 1 ? "page was" : "pages were"} unavailable for page analysis (${breakdown.join(", ")}).`,
    "Compare scores using the same engine version and page sample.",
  ];
}

function evidenceLimitLines(view: ReportView): string[] {
  const { skippedNoEvidence, noEvidenceReasons, errored } = view.coverage;
  const examples = view.categories
    .flatMap((category) => category.notApplicable)
    .filter(
      (check) =>
        !isInformative(check) &&
        (check.priority === CheckPriority.Critical ||
          check.priority === CheckPriority.High) &&
        !check.tags?.some((tag) => skippedTags.has(tag)),
    )
    .sort((a, b) => priorityOrder[a.priority] - priorityOrder[b.priority])
    .flatMap((check) => {
      const reason = check.explanation || check.displayValue;
      return reason ? [`${check.title} · ${reason}`] : [];
    })
    .slice(0, 3);
  return [
    ...(skippedNoEvidence > 0
      ? [
          `${skippedNoEvidence} ${skippedNoEvidence === 1 ? "audit was" : "audits were"} not assessed because the scan lacked evidence.${
            noEvidenceReasons.length
              ? ` ${[...new Set(noEvidenceReasons)].join(" ")}`
              : ""
          }`,
        ]
      : []),
    ...(errored > 0
      ? [
          `${errored} ${errored === 1 ? "audit was" : "audits were"} not assessed because of scanner errors.`,
        ]
      : []),
    ...examples,
  ];
}

/** All renderers use the same evidence, action order and coverage math.
 * Output escaping and layout belong to each renderer. */
export function buildFindingSummary(view: ReportView) {
  const coverage = view.conditions?.coverage;
  return {
    access: describeScanAccess(view.wafProtection),
    sampleLimits: sampleCoverageLines(view),
    evidenceLimits: evidenceLimitLines(view),
    actions: prioritizedActions(view),
    orderNote: FIX_ORDER_NOTE,
    coveragePercent:
      coverage && coverage.registryMass > 0
        ? Math.round((coverage.assessedMass / coverage.registryMass) * 100)
        : 0,
  };
}
