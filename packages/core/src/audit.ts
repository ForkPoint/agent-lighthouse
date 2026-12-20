import type { AuditMeta, AuditResult, CheckResult } from "./types";
import { AuditResultSchema } from "./schemas";
import type { CheckContext } from "./check-context";
import {
  AuditTier,
  CheckPriority,
  CheckStatus,
  ScoreDisplayMode,
} from "./types";

/**
 * Where an audit's evidence dossier is published. A pure function of the id.
 *
 * Every audit id is `<category>/<slug>`, and the documentation site publishes
 * one page per dossier at that path with a trailing slash (`trailingSlash:
 * 'always'`), so no per-audit field is needed to reach the evidence.
 */
export function evidenceUrl(id: string): string {
  return `https://forkpoint.github.io/agent-lighthouse/audits/${id}/`;
}

/**
 * Base class for all audits. Follows the Lighthouse pattern:
 * each audit is a class with a static `meta` descriptor and
 * an `audit()` method that receives the scan context.
 */
export abstract class Audit {
  static meta: AuditMeta;
  private static readonly PRIORITY_MAP: Record<string, CheckPriority> = {
    critical: CheckPriority.Critical,
    high: CheckPriority.High,
    medium: CheckPriority.Medium,
    low: CheckPriority.Low,
  };

  /**
   * Split the fourth argument of `fail`/`warn` into a priority and a fix.
   *
   * The argument started as a priority token and grew a second use: audits
   * pass a sentence describing the fix for what this scan found. A sentence is
   * not a `CheckPriority`, and putting it there made `toCheckResult` throw on
   * the schema — so a sentence is read as the remediation and the priority
   * falls back to the audit's default.
   */
  private static splitRecommendation(
    value?: { priority: CheckPriority; [key: string]: unknown } | string,
  ): {
    priority?: CheckPriority | undefined;
    remediation?: string | undefined;
    code?: string | undefined;
    displayValue?: string | undefined;
  } {
    if (value === undefined)
      return { priority: undefined, remediation: undefined };
    if (typeof value === "string") {
      const known = Object.hasOwn(Audit.PRIORITY_MAP, value)
        ? Audit.PRIORITY_MAP[value]
        : undefined;
      return known
        ? { priority: known, remediation: undefined }
        : { priority: undefined, remediation: value };
    }
    return {
      priority: Object.hasOwn(Audit.PRIORITY_MAP, value.priority)
        ? Audit.PRIORITY_MAP[value.priority]
        : value.priority,
      remediation:
        typeof value["description"] === "string"
          ? value["description"]
          : undefined,
      code: typeof value["code"] === "string" ? value["code"] : undefined,
      displayValue:
        typeof value["displayValue"] === "string"
          ? value["displayValue"]
          : undefined,
    };
  }

  /** Validate an audit result against the schema. */
  protected validate(result: AuditResult): AuditResult {
    // Text fields often quote what the scanned site published, which can be
    // any length. Cut them to the schema's caps here, the one place every
    // result passes through, so a long remote value shortens the prose
    // instead of turning the whole result into an audit error.
    for (const [field, max] of TEXT_CAPS) {
      const value = result[field];
      if (value !== undefined && value.length > max)
        result[field] = value.slice(0, max - TRUNCATED.length) + TRUNCATED;
    }
    const details = result.details;
    if (details) {
      for (const field of ["expected", "found", "code"] as const) {
        const value = details[field];
        if (value !== undefined && value.length > DETAIL_TEXT_CAP)
          details[field] =
            value.slice(0, DETAIL_TEXT_CAP - TRUNCATED.length) + TRUNCATED;
      }
    }
    // Zod types every optional key as `T | undefined`. Parsing never adds an
    // absent key, and `result` is already an `AuditResult`, so the parsed value
    // carries no explicit undefined that the interface would reject.
    return AuditResultSchema.parse(result) as AuditResult;
  }

  /** Run the audit and return a result. */
  abstract audit(ctx: CheckContext): AuditResult | Promise<AuditResult>;

  /** Create a passing result. */
  protected pass(
    message: string,
    expected: string,
    found: string,
    pageUrl?: string,
  ): AuditResult {
    return {
      status: CheckStatus.Pass,
      score: 1.0,
      message,
      expected,
      found,
      ...(pageUrl !== undefined && { pageUrl }),
    };
  }

  /**
   * Create a not-applicable result. Use when the audit's precondition is
   * absent (e.g. a quality check on a feature the site doesn't implement at
   * all). Excluded from score aggregation so it neither inflates nor deflates
   * the category score — unlike a vacuous `pass()`, which rewards absence.
   */
  protected notApplicable(
    message: string,
    expected: string,
    found: string,
    pageUrl?: string,
  ): AuditResult {
    return {
      status: CheckStatus.NotApplicable,
      score: 0,
      message,
      expected,
      found,
      ...(pageUrl !== undefined && { pageUrl }),
    };
  }

  /** Create a warning result. */
  protected warn(
    message: string,
    expected: string,
    found: string,
    recommendationOrPriority?:
      { priority: CheckPriority; [key: string]: unknown } | string,
    pageUrl?: string,
  ): AuditResult {
    const { priority, remediation, code, displayValue } =
      Audit.splitRecommendation(recommendationOrPriority);

    return {
      status: CheckStatus.Warn,
      score: 0.5,
      message,
      expected,
      found,
      ...(displayValue ? { displayValue } : {}),
      ...(code ? { details: { code } } : {}),
      ...(remediation ? { remediation } : {}),
      ...(priority !== undefined && { priority }),
      ...(pageUrl !== undefined && { pageUrl }),
    };
  }

