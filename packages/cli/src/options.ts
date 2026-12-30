import {
  CATEGORY_IDS,
  isPageType,
  PAGE_TYPES,
  BrowserSnapshotsSchema,
  PageScopeOptionsSchema,
  type BrowserSnapshots,
  type PageOverride,
  type PageType,
  CheckStatus,
  AuditOutcome,
  isInformative,
  outcomeOf,
  type CheckResult,
  CATEGORY_NAMES,
  parseLogLevel,
  type LogLevel,
} from "@forkpoint/agent-lighthouse-core";

/** Every value `--page-type` accepts, in the order the help text lists them. */
export const PAGE_TYPE_IDS: readonly PageType[] = PAGE_TYPES;

/**
 * A config-file value as it should read in an error message. The file is
 * unvalidated JSON, so an object or array must print as JSON, not as
 * "[object Object]".
 */
function describeConfigValue(value: unknown): string {
  return typeof value === "string" ? value : JSON.stringify(value);
}

/**
 * Argument parsing, lifted out of `main.ts`.
 *
 * `main.ts` reads `process.argv` at module scope and calls `main()` on import,
 * so nothing in it could be exercised by a test. Everything here is a pure
 * function of the argv array and the config file, which is where every flag
 * bug this CLI has shipped actually lived — `--categories` was in the help text
 * for a whole major version without being parsed at all.
 *
 * Effects stay in `main.ts`: this module never writes to a stream and never
 * calls `process.exit`.
 */

/** Where `--trace` writes when it is given no path of its own. */
export const DEFAULT_TRACE_FILE = "agent-lighthouse-trace.ndjson";

/** The subset of a config file that the flags override. */
export interface FileConfig {
  snapshots?: BrowserSnapshots;
  url?: string;
  pageType?: PageType;
  pages?: PageOverride[] | null;
  minScore?: number;
  outputDir?: string;
  output?: string[];
  assertCategories?: Record<string, number>;
  /** Scan budget in seconds; the flag `--timeout` overrides it. */
  timeout?: number;
}

export interface CliOptions {
  snapshots?: BrowserSnapshots;
  /** Validation message for a config `snapshots` block that failed its schema. */
  invalidSnapshots?: string;
  url: string | undefined;
  configPath: string | undefined;
  minScore: number;
  outputDir: string;
  outputFormats: string[];
  categories: string[] | undefined;
  /** Names passed to `--categories` that no category answers to. */
  unknownCategories: string[];
  includeExperimental: boolean;
  isSilent: boolean;
  progressJson: boolean;
  shouldView: boolean;
  debugAudit: string | undefined;
  /** The page type declared with `--page-type`, once it passed the enum. */
  pageType: PageType | undefined;
  /** A `--page-type` value that names no page type; `main` refuses it. */
  invalidPageType: string | undefined;
  pages?: PageOverride[] | null;
  invalidPageScope?: string;
  /** Where to write the per-audit NDJSON trace, if `--trace` was given. */
  tracePath: string | undefined;
  /** Scan budget in seconds from `--timeout` or the config file; unset means the default. */
  timeoutSeconds: number | undefined;
  /** A `--timeout` value that is not a non-negative number; `main` refuses it. */
  invalidTimeout: string | undefined;
  /** Terminal log level from `--log-level`; unset keeps `LOG_LEVEL`. */
  logLevel: LogLevel | undefined;
  /** A `--log-level` value that names no level; `main` refuses it. */
  invalidLogLevel: string | undefined;
  /** Where `--log-file` appends every log line, as JSON, at debug level. */
  logFile: string | undefined;
}

/**
 * Read one flag's value, in either `--flag=value` or `--flag value` form.
 *
 * A following token that starts with `-` is treated as the next flag rather
 * than as this one's value, so `--output-dir --silent` reports no directory
 * instead of writing reports to a directory named "--silent".
 */
export function getArgValue(
  args: string[],
  shortFlag: string,
  longFlag: string,
): string | undefined {
  for (const arg of args) {
    if (shortFlag && arg.startsWith(`${shortFlag}=`)) {
      return arg.slice(shortFlag.length + 1);
    }
    if (longFlag && arg.startsWith(`${longFlag}=`)) {
      return arg.slice(longFlag.length + 1);
    }
  }
  const shortIdx = shortFlag ? args.indexOf(shortFlag) : -1;
  if (
    shortIdx !== -1 &&
    args[shortIdx + 1] &&
    !args[shortIdx + 1]!.startsWith("-")
  ) {
    return args[shortIdx + 1];
  }
  const longIdx = longFlag ? args.indexOf(longFlag) : -1;
  if (
    longIdx !== -1 &&
    args[longIdx + 1] &&
    !args[longIdx + 1]!.startsWith("-")
  ) {
    return args[longIdx + 1];
  }
  return undefined;
}

