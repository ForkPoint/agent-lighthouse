import { isInformative } from "./scorer";
import {
  CheckStatus,
  type CheckResult,
  type ReadinessVitals,
  type ScanReport,
} from "./types";

/**
 * The audit ids each id-driven vital averages, in v2 `category/slug` form.
 *
 * Exported so a test can prove every id still resolves to a registered audit:
 * a rename that misses this list would silently empty a vital.
 */
export const READINESS_VITAL_IDS = {
  /** v1 3.8, 3.14, 3.21, 3.22, 3.23, 3.24 after the v2 rename. */
  commerce: [
    "structured-data/service-schema",
    "agentic-commerce/offer-schema",
    "agentic-commerce/product-identifiers",
    "structured-data/advanced-product-details",
    // 3.23 (product-reviews) folded into 3.13 (review-schema) in Plan 4.
    "structured-data/review-schema",
    "agentic-commerce/product-transaction-certainty",
  ],
  /** The v1 content list, minus sunsets, with merged ids mapped to survivors. */
  content: [
    "machine-discovery/llms-txt-exists",
    "machine-discovery/llms-txt-structure",
    "machine-discovery/llms-txt-link-descriptions",
    "machine-discovery/llms-txt-links-valid",
    "machine-discovery/llms-full-txt",
    "machine-discovery/sitemap-exists",
    "machine-discovery/discovery-index-coverage",
    "machine-discovery/sitemap-absolute-urls",
    "machine-discovery/sitemap-lastmod",
    "answer-readiness/faq-sections",
    "answer-readiness/question-headings",
    "answer-readiness/first-paragraph-answers",
    "answer-readiness/direct-definitions",
    "answer-readiness/comparison-tables",
    // 9.6 (numbered-steps) folded into 6.8 (semantic-lists) in Plan 4.
    "content-extraction/semantic-lists",
    "answer-readiness/specific-numbers",
    "answer-readiness/dates-on-content",
    "answer-readiness/content-without-clickthrough",
    "answer-readiness/meta-description",
    "answer-readiness/brand-name",
    "answer-readiness/trust-signals",
    "answer-readiness/review-signals",
  ],
} as const;

type AssessedReadinessVitals = { [K in keyof ReadinessVitals]: number | null };

/** Average the checks that reached a scored verdict in each dimension. */
export function measureReadinessVitals(
  checks: ReadonlyArray<
    Pick<
      CheckResult,
      "id" | "category" | "score" | "status" | "scoreDisplayMode"
    >
  >,
): AssessedReadinessVitals {
  const assessed = checks.filter(
    (check) =>
      check.status !== CheckStatus.NotApplicable && !isInformative(check),
  );
  const average = (matching: Array<{ score: number }>) =>
    matching.length
      ? Math.round(
          (matching.reduce((sum, check) => sum + check.score, 0) /
            matching.length) *
            100,
        )
      : null;
  const getScore = (ids: readonly string[]) =>
    average(assessed.filter((check) => ids.includes(check.id)));
  const getCategoryScore = (category: string) =>
    average(assessed.filter((check) => check.category === category));
  return {
    commerce: getScore(READINESS_VITAL_IDS.commerce),
    content: getScore(READINESS_VITAL_IDS.content),
    botAccessibility: getCategoryScore("access-crawl-control"),
    technical: getCategoryScore("content-extraction"),
  };
}

/** Readiness dimensions with a null for each dimension without a measurement. */
export function readinessVitalsForDisplay(
  report: Pick<
    Partial<ScanReport>,
    "categories" | "overallScore" | "readinessVitals"
  >,
): AssessedReadinessVitals {
  const measured = measureReadinessVitals(
    (report.categories ?? []).flatMap((category) => category.checks),
  );
  const recorded = (key: keyof ReadinessVitals) => {
    const score = report.readinessVitals?.[key];
    // Older scored summaries can retain a positive measurement without its checks.
    if (
      measured[key] === null &&
      !(report.overallScore != null && score !== undefined && score > 0)
    ) {
      return null;
    }
    return score ?? measured[key];
  };
  return {
    commerce: recorded("commerce"),
    content: recorded("content"),
    botAccessibility: recorded("botAccessibility"),
    technical: recorded("technical"),
  };
}