  /** Create a failing result. */
  protected fail(
    message: string,
    expected: string,
    found: string,
    recommendationOrPriority?:
      { priority: CheckPriority; [key: string]: unknown } | string,
    pageUrl?: string,
  ): AuditResult {
    const { priority, remediation, code, displayValue } =
      Audit.splitRecommendation(recommendationOrPriority);

    return {
      status: CheckStatus.Fail,
      score: 0.0,
      message,
      expected,
      found,
      ...(displayValue ? { displayValue } : {}),
      ...(code ? { details: { code } } : {}),
      ...(remediation ? { remediation } : {}),
      ...(priority !== undefined && { priority }),
      ...(pageUrl !== undefined && { pageUrl }),
    };
  }

  /** Merge static meta with the runtime result to produce a CheckResult. */
  toCheckResult(
    rawResult: AuditResult,
    overrideDisplayMode?: import("./types").ScoreDisplayMode,
  ): CheckResult {
    const validated = this.validate(rawResult);
    const meta = (this.constructor as typeof Audit).meta;
    // An obsolete audit tells an owner that something is dead; it never
    // reports a failure. This is the one place every result passes through,
    // so the rule holds even for an audit that returns `fail` by mistake:
    // the verdict is lowered to `warn` rather than dropped as an audit error,
    // because the notice is still worth showing.
    const result =
      meta.tier === AuditTier.Obsolete && validated.status === CheckStatus.Fail
        ? { ...validated, status: CheckStatus.Warn }
        : validated;
    const scoreDisplayMode = overrideDisplayMode ?? meta.scoreDisplayMode;
    const isInformative = scoreDisplayMode === ScoreDisplayMode.Informative;

    // Backward compatibility mapping
    const rawDisplay = result.displayValue ?? result.found ?? result.message;
    const displayValue =
      rawDisplay && rawDisplay.length > 1000
        ? rawDisplay.slice(0, 997) + "..."
        : rawDisplay;
    const rawExplanation = result.explanation ?? result.message;
    const explanation =
      rawExplanation && rawExplanation.length > 5000
        ? rawExplanation.slice(0, 4997) + "..."
        : rawExplanation;
    const expected = result.details?.expected ?? result.expected;
    const found = result.details?.found ?? result.found;
    const code = result.details?.code ?? meta.guidance?.code;
    // `docsUrl` and `effort` always come from meta, even when meta has none:
    // an audit's own details never supply them.
    const {
      docsUrl: _docsUrl,
      effort: _effort,
      ...resultDetails
    } = result.details ?? {};

    return {
      id: meta.id,
      category: meta.category,
      // `failureTitle` names what went wrong, so only a result that went wrong
      // may carry it. A not-applicable check did not fail: the audit's
      // precondition was absent, and printing "… blocked by robots.txt" over a
      // site that serves no robots.txt states something untrue.
      title:
        result.status === CheckStatus.Pass ||
        result.status === CheckStatus.NotApplicable
          ? meta.title
          : meta.failureTitle,
      description: meta.description,
      status: result.status,
      // The measured score stays, whatever the display mode: an informative
      // check reports a number without moving the site's score, and `weight`
      // below is what keeps it out of every sum.
      score: result.score,
      // Single source of truth for a check's evidence weight: stamped here, at
      // the one place a CheckResult is built from its meta.
      weight: isInformative ? 0 : meta.weight,
      scoreDisplayMode,
      ...(displayValue !== undefined && { displayValue }),
      ...(explanation !== undefined && { explanation }),
      ...(result.pageUrl !== undefined && { pageUrl: result.pageUrl }),

      // UCP guidance extensions
      priority: result.priority ?? meta.defaultPriority,
      impact: meta.guidance?.impact ?? meta.description,
      fix:
        result.remediation ??
        meta.guidance?.fix ??
        "No fix instructions available.",

      // Structured details
      details: {
        ...resultDetails,
        ...(expected !== undefined && { expected }),
        ...(found !== undefined && { found }),
        ...(code !== undefined && { code }),
        ...(meta.guidance?.docsUrl !== undefined && {
          docsUrl: meta.guidance.docsUrl,
        }),
        // The dossier behind this check, so a report reader can reach the
        // evidence without the audit declaring a second URL.
        evidenceUrl: evidenceUrl(meta.id),
        ...(meta.guidance?.effort !== undefined && {
          effort: meta.guidance.effort,
        }),
      },
      ...(meta.guidance?.tags !== undefined && { tags: meta.guidance.tags }),
      ...(meta.deprecated !== undefined && { deprecated: meta.deprecated }),

      // v2 taxonomy provenance, carried alongside the weight it justifies.
      ...(meta.evidenceGrade !== undefined && {
        evidenceGrade: meta.evidenceGrade,
      }),
      ...(meta.tier !== undefined && { tier: meta.tier }),
    };
  }
}

const TRUNCATED = "... (truncated)";

/** The schema's cap on the `details` text fields. */
const DETAIL_TEXT_CAP = 10000;

/** Each free-text result field and the length `AuditResultSchema` allows. */
const TEXT_CAPS = [
  ["found", 5000],
  ["expected", 5000],
  ["message", 5000],
  ["explanation", 5000],
  ["remediation", 5000],
  ["displayValue", 1000],
] as const satisfies ReadonlyArray<readonly [keyof AuditResult, number]>;