/** Split a comma-separated flag value, dropping empty entries. */
export function splitList(value: string | undefined): string[] | undefined {
  if (value === undefined) return undefined;
  return value
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
}

/** The target URL: the positional argument wins over the config file. */
export function resolveUrl(
  positional: string | undefined,
  fileConfig: FileConfig,
): string | undefined {
  return positional || fileConfig.url;
}

/** Whether a string parses as an absolute URL. */
export function isValidUrl(url: string): boolean {
  return URL.canParse(url);
}

/** Validate both CLI text and numeric config thresholds before a scan starts. */
function scoreThreshold(
  value: unknown,
  source: string,
  fromFlag = false,
): number {
  const number =
    fromFlag && typeof value === "string" && value.trim() !== ""
      ? Number(value)
      : value;
  if (
    typeof number !== "number" ||
    !Number.isFinite(number) ||
    number < 0 ||
    number > 100
  ) {
    throw new Error(
      `Invalid score threshold for ${source}: ${describeConfigValue(value) ?? "missing"}. Expected a finite number from 0 to 100.`,
    );
  }
  return number;
}

/**
 * Resolve every option from argv and the config file.
 *
 * Precedence is flag, then config file, then default — the order the help text
 * documents.
 */
export function parseCliOptions(
  args: string[],
  positionalUrl: string | undefined,
  fileConfig: FileConfig = {},
): CliOptions {
  const categories = splitList(getArgValue(args, "", "--categories"));
  // A bare --log-level is refused even when another occurrence has a value.
  const logLevelArg = args.some(
    (arg, index) =>
      arg === "--log-level" && (args[index + 1] ?? "-").startsWith("-"),
  )
    ? ""
    : getArgValue(args, "", "--log-level");
  // Validate every occurrence before applying getArgValue's existing precedence.
  // Otherwise one valid flag can hide a malformed or missing repeated value.
  for (const [index, arg] of args.entries()) {
    if (arg === "--min-score") {
      scoreThreshold(args[index + 1], "--min-score", true);
    } else if (arg.startsWith("--min-score=")) {
      scoreThreshold(arg.slice("--min-score=".length), "--min-score", true);
    }
  }
  const minScoreArg = getArgValue(args, "", "--min-score");
  const hasMinScoreFlag = args.some(
    (arg) => arg === "--min-score" || arg.startsWith("--min-score="),
  );
  const minScore = hasMinScoreFlag
    ? scoreThreshold(minScoreArg, "--min-score", true)
    : fileConfig.minScore !== undefined
      ? scoreThreshold(fileConfig.minScore, "minScore (config file)")
      : 0;
  const pageTypeFlag = getArgValue(args, "", "--page-type");
  const hasPageTypeFlag = args.some(
    (arg) => arg === "--page-type" || arg.startsWith("--page-type="),
  );
  const pageTypeArg = hasPageTypeFlag
    ? (pageTypeFlag ?? "")
    : fileConfig.pageType;
  const scope = PageScopeOptionsSchema.safeParse({
    pageType: pageTypeArg,
    pages: fileConfig.pages,
  });
  // Parsed apart from page scope so each failure names the setting at fault.
  const snapshots =
    fileConfig.snapshots === undefined
      ? undefined
      : BrowserSnapshotsSchema.safeParse(fileConfig.snapshots);
  // Check all occurrences before applying normal flag precedence. A bare
  // timeout must not become zero, which would disable the budget.
  let invalidTimeout: string | undefined;
  for (const [index, arg] of args.entries()) {
    if (arg !== "--timeout" && !arg.startsWith("--timeout=")) continue;
    const next = args[index + 1];
    const value =
      arg === "--timeout"
        ? next?.startsWith("-")
          ? ""
          : (next ?? "")
        : arg.slice("--timeout=".length);
    if (!value.trim() || !Number.isFinite(Number(value)) || Number(value) < 0) {
      invalidTimeout = value;
      break;
    }
  }
  const timeoutArg = getArgValue(args, "", "--timeout");
  const timeoutValid = timeoutArg !== undefined && invalidTimeout === undefined;
  // The config file is JSON, so its value can be anything; a negative or
  // non-numeric one must not reach the scan as "no budget".
  const fileTimeout: unknown = fileConfig.timeout;
  const fileTimeoutValid =
    fileTimeout === undefined ||
    (typeof fileTimeout === "number" &&
      Number.isFinite(fileTimeout) &&
      fileTimeout >= 0);

  return {
    url: resolveUrl(positionalUrl, fileConfig),
    configPath: getArgValue(args, "-c", "--config"),
    minScore,
    outputDir:
      getArgValue(args, "-d", "--output-dir") ||
      fileConfig.outputDir ||
      "./reports",
    outputFormats: splitList(getArgValue(args, "-o", "--output")) ??
      fileConfig.output ?? ["terminal", "html", "json"],
    categories,
    unknownCategories: (categories ?? []).filter(
      (c) => !CATEGORY_IDS.includes(c),
    ),
    includeExperimental: args.includes("--experimental"),
    isSilent: args.includes("--silent"),
    progressJson: args.includes("--progress-json"),
    shouldView: args.includes("-v") || args.includes("--view"),
    debugAudit: getArgValue(args, "", "--debug-audit"),
    pageType: pageTypeArg && isPageType(pageTypeArg) ? pageTypeArg : undefined,
    invalidPageType:
      pageTypeArg !== undefined && !isPageType(pageTypeArg)
        ? describeConfigValue(pageTypeArg)
        : undefined,
    ...(snapshots?.success ? { snapshots: snapshots.data } : {}),
    ...(snapshots && !snapshots.success
      ? { invalidSnapshots: snapshots.error.message }
      : {}),
    ...(scope.success && scope.data.pages !== undefined
      ? { pages: scope.data.pages }
      : {}),
    ...(!scope.success ? { invalidPageScope: scope.error.message } : {}),
    // A bare `--trace` with no path is still a request to trace, so it gets
    // the default file rather than being read as "no trace".
    tracePath: args.includes("--trace")
      ? (getArgValue(args, "", "--trace") ?? DEFAULT_TRACE_FILE)
      : getArgValue(args, "", "--trace"),
    logLevel: parseLogLevel(logLevelArg),
    invalidLogLevel:
      logLevelArg !== undefined && parseLogLevel(logLevelArg) === undefined
        ? logLevelArg
        : undefined,
    logFile: getArgValue(args, "", "--log-file"),
    timeoutSeconds: timeoutValid
      ? Number(timeoutArg)
      : fileTimeoutValid
        ? fileTimeout
        : undefined,
    invalidTimeout:
      invalidTimeout ??
      (!timeoutValid && !fileTimeoutValid
        ? `${describeConfigValue(fileTimeout)} (config file)`
        : undefined),
  };
}

