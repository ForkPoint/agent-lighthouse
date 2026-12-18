import {
  AttemptOutcome,
  AuditTier,
  CheckStatus,
  ScoreDisplayMode,
  type ScanReport,
  getScoreTier,
  PORTABLE_REPORT_MAX_COMPRESSED_BYTES,
  PORTABLE_REPORT_MAX_REPORT_BYTES,
  ScoreTier,
} from "@forkpoint/agent-lighthouse-core/contracts";
import { clampScore } from "./badge-generator";

/**
 * The report inspector's client half.
 *
 * It renders a scan report the visitor supplies from their own disk. That makes
 * every value in it untrusted input, so this module has two rules it does not
 * bend:
 *
 * 1. Nothing from the file is ever parsed as markup. Rows are built with
 *    `createElement` and filled with `textContent`, the way the sources table
 *    builds its rows. There is no `innerHTML` here, and therefore no hand-rolled
 *    escaping to forget on one branch.
 * 2. Nothing from the file is trusted to exist or to have a type. `summarize`
 *    reads a `unknown`, coerces what it recognises and drops what it does not,
 *    and a file that is not a report ends as a sentence the reader can act on
 *    rather than as a stack trace in a console they never open.
 *
 * The file never leaves the browser. The inspector reads, validates and
 * decompresses report contents locally.
 */

/** One category row of the summary. */
export interface CategorySummary {
  name: string;
  /** 0–100. */
  score: number;
  /** How many checks the category carried. */
  checks: number;
  /** Omit the breakdown for older files without a status on every check. */
  verdicts?: number;
  /**
   * True when the report carries a score and the category was assessed.
   */
  assessed: boolean;
}

/** What the viewer renders — the report reduced to the facts it shows. */
export interface ReportSummary {
  /** The scanned site, as the report names it. */
  url: string;
  /** 0–100, or null when the scan obtained too little evidence to judge. */
  score: number | null;
  unscoredReason?: string;
  /** The report's own tier label, or `''` when it carries none. */
  tier: string;
  /** How many pages the scan covered. */
  pages: number;
  pageSampleLabel?: string;
  durationMs: number;
  categories: CategorySummary[];
  /** Recorded v7 scope only; omitted for older reports. */
  pageScopeText?: string;
}

/** Thrown when a file parses but is not an Agent Lighthouse report. */
export class ReportShapeError extends Error {
  override name = "ReportShapeError";
}

/**
 * The longest a value from the file is allowed to be once rendered.
 *
 * A report is written by this tool and its URLs are short. A megabyte-long
 * "url" is either a corrupt file or an attempt to hang the page laying out one
 * text node; either way the reader is better served by the first 300 characters.
 */
const MAX_TEXT = 300;

/** How many category rows are built. Beyond this the page says so instead. */
export const MAX_CATEGORIES = 100;

/**
 * Cap file reads before any JSON parsing or decompression.
 */
export const MAX_REPORT_BYTES = PORTABLE_REPORT_MAX_COMPRESSED_BYTES;

/** A plain object, or nothing. Arrays are not records here. */
function asRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

/** Old and partial reports may lack a complete set of attempt outcomes. */
function pageSampleLabel(value: unknown): string | undefined {
  if (!Array.isArray(value) || !value.length) return undefined;
  let read = 0;
  for (const attempt of value) {
    const outcome = asRecord(attempt)?.["outcome"];
    if (outcome === AttemptOutcome.Read) read++;
    else if (outcome !== AttemptOutcome.Unread) return undefined;
  }
  return `${read} of ${value.length} sampled ${value.length === 1 ? "page" : "pages"} read`;
}

/** Check current report field names without trusting the uploaded values. */
function reportField(
  record: Record<string, unknown>,
  key: keyof ScanReport,
): unknown {
  return record[key];
}

/** A finite number, or nothing — `NaN` and `Infinity` are not scores. */
function asNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value)
    ? value
    : undefined;
}

