import type { FetchOptions, FetchResult } from "#core/fetcher";
import { hasHttpResponse } from "#core/probe-evidence";
import { detectWafProtection } from "#core/waf-detector";
import { stripBom, normalizeNewlines } from "./fetch-classify";

export const RobotsRuleType = {
  Allow: "allow",
  Disallow: "disallow",
} as const;

export type RobotsRuleType =
  (typeof RobotsRuleType)[keyof typeof RobotsRuleType];

export interface RobotsRule {
  type: RobotsRuleType;
  path: string;
}

export interface RobotsGroup {
  userAgent: string;
  rules: RobotsRule[];
  crawlDelay?: number;
  /**
   * Directives inside the group that are neither rules nor crawl-delay, in file
   * order — Content-Signal, Request-rate, vendor extensions. Retained rather
   * than dropped: a directive we do not model today is still evidence about
   * what the operator declared. Absent when the group carries none.
   */
  otherDirectives?: Array<{ name: string; value: string }>;
  /**
   * The directive that stands between this agent and the next `User-agent`
   * line, when no rule does. The rules then come from further down the file.
   * RFC 9309 and Google bind them to this agent; Protego and CPython start a
   * new group instead. See `splitReading`.
   */
  joinedBy?: string;
}

/** A parsed robots.txt: its groups plus the file-level directives outside them. */
export interface RobotsFile {
  groups: RobotsGroup[];
  /**
   * Every `Sitemap:` value, in file order. RFC 9309 §2.2.3 makes this directive
   * host-global and user-agent independent: it is not part of any group, which
   * is exactly why a site can advertise a sitemap its own rules forbid.
   */
  sitemaps: string[];
}

type PermissionRead =
  { ok: true; groups: RobotsGroup[] } | { ok: false; found: string };

const permissionReads = new WeakMap<
  FetchResult,
  { body: string; read: PermissionRead }
>();

/** Permission audits share one parse of the root response, even across scoped
 * contexts. A sitemap-only file is recognizable. An HTML fallback is not. */
export function readRobotsPermissions(
  file: FetchResult | undefined,
): PermissionRead {
  if (!hasHttpResponse(file))
    return { ok: false, found: "The scan recorded no response for robots.txt" };
  if (file.status !== 200)
    return { ok: false, found: `robots.txt returned HTTP ${file.status}` };

  const cached = permissionReads.get(file);
  if (cached?.body === file.body) return cached.read;
  const { groups, sitemaps } = parseRobotsFile(file.body);
  const read: PermissionRead =
    groups.length || sitemaps.length
      ? { ok: true, groups }
      : { ok: false, found: "No user-agent groups or sitemap directives" };
  permissionReads.set(file, { body: file.body, read });
  return read;
}

/** RFC 9309 §2.4: parsers must handle at least 500 KiB; we stop there. */
const MAX_BYTES = 500 * 1024;

/**
 * Parse robots.txt into groups plus file-level directives.
 *
 * `parseRobots` returns this function's `groups` and nothing else, so the
 * group-only view every existing audit uses and the whole-file view added for
 * the Plan 5 discovery audits can never disagree about grouping.
 */