export const CliCommand = {
  Help: "help",
  Audit: "audit",
  Serve: "serve",
  Registry: "registry",
} as const;

export type CliCommand = (typeof CliCommand)[keyof typeof CliCommand];

/** Flags whose next argument is their value, so it is never the target URL. */
const VALUE_FLAGS = new Set([
  "-c",
  "--config",
  "-o",
  "--output",
  "-d",
  "--output-dir",
  "--categories",
  "--debug-audit",
  "--trace",
  "--page-type",
  "--timeout",
  "--min-score",
  "--assert-category",
  "--log-level",
  "--log-file",
]);

/**
 * Which subcommand form was used.
 *
 * `al audit <url>`, `al <url>` and a bare `al` with a config file all reach the
 * same scan. Flags may come before the URL: `al --timeout 30 <url>` scans
 * `<url>`. A flag's value is never the URL. An argument after a flag the CLI
 * does not know (a removed `--preset fast`, say) could be either, so the
 * first argument that parses as an absolute URL wins; when none does, the
 * first one is returned and the caller reports it as invalid. `-h` or
 * `--help` anywhere asks for help.
 */
export function resolveCommand(args: string[]): {
  action: CliCommand;
  url?: string;
} {
  if (args.length === 0 || args.includes("-h") || args.includes("--help"))
    return { action: CliCommand.Help };
  if (args[0] === "serve") return { action: CliCommand.Serve };
  if (args.includes("--registry")) return { action: CliCommand.Registry };
  const rest = args[0] === "audit" ? args.slice(1) : args;
  const candidates: string[] = [];
  for (let i = 0; i < rest.length; i++) {
    const arg = rest[i]!;
    if (arg.startsWith("-")) {
      const next = rest[i + 1];
      if (VALUE_FLAGS.has(arg) && next !== undefined && !next.startsWith("-"))
        i++;
      continue;
    }
    candidates.push(arg);
  }
  const url = candidates.find(isValidUrl) ?? candidates[0];
  return url === undefined
    ? { action: CliCommand.Audit }
    : { action: CliCommand.Audit, url };
}