/** Older reports may carry check verdicts without assessed mass. */
function hasCategoryVerdict(checks: unknown): boolean {
  return (
    Array.isArray(checks) &&
    checks.some((entry) => {
      const check = asRecord(entry);
      const status = check?.["status"];
      const tier = check?.["tier"];
      return (
        (status === CheckStatus.Pass ||
          status === CheckStatus.Warn ||
          status === CheckStatus.Fail) &&
        check?.["scoreDisplayMode"] !== ScoreDisplayMode.Informative &&
        tier !== AuditTier.Informative &&
        tier !== AuditTier.Experimental &&
        tier !== AuditTier.Obsolete
      );
    })
  );
}

/** A non-empty string, cut to a length the page can lay out. */
function asText(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (trimmed === "") return undefined;
  return trimmed.length > MAX_TEXT ? `${trimmed.slice(0, MAX_TEXT)}…` : trimmed;
}

/** A score reduced to the integer 0–100 the page renders. */
function asScore(value: unknown): number {
  const number = asNumber(value) ?? 0;
  return Math.min(100, Math.max(0, Math.round(number)));
}

/** How many entries an array field holds, counting a non-array as none. */
function count(value: unknown): number {
  return Array.isArray(value) ? value.length : 0;
}

/** Read optional scope data without trusting uploaded field types or making verdicts. */
function pageScopeText(record: Record<string, unknown>): string | undefined {
  const lines: string[] = [];
  const list = (value: unknown, max = 300): unknown[] =>
    Array.isArray(value) ? value.slice(0, max) : [];
  const text = (value: unknown) => asText(value) ?? "not recorded";
  for (const raw of list(reportField(record, "pagesScanned"))) {
    const page = asRecord(raw);
    const c = asRecord(page?.["classification"]);
    if (page && c)
      lines.push(
        `${text(page["url"])}: ${text(c["type"])} (${text(c["source"])}, ${text(c["confidence"])})`,
        `Signals: ${list(c["signals"], 20).map(text).join("; ")}`,
      );
  }
  for (const raw of list(reportField(record, "pageAttempts"))) {
    const a = asRecord(raw);
    if (a)
      lines.push(
        `Fetch: ${text(a["url"])}${asText(a["finalUrl"]) ? ` (redirected to ${text(a["finalUrl"])})` : ""} — ${text(a["outcome"])}, HTTP ${asNumber(a["status"]) ?? "not recorded"}; ${text(a["pageType"])} (${text(a["source"])})`,
      );
  }
  let auditCount = 0;
  for (const category of list(
    reportField(record, "categories"),
    MAX_CATEGORIES,
  )) {
    for (const raw of list(asRecord(category)?.["checks"])) {
      if (++auditCount > 300) break;
      const check = asRecord(raw);
      if (!check) continue;
      const assessments = [check, ...list(check["advisoryResults"], 10)];
      for (const [index, rawAssessment] of assessments.entries()) {
        const a = asRecord(rawAssessment);
        if (!a) continue;
        const coverage = asRecord(a["coverage"]);
        if (!coverage && index === 0) continue;
        const obsolete = a["tier"] === AuditTier.Obsolete;
        const advisory =
          index > 0 ||
          a["scoreDisplayMode"] === ScoreDisplayMode.Informative ||
          a["tier"] === AuditTier.Informative ||
          a["tier"] === AuditTier.Experimental ||
          obsolete;
        lines.push(
          `\n[${text(check["id"])}] ${text(a["status"])} — ${obsolete ? "Obsolete — not scored" : advisory ? "Advisory — not scored" : a["status"] === CheckStatus.NotApplicable ? "Not assessed" : "Primary result"}`,
        );
        if (a["explanation"]) lines.push(text(a["explanation"]));
        if (a["displayValue"]) lines.push(text(a["displayValue"]));
        if (coverage) {
          lines.push(`Scope: ${text(coverage["provenance"])}`);
          for (const [key, label] of [
            ["selectedUrls", "Selected URLs"],
            ["inputUrls", "Input URLs"],
            ["unreadUrls", "Unread URLs"],
          ]) {
            const urls = coverage[key];
            lines.push(
              `${label}: ${Array.isArray(urls) ? (urls.length ? list(urls, 100).map(text).join(", ") : "none") : "not recorded"}`,
            );
          }
        } else lines.push("Coverage not recorded.");
      }
    }
  }
  if (!lines.length) return undefined;
  return [
    "Page scope",
    "Detected page types are uncertain. Type-specific findings on detected pages are advisory.",
    "Input URLs identify pages supplied to an audit. Origin evidence may also support it. Each audit counts toward the score at most once.",
    "This preview shows up to 300 audits and pages, 100 URLs per set, and 300 characters per text field. The JSON retains the full record.",
    ...lines,
  ].join("\n");
}