export function parseRobotsFile(body: string): RobotsFile {
  const text = normalizeNewlines(stripBom(body)).slice(0, MAX_BYTES);
  const groups: RobotsGroup[] = [];
  const sitemaps: string[] = [];
  /**
   * The open group. Its agents share one rule list, but each run of agents
   * keeps the other directives written directly under it. Only a rule ends the
   * list of agents: RFC 9309 §2.2.4 says other records "MUST NOT interfere
   * with the parsing of explicitly defined records", so in `User-agent: A`,
   * `Crawl-delay: 5`, `User-agent: B`, `Disallow: /` the rule binds A and B,
   * and the delay binds only A. `Content-Usage` is the exception: the IETF
   * AI preferences draft adds it to the grammar as a rule.
   */
  let runs: AgentRun[] = [];
  let rules: RobotsRule[] = [];
  let agentsDone = false;

  const flush = () => {
    for (const run of runs) {
      const joinedBy = run === runs.at(-1) ? undefined : run.closedBy;
      for (const agent of run.agents) {
        groups.push({
          userAgent: agent,
          rules: [...rules],
          ...(run.crawlDelay !== undefined && { crawlDelay: run.crawlDelay }),
          ...(run.otherDirectives.length
            ? { otherDirectives: [...run.otherDirectives] }
            : {}),
          ...(joinedBy !== undefined && rules.length > 0 && { joinedBy }),
        });
      }
    }
    runs = [];
    rules = [];
    agentsDone = false;
  };

  for (const rawLine of text.split("\n")) {
    const line = rawLine.replace(/#.*$/, "").trim();
    if (!line) continue;
    const idx = line.indexOf(":");
    if (idx === -1) continue;
    const directive = line.slice(0, idx).trim().toLowerCase();
    const value = line.slice(idx + 1).trim();
    const run = runs.at(-1);

    if (directive === "user-agent") {
      if (agentsDone) flush();
      const open = runs.at(-1);
      if (open && open.closedBy === undefined) open.agents.push(value);
      else runs.push({ agents: [value], otherDirectives: [] });
    } else if (directive === "disallow" || directive === "allow") {
      // A rule above every User-agent line belongs to no group (§2.2.2).
      if (run) {
        agentsDone = true;
        rules.push({ type: directive, path: value });
      }
    } else if (directive === "sitemap") {
      // Host-global, outside every group, so it does not close a run of agents.
      if (value) sitemaps.push(value);
    } else if (run) {
      run.closedBy = directive;
      if (directive === "content-usage") agentsDone = true;
      if (directive === "crawl-delay") {
        const parsed = Number.parseFloat(value);
        if (!Number.isNaN(parsed)) run.crawlDelay = parsed;
      } else {
        run.otherDirectives.push({ name: directive, value });
      }
    }
  }
  flush();
  return { groups, sitemaps };
}

/** Consecutive `User-agent` lines and the non-rule directives under them. */
interface AgentRun {
  agents: string[];
  crawlDelay?: number;
  otherDirectives: Array<{ name: string; value: string }>;
  /** The last directive that followed. The next `User-agent` starts a new run. */
  closedBy?: string;
}

/** One non-rule directive line, with the group it was written in. */
export interface RobotsDirective {
  /** Directive name, lowercased. */
  name: string;
  value: string;
  /** The `User-agent` value this line sits under, or `''` at file scope. */
  group: string;
  /** 1-based line number in the file, so a finding can point at the line. */
  line: number;
}

/**
 * Every occurrence of one non-rule directive, with its group and line number.
 *
 * `parseRobotsFile` keeps `otherDirectives` per group, which is enough to read
 * a value but not to report one: it drops the line number, and it drops
 * anything written above the first `User-agent` line. Both matter here —
 * `Content-Usage` and `License` are legal at file scope, and a contradiction
 * finding has to name the line it found.
 */
export function directiveLines(body: string, name: string): RobotsDirective[] {
  const wanted = name.toLowerCase();
  const out: RobotsDirective[] = [];
  const text = normalizeNewlines(stripBom(body)).slice(0, MAX_BYTES);
  let agents: string[] = [];
  // Only the agents directly above a directive get it, even where the draft
  // grammar would give `Content-Usage` to every agent of the group. Parsers
  // differ there, and a contradiction finding must not rest on it.
  let inRules = false;

  text.split("\n").forEach((rawLine, index) => {
    const line = rawLine.replace(/#.*$/, "").trim();
    if (!line) return;
    const idx = line.indexOf(":");
    if (idx === -1) return;
    const directive = line.slice(0, idx).trim().toLowerCase();
    const value = line.slice(idx + 1).trim();

    if (directive === "user-agent") {
      if (inRules) agents = [];
      agents.push(value);
      inRules = false;
      return;
    }
    if (
      directive === "allow" ||
      directive === "disallow" ||
      directive === "crawl-delay"
    ) {
      inRules = true;
      return;
    }
    // Extension directives end the agent header just like access rules.
    if (directive !== "sitemap") inRules = true;
    if (directive !== wanted) return;
    if (agents.length === 0) {
      out.push({ name: directive, value, group: "", line: index + 1 });
      return;
    }
    for (const agent of agents) {
      out.push({ name: directive, value, group: agent, line: index + 1 });
    }
  });

  return out;
}

export function parseRobots(body: string): RobotsGroup[] {
  return parseRobotsFile(body).groups;
}

/**
 * The product token of a `User-agent` value: "GPTBot/1.1" and "GPTBot 1.1" are
 * both "gptbot". Google's parser likewise stops at the first character a token
 * cannot hold, and reads `*` followed by a space as the wildcard.
 */
function productToken(userAgent: string): string {
  const value = userAgent.trim().toLowerCase();
  if (/^\*(?:\s|$)/.test(value)) return "*";
  return /^[\w.-]*/.exec(value)![0];
}

/** Group UA "GPTBot/1.1" matches bot token "gptbot": compare the product token. */
export function matchesUserAgent(
  groupUserAgent: string,
  botToken: string,
): boolean {
  const product = productToken(groupUserAgent);
  return product !== "" && product === botToken.trim().toLowerCase();
}

/**
 * Does this bot have a group of its own?
 *
 * Under RFC 9309 §2.2.1 a crawler obeys the most specific matching group and
 * ignores `*` entirely once a named group exists. So "the wildcard allows it"
 * is not an answer for a bot with its own group, and this predicate is what
 * lets an audit report which set of rules actually applied.
 */
export function hasNamedGroup(
  groups: RobotsGroup[],
  botToken: string,
): boolean {
  return groups.some((g) => matchesUserAgent(g.userAgent, botToken));
}

export function groupsForBot(
  groups: RobotsGroup[],
  botToken: string,
): RobotsGroup[] {
  const specific = groups.filter((g) =>
    matchesUserAgent(g.userAgent, botToken),
  );
  if (specific.length > 0) return specific;
  return groups.filter((g) => productToken(g.userAgent) === "*");
}

/**
 * Put a path or a rule in the form RFC 9309 §2.2.2 compares: characters outside
 * ASCII percent-encoded, hex digits in one case, and an escaped unreserved
 * character unescaped. `Disallow: /café` and `/caf%c3%a9` both match the URL
 * path `/caf%C3%A9`.
 */
function comparablePath(path: string): string {
  return path
    .replace(/[\u0080-\uffff]+/g, (text) =>
      // The body is cut at a size limit, which can split a surrogate pair.
      encodeURIComponent(text.replace(/\p{Surrogate}/gu, "\ufffd")),
    )
    .replace(/%[\da-f]{2}/gi, (escaped) => {
      const character = String.fromCharCode(
        Number.parseInt(escaped.slice(1), 16),
      );
      return /^[\w.~-]$/.test(character) ? character : escaped.toUpperCase();
    });
}

const rulePatterns = new WeakMap<RobotsRule, string>();

/** A rule's comparable path. Every bot and path in a scan asks for the same few. */
function rulePattern(rule: RobotsRule): string {
  let pattern = rulePatterns.get(rule);
  if (pattern === undefined) {
    pattern = comparablePath(rule.path);
    rulePatterns.set(rule, pattern);
  }
  return pattern;
}

/**
 * Match an RFC 9309 path pattern (`*` wildcard, `$` end anchor) against a path.
 *
 * Without a trailing `$` the pattern only has to match a prefix of the path.
 *
 * This is a two-pointer glob matcher that backtracks by star position, the same
 * approach the reference robots.txt implementations use. It deliberately avoids
 * RegExp: robots.txt is attacker-controlled input, and a pattern such as
 * `/a*a*a*a*a*a*b` compiled to `^/a.*a.*a.*a.*a.*a.*b` makes the engine
 * backtrack exponentially — seconds to non-termination on a long path.
 */
function matchesPathPattern(pattern: string, path: string): boolean {
  const anchored = pattern.endsWith("$");
  const pat = anchored ? pattern.slice(0, -1) : pattern;

  let p = 0;
  let s = 0;
  // Position of the last `*` seen, and how much of the path it currently spans.
  let star = -1;
  let mark = 0;

  for (;;) {
    if (p < pat.length && pat[p] === "*") {
      star = p;
      p += 1;
      mark = s;
      continue;
    }
    if (p === pat.length) {
      // Whole pattern consumed: a prefix pattern is satisfied, an anchored one
      // only if the path ended too.
      if (!anchored || s === path.length) return true;
    } else if (s < path.length && pat[p] === path[s]) {
      p += 1;
      s += 1;
      continue;
    }
    // Mismatch (or anchored pattern with path left over): let the most recent
    // `*` swallow one more character and retry from just after it.
    if (star === -1 || mark >= path.length) return false;
    mark += 1;
    p = star + 1;
    s = mark;
  }
}

/**
 * The rule that decides `path` for `botToken`, or undefined when no rule
 * matches and the path is allowed by default.
 *
 * Exposed so a finding can quote the exact line it acted on: "blocked by
 * Disallow: /*.xml$" is checkable evidence, "blocked" is not. `isPathAllowed`
 * is defined on top of it, so the quoted line can never disagree with the
 * decision the audit reported.
 */
export function decidingRule(
  groups: RobotsGroup[],
  botToken: string,
  path: string,
): RobotsRule | undefined {
  const applicable = groupsForBot(groups, botToken);
  const target = comparablePath(path);
  let best: { length: number; rule: RobotsRule } | undefined;
  for (const group of applicable) {
    for (const rule of group.rules) {
      if (rule.path === "") continue; // empty Disallow/Allow matches nothing
      const pattern = rulePattern(rule);
      if (!matchesPathPattern(pattern, target)) continue;
      // Wildcards count. Google documents that `Disallow: /*.htm` beats
      // `Allow: /page` for /page.htm "because the rule path is longer".
      const length = pattern.length;
      // Longest match wins; on a tie, allow wins (RFC 9309 §2.2.2).
      if (
        !best ||
        length > best.length ||
        (length === best.length && rule.type === RobotsRuleType.Allow)
      ) {
        best = { length, rule };
      }
    }
  }
  return best?.rule;
}

export function isPathAllowed(
  groups: RobotsGroup[],
  botToken: string,
  path: string,
): boolean {
  const rule = decidingRule(groups, botToken, path);
  return !rule || rule.type === RobotsRuleType.Allow;
}

/**
 * The groups as Protego and CPython read them, where `Crawl-delay` or another
 * extension ends a group: an agent joined to the rules below it gets none.
 */
export function splitReading(groups: RobotsGroup[]): RobotsGroup[] {
  return groups.map((group) =>
    group.joinedBy === undefined ? group : { ...group, rules: [] },
  );
}

/**
 * Why a root block on `botToken` depends on which parser reads the file, or
 * undefined when every reading blocks it or none does. No AI vendor documents
 * its reading, so a block of this kind is a warning, never a failure.
 */
export function disputedRootBlock(
  groups: RobotsGroup[],
  botToken: string,
): string | undefined {
  if (isPathAllowed(groups, botToken, "/")) return undefined;
  if (!isPathAllowed(splitReading(groups), botToken, "/")) return undefined;
  const joined = groupsForBot(groups, botToken).find((group) => group.joinedBy);
  return `Its group has "${joined?.joinedBy}" but no Allow or Disallow line before the next User-agent line. Under RFC 9309 and in Google's parser it therefore shares the rules below, which disallow /. Some other parsers start a new group there and allow it. Add an Allow or Disallow line under it to settle the reading.`;
}

export function isBlanketBlocked(
  groups: RobotsGroup[],
  botToken: string,
): boolean {
  return !isPathAllowed(groups, botToken, "/");
}

/**
 * Did robots.txt answer a server error, and does it still?
 *
 * RFC 9309 §2.3.1.4 has a crawler assume a complete disallow on a 5xx, so a
 * lasting one closes the site to crawlers that follow it. One error can be a
 * blip, so the file is asked for again; the scan's own read came first, before
 * the pages. A 503 from a bot wall is a refusal of this scanner, not a broken
 * file. A 429 is left out for the same reason: it may be this scan's own pace.
 *
 * Returns the status of the second read, or undefined when either read was
 * something other than a server error.
 */
export async function persistentRobotsServerError(ctx: {
  rootFiles: Record<string, FetchResult>;
  baseUrl: string;
  fetch: (options: FetchOptions) => Promise<FetchResult>;
}): Promise<number | undefined> {
  const url = `${ctx.baseUrl}/robots.txt`;
  const failed = (file: FetchResult | undefined): file is FetchResult =>
    hasHttpResponse(file) &&
    file.status >= 500 &&
    file.status <= 599 &&
    detectWafProtection(url, file, {}, 1)?.isBlocked !== true;
  if (!failed(ctx.rootFiles["/robots.txt"])) return undefined;
  const again = await ctx.fetch({ url });
  return failed(again) ? again.status : undefined;
}