/** `scheme://host[:port]`, as a browser sends it in `Origin`. */
const BARE_ORIGIN =
  /^[a-z][a-z0-9+.-]*:\/\/(?:\[[0-9a-f:.]+\]|[^/?#@\s:[\]]+)(?::\d{1,5})?$/;

/** Flags of `agent-lighthouse serve`. The token may come from `AL_SERVER_TOKEN`. */
export function parseServeOptions(
  args: string[],
  env: NodeJS.ProcessEnv = process.env,
): { port: number; host: string; token?: string; allowedOrigins?: string[] } {
  // A flag that is present must carry a value: a silent fallback would start
  // the server without the auth or bind address the operator asked for.
  const value = (flag: string) => {
    const present = args.some((a) => a === flag || a.startsWith(`${flag}=`));
    const found = getArgValue(args, "", flag);
    if (present && !found?.trim()) throw new Error(`Missing value for ${flag}`);
    return found;
  };
  const rawPort = value("--port") ?? "8787";
  const port = Number(rawPort);
  if (!Number.isInteger(port) || port < 0 || port > 65_535)
    throw new Error(`Invalid --port: ${rawPort}`);
  const token = value("--token") ?? env["AL_SERVER_TOKEN"];
  // Repeatable, so every occurrence is read; getArgValue returns the first.
  const allowedOrigins: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!;
    let origin: string | undefined;
    if (arg.startsWith("--allow-origin=")) origin = arg.slice(15);
    else if (arg === "--allow-origin") {
      const next = args[i + 1];
      origin = next?.startsWith("-") ? undefined : next;
      if (origin !== undefined) i++;
    } else continue;
    if (!origin) throw new Error("Missing value for --allow-origin");
    // Compared to the Origin header byte for byte, so it must have that
    // header's shape: no path, no trailing slash, no credentials. `null` is
    // the origin of sandboxed and file pages, which any page can claim.
    if (origin === "null" || !BARE_ORIGIN.test(origin))
      throw new Error(
        `Invalid --allow-origin: ${origin}. Expected scheme://host[:port] with no path or trailing slash, such as chrome-extension://<id>.`,
      );
    allowedOrigins.push(origin);
  }
  return {
    port,
    host: value("--host") ?? "127.0.0.1",
    ...(token !== undefined && token !== "" && { token }),
    ...(allowedOrigins.length > 0 && { allowedOrigins }),
  };
}

/**
 * The target as the terminal shows it: without a `user:password@` part.
 * The scan still uses the credentials; only the echo drops them.
 */
export function displayUrl(url: string): string {
  try {
    const parsed = new URL(url);
    if (!parsed.username && !parsed.password) return url;
    parsed.username = "";
    parsed.password = "";
    return parsed.toString();
  } catch {
    return url;
  }
}

function assertionCategory(value: string, source: string): string {
  const search = value.trim().toLowerCase();
  const exactId = CATEGORY_IDS.find((id) => id === search);
  if (exactId) return exactId;

  const matches = search
    ? CATEGORY_IDS.filter((id) =>
        CATEGORY_NAMES[id]?.toLowerCase().includes(search),
      )
    : [];
  if (matches.length === 1) return matches[0]!;
  const reason = matches.length > 1 ? "Ambiguous" : "Unknown";
  throw new Error(
    `${reason} category "${value}" in ${source}. Valid categories: ${(matches.length ? matches : CATEGORY_IDS).join(", ")}.`,
  );
}

/**
 * Resolve per-category thresholds against the full catalog before narrowing
 * the scan. Read every repeated flag and let it override the config.
 */
export function parseCategoryAssertions(
  args: string[],
  fileConfig: FileConfig = {},
): Record<string, number> {
  const configuredAssertions: unknown = fileConfig.assertCategories;
  if (
    configuredAssertions !== undefined &&
    (typeof configuredAssertions !== "object" ||
      configuredAssertions === null ||
      Array.isArray(configuredAssertions))
  ) {
    throw new Error(
      "Invalid assertCategories (config file): expected an object of category thresholds.",
    );
  }
  const resolved: Record<string, { value: unknown; source: string }> = {};
  for (const [category, value] of Object.entries(
    fileConfig.assertCategories ?? {},
  )) {
    const source = `assertCategories.${category} (config file)`;
    resolved[assertionCategory(category, source)] = { value, source };
  }

  const record = (pair: string | undefined) => {
    const parts = pair?.split(":") ?? [];
    const [catId, min] = parts;
    if (parts.length !== 2 || !catId?.trim()) {
      throw new Error(
        "Invalid score threshold for --assert-category. Expected category:threshold.",
      );
    }
    const source = "--assert-category";
    resolved[assertionCategory(catId, source)] = {
      value: scoreThreshold(min, source, true),
      source,
    };
  };

  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!;
    if (arg.startsWith("--assert-category="))
      record(arg.slice("--assert-category=".length));
    else if (arg === "--assert-category") record(args[i + 1]);
  }
  return Object.fromEntries(
    Object.entries(resolved).map(([id, { value, source }]) => [
      id,
      scoreThreshold(value, source),
    ]),
  );
}