/**
 * Reduce a parsed report to what the viewer shows.
 *
 * The field names are `ScanReport`'s, read from the core `contracts` entry:
 * `url`, `domain`, `overallScore`, `scoreTier`, `categories[].name`,
 * `categories[].checks`, `pagesScanned`, `durationMs`. `targetUrl` and `pages`
 * are accepted too — the page this one replaces guessed those names, and a
 * report saved by a reader from that era should still open.
 *
 * `overallScore` is the one field required — but an explicit `null` is a
 * value, not an absence: it is what a scan writes when it saw too little to
 * judge the site. A document *missing* the field is still not a scan report,
 * and pretending it scored 0 would be a lie dressed as a result.
 */
export function summarize(report: unknown): ReportSummary {
  const record = asRecord(report);
  if (!record) {
    throw new ReportShapeError(
      "That file is not a JSON object, so it cannot be a scan report.",
    );
  }

  const unscored = reportField(record, "overallScore") === null;
  const score = asNumber(reportField(record, "overallScore"));
  if (score === undefined && !unscored) {
    throw new ReportShapeError(
      "That JSON file has no numeric overallScore, so it is not an Agent Lighthouse report.",
    );
  }

  const categoryField = reportField(record, "categories");
  const unscoredReason = unscored
    ? asText(asRecord(reportField(record, "scanValidity"))?.["unscoredReason"])
    : undefined;
  const rawCategories = Array.isArray(categoryField) ? categoryField : [];
  const categories: CategorySummary[] = [];
  for (const entry of rawCategories) {
    const category = asRecord(entry);
    // A category that is not an object says nothing; skipping it keeps the
    // other seven readable rather than failing the whole file over one.
    if (!category) continue;
    const categoryScore = asNumber(category["score"]);
    const assessedMass = asNumber(category["assessedMass"]);
    const checks = category["checks"];
    let verdicts: number | undefined;
    if (Array.isArray(checks) && checks.length) {
      verdicts = 0;
      for (const check of checks) {
        const status = asRecord(check)?.["status"];
        if (status === CheckStatus.NotApplicable) continue;
        if (
          status !== CheckStatus.Pass &&
          status !== CheckStatus.Warn &&
          status !== CheckStatus.Fail
        ) {
          verdicts = undefined;
          break;
        }
        verdicts++;
      }
    }
    categories.push({
      name:
        asText(category["name"]) ??
        asText(category["title"]) ??
        asText(category["id"]) ??
        "Unnamed category",
      score: asScore(categoryScore),
      checks: count(checks),
      ...(verdicts !== undefined && { verdicts }),
      assessed:
        categoryScore !== undefined &&
        (assessedMass === undefined
          ? !unscored || categoryScore > 0 || hasCategoryVerdict(checks)
          : assessedMass > 0),
    });
  }

  // Legacy aliases stay outside the current ScanReport key contract.
  const pages =
    count(reportField(record, "pagesScanned")) ||
    count(reportField(record, "pagesData")) ||
    count(record["pages"]);
  const duration = asNumber(reportField(record, "durationMs")) ?? 0;

  const scope = pageScopeText(record);
  const sampleLabel = pageSampleLabel(reportField(record, "pageAttempts"));
  return {
    ...(scope ? { pageScopeText: scope } : {}),
    ...(sampleLabel ? { pageSampleLabel: sampleLabel } : {}),
    ...(unscoredReason ? { unscoredReason } : {}),
    url:
      asText(reportField(record, "url")) ??
      asText(record["targetUrl"]) ??
      asText(reportField(record, "domain")) ??
      "Unnamed target",
    score: unscored || score === undefined ? null : asScore(score),
    tier: unscored ? "" : (asText(reportField(record, "scoreTier")) ?? ""),
    pages,
    durationMs: Math.max(0, Math.round(duration)),
    categories,
  };
}

