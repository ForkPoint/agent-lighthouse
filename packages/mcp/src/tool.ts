import {
  SnapshotScanOptionsSchema,
  browserSnapshotsJsonSchema,
  readinessVitalsForDisplay,
  PageTypeSchema,
} from "@forkpoint/agent-lighthouse-core";
import type { NoticeKind, ScanReport } from "@forkpoint/agent-lighthouse-core";
import type { buildReportView } from "@forkpoint/agent-lighthouse-report";
import { noticeKind } from "@forkpoint/agent-lighthouse-report";

/**
 * The tool contract, lifted out of `server.ts`.
 *
 * `server.ts` constructs a `Server`, registers handlers and connects a stdio
 * transport at import time, so none of it could be reached from a test. What a
 * client actually depends on is the tool's declared schema and the shape of the
 * JSON it gets back — both pure, and both pinned here.
 */

/** Reports the installed registry; takes no input and makes no request. */
export const REGISTRY_TOOL = {
  name: "registry_summary",
  description:
    "Report what this Agent Lighthouse version checks: the core version, the number of audits and categories, the audit count per tier (scored, informative, experimental, obsolete), the registry mass, and the same per category. Runs no scan and makes no network request.",
  inputSchema: { type: "object", properties: {} },
} as const;

/**
 * The snapshots input schema as plain JSON Schema. Its inferred type names
 * Zod's internal classes, which a published declaration cannot reference.
 */
const SNAPSHOTS_INPUT_SCHEMA: Record<string, unknown> =
  browserSnapshotsJsonSchema();

export const AUDIT_TOOL = {
  name: "audit_website",
  description:
    "Audit a website or storefront for Agentic Readiness (WebMCP, OpenAPI, JSON-LD, robots.txt, and answer engines). Returns overall score, category breakdown, and actionable fix recommendations.",
  inputSchema: {
    type: "object",
    properties: {
      snapshots: SNAPSHOTS_INPUT_SCHEMA,
      url: {
        type: "string",
        description:
          "The target website or storefront URL to audit (e.g. https://example.com)",
      },
      pageType: {
        type: "string",
        enum: PageTypeSchema.options,
        description:
          "Explicit target page purpose. Use article for editorial pages (blog posts, news, guides) and general for any other page that is not a homepage, category or product. Omit to detect (type-specific findings remain advisory).",
      },
      pages: {
        type: ["array", "null"],
        description:
          "Explicit URL and purpose declarations, read as pages next to the target URL. Target pageType takes precedence for the target URL.",
        items: {
          type: "object",
          properties: {
            url: { type: "string", format: "uri" },
            pageType: { type: "string", enum: PageTypeSchema.options },
          },
          required: ["url", "pageType"],
        },
      },
    },
    required: ["url"],
  },
} as const;

type ReportView = ReturnType<typeof buildReportView>;

export interface AuditSummary {
  browserAssessment?: ScanReport["browserAssessment"];
  url: string;
  /** Null when the scan obtained too little evidence to judge the site. */
  overallScore: number | null;
  /** Null exactly when `overallScore` is. */
  scoreTier: string | null;
  /** Present when the score was suppressed: what the scan is missing. */
  unscoredReason?: string;
  durationSeconds: string;
  pageScope?: ReportView["pageScope"];
  vitals: ReportView["vitals"];
  /** Null means this measurement was unavailable. */
  assessedVitals: ReturnType<typeof readinessVitalsForDisplay>;
  categories: Array<{
    name: string;
    score: number;
    /** False when the category has no score: `score` is then 0 for "no data". */
    assessed: boolean;
    passCount: number;
    warnCount: number;
    failCount: number;
  }>;
  topOpportunities: Array<{
    id: string;
    title: string;
    priority: string | undefined;
    impact: string | undefined;
    fix: string | undefined;
  }>;
  /**
   * Things the site still publishes that their consumer retired or ignores.
   * Never part of the score or the category counts; listed so a model can
   * tell the owner what to remove or replace.
   */
  obsoleteFound: Array<{
    id: string;
    title: string;
    notice: string;
    replacement?: string;
    link: string;
  }>;
  /**
   * Checks that reached a verdict and carry a notice other than obsolete,
   * such as "no AI vendor reads this". Informative checks never reach
   * `topOpportunities`, so this is the only way the qualifier reaches a model.
   */
  notices: Array<{
    id: string;
    title: string;
    kind: NoticeKind;
    notice: string;
    replacement?: string;
    link: string;
  }>;
}

/** How many fixes the tool hands back. A model does not need all 215. */
export const MAX_OPPORTUNITIES = 10;

/**
 * Flatten a scan into the JSON the tool returns.
 *
 * The category list is flattened out of the view's groups because a model has
 * no use for the report's visual grouping, and the duration is pre-formatted so
 * the caller never has to divide by 1000 itself.
 */
export function buildAuditSummary(
  report: ScanReport,
  view: ReportView,
): AuditSummary {
  return {
    ...(view.browserAssessment !== undefined && {
      browserAssessment: view.browserAssessment,
    }),
    url: report.url,
    overallScore: view.overallScore,
    scoreTier: view.scoreTier,
    ...(view.unscoredReason ? { unscoredReason: view.unscoredReason } : {}),
    durationSeconds: (view.durationMs / 1000).toFixed(1),
    ...(view.pageScope ? { pageScope: view.pageScope } : {}),
    vitals: view.vitals,
    assessedVitals: readinessVitalsForDisplay(report),
    categories: view.groups.flatMap((g) =>
      g.categories.map((c) => ({
        name: c.name,
        score: c.score,
        // False when no scored check reached a verdict: the 0 above is then
        // "no data", not a failing grade.
        assessed: c.assessed,
        passCount: c.counts.pass,
        warnCount: c.counts.warn,
        failCount: c.counts.fail,
      })),
    ),
    topOpportunities: report.topFails.slice(0, MAX_OPPORTUNITIES).map((f) => ({
      id: f.id,
      title: f.title,
      priority: f.priority,
      impact: f.impact,
      fix: f.fix,
    })),
    obsoleteFound: view.obsolete.found.map((c) => ({
      id: c.id,
      title: c.title,
      notice: c.deprecated?.notice ?? c.explanation ?? "",
      ...(c.deprecated?.replacement !== undefined && {
        replacement: c.deprecated.replacement,
      }),
      link: c.deprecated?.link ?? c.details?.evidenceUrl ?? "",
    })),
    notices: view.notices.flatMap((c) =>
      c.deprecated
        ? [
            {
              id: c.id,
              title: c.title,
              kind: noticeKind(c.deprecated),
              notice: c.deprecated.notice,
              ...(c.deprecated.replacement !== undefined && {
                replacement: c.deprecated.replacement,
              }),
              link: c.deprecated.link,
            },
          ]
        : [],
    ),
  };
}

/**
 * The URL a `tools/call` request is asking about.
 *
 * `String(undefined)` is the string "undefined", which is truthy — the original
 * emptiness guard could never fire, so a call with no arguments scanned a URL
 * literally named "undefined" and failed deep inside the fetcher instead of at
 * the boundary.
 */
export function targetUrl(args: Record<string, unknown> | undefined): string {
  const raw = args?.["url"];
  if (typeof raw !== "string" || raw.trim() === "") {
    throw new Error("Missing target URL");
  }
  return raw.trim();
}

/** Use the same validator as the SDK and CLI config. */
export function pageOptions(args: Record<string, unknown> | undefined) {
  return SnapshotScanOptionsSchema.parse(args ?? {});
}