/** Exceptions from checks that could have changed the primary score. */
export function scoredAuditErrors(
  checks: readonly CheckResult[],
): Map<string, string[]> {
  const byCategory = new Map<string, string[]>();
  for (const check of checks) {
    if (
      outcomeOf(check) !== AuditOutcome.Error ||
      isInformative(check) ||
      (check.weight ?? 0) <= 0
    ) {
      continue;
    }
    const errors = byCategory.get(check.category);
    if (errors) errors.push(check.id);
    else byCategory.set(check.category, [check.id]);
  }
  return byCategory;
}

/** A category as the assertions see it. */
export interface AssertableCategory {
  id: string;
  name: string;
  score: number;
  /** False when no scored check reached a verdict; `score` is then "no data". */
  assessed?: boolean;
}

export interface FailedAssertion {
  name: string;
  score: number;
  threshold: number;
  /** Set when the category had no score to compare, rather than a low one. */
  notAssessed?: true;
  /** Scored audits whose exceptions prevented assessing the category gate. */
  auditErrors?: readonly string[];
}

/**
 * The first assertion the scan does not meet, or undefined if it meets all.
 *
 * A threshold naming a category that did not run is not a failure:
 * `--categories` narrows the scan, and failing CI over a category the operator
 * deliberately excluded would make the two flags unusable together.
 *
 * A category that ran but was not assessed does fail, the way `--min-score`
 * fails an unscored scan: the assertion asks for proof the bar is cleared, and
 * a category with no scored verdict proves nothing. It fails as "not
 * assessed", never as "scored 0".
 */
export function failedAssertion(
  categories: AssertableCategory[],
  assertions: Record<string, number>,
  auditErrors?: ReadonlyMap<string, readonly string[]>,
): FailedAssertion | undefined {
  for (const [catId, threshold] of Object.entries(assertions)) {
    // A threshold of 0 asks for nothing, as `--min-score 0` does.
    if (threshold === 0) continue;
    const matched = categories.find((category) => category.id === catId);
    if (!matched) continue;
    const failure = { name: matched.name, score: matched.score, threshold };
    const errors = auditErrors?.get(catId);
    if (errors?.length) return { ...failure, auditErrors: errors };
    if (matched.assessed === false) return { ...failure, notAssessed: true };
    if (matched.score < threshold) return failure;
  }
  return undefined;
}

/** A check as the debugger selects it. */
export interface DebuggableCheck {
  id: string;
  title: string;
  status: string;
  advisoryResults?: Array<{ status: string }>;
}

/**
 * The checks `--debug-audit` should print.
 *
 * `fails` is a reserved value meaning "everything that is not clean"; anything
 * else matches an audit id exactly or a title substring, so an operator can
 * type `faqpage` instead of the full id.
 */
export function selectDebugChecks<T extends DebuggableCheck>(
  checks: T[],
  debugAudit: string,
): T[] {
  if (debugAudit === "fails") {
    return checks.filter(
      (c) =>
        c.status === CheckStatus.Fail ||
        c.status === CheckStatus.Warn ||
        c.advisoryResults?.some(
          (a) => a.status === CheckStatus.Fail || a.status === CheckStatus.Warn,
        ),
    );
  }
  const needle = debugAudit.toLowerCase();
  return checks.filter(
    (c) => c.id === debugAudit || c.title.toLowerCase().includes(needle),
  );
}

/** The shell command that opens a file in the platform's default application. */
export function openCommand(
  platform: NodeJS.Platform,
  filePath: string,
): string {
  if (platform === "darwin") return `open "${filePath}"`;
  if (platform === "win32") return `start "" "${filePath}"`;
  return `xdg-open "${filePath}"`;
}