/** One viewer colour per published score tier. */
const TONE: Record<ScoreTier, string> = {
  [ScoreTier.AgentReady]: "text-emerald-400",
  [ScoreTier.PartiallyReady]: "text-accent",
  [ScoreTier.NeedsWork]: "text-amber-300",
  [ScoreTier.NotReady]: "text-red-400",
};

/** The Tailwind text colour for a score, following the published bands. */
export function scoreClass(score: number): string {
  return TONE[getScoreTier(clampScore(score))];
}

/** Seconds, to one decimal, from a duration in milliseconds. */
export function formatDuration(ms: number): string {
  return `${(ms / 1000).toFixed(1)}s`;
}

/** The line under the target: how much was scanned, and how long it took. */
export function scanLine(summary: ReportSummary): string {
  const pages =
    summary.pageSampleLabel ??
    (summary.pages === 1 ? "1 page scanned" : `${summary.pages} pages scanned`);
  return summary.durationMs > 0
    ? `${pages} in ${formatDuration(summary.durationMs)}`
    : pages;
}

/** A `<div>` with a class and text, the shape most of this panel is made of. */
function div(className: string, text?: string): HTMLDivElement {
  const element = document.createElement("div");
  element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

/** One category card. Built from nodes, never from an HTML string. */
function categoryCard(
  category: CategorySummary,
  sampleOnly: boolean,
): HTMLElement {
  const card = div(
    "flex items-center justify-between gap-4 rounded-xl border border-border-subtle bg-surface p-4",
  );

  const label = document.createElement("div");
  const name = document.createElement("h4");
  name.className = "text-sm font-semibold text-ink";
  name.textContent = category.name;
  const checks = div(
    "mt-0.5 text-xs text-muted",
    // A category without assessed mass shows "Not assessed"; a verdict count
    // beside it would read as a contradiction.
    category.verdicts === undefined || !category.assessed
      ? `${category.checks} ${category.checks === 1 ? "check" : "checks"} in report`
      : `${category.verdicts} of ${category.checks} with a verdict`,
  );
  label.append(name, checks);

  const score = document.createElement("span");
  if (category.assessed) {
    score.className = `shrink-0 text-sm font-bold ${scoreClass(category.score)}`;
    score.textContent = `${category.score}/100${sampleOnly ? " · Sample only" : ""}`;
  } else {
    score.className = "shrink-0 text-sm font-semibold text-muted";
    score.textContent = "Not assessed";
  }

  card.append(label, score);
  return card;
}

/** The header block: the target, what was scanned, and the overall score. */
function header(summary: ReportSummary): HTMLElement {
  const wrap = div(
    "flex flex-col items-start justify-between gap-6 border-b border-border-subtle pb-6 sm:flex-row sm:items-center",
  );

  const left = document.createElement("div");
  const eyebrow = div(
    "text-xs font-bold uppercase tracking-wider text-muted",
    "Website scanned",
  );
  const target = document.createElement("h3");
  // `break-all`: the target is arbitrary text from the file and may have no
  // spaces to wrap at.
  target.className = "mt-1 break-all text-xl font-extrabold text-ink";
  target.textContent = summary.url;
  left.append(
    eyebrow,
    target,
    div("mt-1 text-xs text-muted", scanLine(summary)),
  );

  const right = div("text-left sm:text-right");
  // A scan that saw too little carries no number. Showing 0 here would read as
  // a verdict about the site rather than about the scan.
  const score =
    summary.score === null
      ? div("text-2xl font-black text-amber-300", "Not scored")
      : div(
          `text-4xl font-black ${scoreClass(summary.score)}`,
          `${summary.score}/100`,
        );
  right.append(score);
  if (summary.score === null) {
    right.append(
      div(
        "mt-1 max-w-xs wrap-anywhere text-xs text-muted",
        summary.unscoredReason ??
          "This scan obtained too little evidence to judge the site.",
      ),
    );
  }
  if (summary.tier) {
    right.append(
      div(
        "mt-1 text-xs font-semibold uppercase tracking-wider text-muted",
        summary.tier,
      ),
    );
  }

  wrap.append(left, right);
  return wrap;
}

/** The rendered summary, as one detached node the caller drops into the page. */
export function renderSummary(summary: ReportSummary): DocumentFragment {
  const fragment = document.createDocumentFragment();
  fragment.append(header(summary));
  if (summary.pageScopeText) {
    const details = document.createElement("details");
    details.className = "rounded-xl border border-border-subtle bg-surface p-4";
    const label = document.createElement("summary");
    label.className = "cursor-pointer font-semibold text-ink";
    label.textContent = "Page scope and coverage";
    const content = document.createElement("pre");
    content.className =
      "mt-3 whitespace-pre-wrap break-words text-xs text-body";
    content.textContent = summary.pageScopeText;
    details.append(label, content);
    fragment.append(details);
  }

  if (summary.categories.length === 0) {
    fragment.append(
      div(
        "text-sm text-muted",
        "The report carries no category scores, so there is nothing to break down.",
      ),
    );
    return fragment;
  }

  const grid = div("grid grid-cols-1 gap-4 sm:grid-cols-2");
  const shown = summary.categories.slice(0, MAX_CATEGORIES);
  for (const category of shown)
    grid.append(categoryCard(category, summary.score === null));
  fragment.append(grid);

  const hidden = summary.categories.length - shown.length;
  if (hidden > 0) {
    fragment.append(
      div(
        "text-xs text-muted",
        `…and ${hidden} more categories this view does not render.`,
      ),
    );
  }
  return fragment;
}

async function readPortableReport(file: File): Promise<ReportSummary> {
  if (typeof DecompressionStream !== "function")
    throw new ReportShapeError(
      "This browser cannot open gzip reports. Decompress the .json.gz file and choose the resulting .json file.",
    );
  let offset = 0;
  const stream = new ReadableStream<Uint8Array<ArrayBuffer>>({
    async pull(controller) {
      // Feed bounded pieces so cancellation can stop further input reads.
      if (offset >= file.size) {
        controller.close();
        return;
      }
      const end = Math.min(offset + 4096, file.size);
      const data = await file.slice(offset, end).arrayBuffer();
      controller.enqueue(new Uint8Array(data));
      offset = end;
    },
  });
  let report: unknown;
  try {
    const reader = stream
      .pipeThrough(new DecompressionStream("gzip"))
      .getReader();
    const decoder = new TextDecoder("utf-8", { fatal: true });
    const chunks: string[] = [];
    let size = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > PORTABLE_REPORT_MAX_REPORT_BYTES) {
          throw new ReportShapeError(
            "The decompressed report exceeds the 32 MiB limit.",
          );
        }
        chunks.push(decoder.decode(value, { stream: true }));
      }
      chunks.push(decoder.decode());
    } finally {
      await reader.cancel().catch(() => undefined);
      reader.releaseLock();
    }
    report = JSON.parse(chunks.join(""));
  } catch (error) {
    if (error instanceof ReportShapeError) throw error;
    throw new ReportShapeError(
      "The report could not be opened as gzip-compressed JSON (.json.gz).",
    );
  }
  // The schemas entry has no Node dependencies.
  const { ScanReportSchema } =
    await import("@forkpoint/agent-lighthouse-core/schemas");
  const checked = ScanReportSchema.safeParse(report);
  if (!checked.success)
    throw new ReportShapeError(
      "The portable file contains an invalid scan report.",
    );
  return summarize(checked.data);
}

/** Read one chosen file into a summary, or throw a sentence explaining why not. */
export async function readReport(file: File): Promise<ReportSummary> {
  if (file.size > MAX_REPORT_BYTES) {
    const mb = (file.size / 1_000_000).toFixed(1);
    throw new ReportShapeError(
      `That file is ${mb} MB and exceeds the viewer limit. Use the CLI HTML report or open the file with the SDK.`,
    );
  }
  if (
    file.name.toLowerCase().endsWith(".gz") ||
    file.type === "application/gzip" ||
    file.type === "application/x-gzip"
  ) {
    return readPortableReport(file);
  }

  let parsed: unknown;
  try {
    // `File.text()` reads from the visitor's own disk. Nothing is uploaded, and
    // `JSON.parse` executes none of what it reads.
    parsed = JSON.parse(await file.text());
  } catch {
    throw new ReportShapeError(
      "That file is not valid JSON. Open the report your scan wrote, not the HTML version.",
    );
  }
  return summarize(parsed);
}

/**
 * Bind the inspector to the page. The only DOM-touching export beyond the
 * builders above, and the only one that reads a file.
 */
export function mountReportViewer(): void {
  const input = document.querySelector<HTMLInputElement>("#report-file");
  const zone = document.querySelector<HTMLElement>("#report-dropzone");
  const status = document.querySelector<HTMLElement>("#report-status");
  const output = document.querySelector<HTMLElement>("#report-output");
  if (!input || !zone || !status || !output) return;

  // Only the text changes. The region is in the document, visible and empty from
  // first paint, so every message it is given is an actual content change to a
  // region assistive tech is already watching.
  const say = (message: string): void => {
    status.textContent = message;
  };

  let request = 0;
  const show = async (file: File | undefined): Promise<void> => {
    if (!file) return;
    const current = ++request;
    say(`Reading ${file.name}…`);
    let summary: ReportSummary;
    try {
      summary = await readReport(file);
    } catch (error) {
      if (current !== request) return;
      output.hidden = true;
      output.replaceChildren();
      // Only this module's own message is shown. A `TypeError` from somewhere
      // deeper would say nothing useful to a reader and could quote the file
      // back at them, so it becomes the generic sentence instead.
      say(
        error instanceof ReportShapeError
          ? error.message
          : "That file could not be read as a scan report.",
      );
      return;
    }

    if (current !== request) return;
    output.replaceChildren(renderSummary(summary));
    output.hidden = false;
    say(
      summary.score === null
        ? `Showing ${file.name}: ${summary.url} is not scored.`
        : `Showing ${file.name}: ${summary.url} scored ${summary.score} out of 100.`,
    );
    // Optional-chained because it is genuinely optional: jsdom has no layout and
    // so no `scrollIntoView`. No `behavior` is passed, which leaves the choice
    // to the stylesheet — and to its `prefers-reduced-motion` rule.
    output.scrollIntoView?.();
  };

  input.addEventListener("change", () => {
    void show(input.files?.[0]);
  });

  // The two classes are swapped rather than layered. Both set `border-color`,
  // so leaving the resting one in place would make the highlight depend on the
  // order Tailwind emitted them in — which is not something this file controls.
  const light = (on: boolean): void => {
    zone.classList.toggle("border-brand", on);
    zone.classList.toggle("border-border-subtle", !on);
  };

  zone.addEventListener("dragover", (event) => {
    // Without this the browser navigates to the dropped file and the page is
    // gone: `dragover` is the event that has to be cancelled, not just `drop`.
    event.preventDefault();
    light(true);
  });
  zone.addEventListener("dragleave", () => light(false));
  zone.addEventListener("drop", (event) => {
    event.preventDefault();
    light(false);
    void show(event.dataTransfer?.files?.[0]);
  });
}
