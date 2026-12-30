import { cacheOwner } from "./cache-owner";
import * as cheerio from "cheerio";
import type { FetchOptions, FetchResult } from "#core/fetcher";
import { isSafeUrl } from "#core/fetcher";
import { normalizeNewlines, stripBom } from "./fetch-classify";
import { parseRobotsFile } from "./robots";
import { PageType } from "#core/types";
import { detectWafProtection } from "#core/waf-detector";
import { LogField, withLogContext } from "#core/logger";

/**
 * A homepage directory provides a sitemap scope; an interior page does not.
 * A homepage served as `index.html` or as a `home` page (`/en/home/`) scopes
 * to the directory that holds it (`/en/`): its sibling pages live there, not
 * under `/en/home/`.
 */
export function sitemapSiteRoot(
  page: { url: string; pageType: string } | undefined,
): string | undefined {
  if (page?.pageType !== PageType.Homepage) return undefined;
  const url = new URL(page.url);
  url.pathname = url.pathname.replace(
    /\/(?:index\.html?|home(?:\.html?|\/)?)$/i,
    "/",
  );
  if (url.pathname === "/" || !url.pathname.endsWith("/")) return undefined;
  url.search = "";
  url.hash = "";
  return url.href;
}

/** The non-XML-sitemap formats the Sitemaps protocol also accepts. */
export const SitemapFormat = {
  /** One absolute URL per line. Cannot carry dates. */
  Text: "text",
  /** RSS 2.0 or Atom. The dates are item dates, not `<lastmod>`. */
  Feed: "feed",
} as const;

export type SitemapFormat = (typeof SitemapFormat)[keyof typeof SitemapFormat];

/** One `<url>` row of a sitemap, or its equivalent in a text file or feed. */
export interface SitemapEntry {
  loc: string;
  /** For a feed entry, its `<pubDate>` or `<updated>` as an ISO timestamp. */
  lastmod?: string;
  /** Set when the row came from a text file or a feed, not a `<urlset>`. */
  format?: SitemapFormat;
}

/** The result of walking a site's advertised sitemap roots. */
export interface SitemapTree {
  entries: SitemapEntry[];
  /** Child sitemaps actually fetched, in order. Empty for a flat sitemap. */
  childSitemaps: string[];
  /** How many `<lastmod>` values failed the W3C Datetime shape. */
  malformedLastmod: number;
  /** True when a cap stopped the walk, so `entries` is not the whole tree. */
  truncated: boolean;
  /** Sitemap files that answered 200 and parsed in a supported format. */
  readableFiles: string[];
  /** Sitemap files that answered 200 in no supported format. A soft-404 lands here. */
  malformedFiles: string[];
  /** An index had children whose coverage of the site could not be read. */
  scopeIncomplete?: true;
  /**
   * At least as many declared or child files gave no usable answer (a refusal,
   * a rate limit, a server error or nothing) as files that listed URLs, and the
   * read stopped short of the entry cap. What was read is then too small a part
   * to stand for the whole. A 404 or a malformed file is an answer and does not
   * count.
   */
  mostlyUnanswered?: true;
  /**
   * No root was readable, and either a root robots.txt declares or every root
   * tried gave no usable answer: a refusal, a rate limit, a server error, a bot
   * wall or nothing. None of those is evidence that no sitemap exists.
   */
  unavailable?: true;
  /**
   * Sitemaps robots.txt declares on another host. The protocol and Google allow
   * it. The scan names them and does not follow them, so what they list is
   * unknown and `scopeIncomplete` is set too.
   */
  offSiteRoots?: string[];
}

/** Statuses that settle whether a sitemap file exists. */
const CONCLUSIVE_STATUSES = new Set([200, 404, 410]);
/** How many child sitemaps a `<sitemapindex>` may expand to. */
const DEFAULT_MAX_CHILDREN = 10;
/** How many `<url>` rows to collect in total across the whole tree. */
const DEFAULT_MAX_ENTRIES = 500;

/**
 * Does this value parse as a W3C Datetime, the format the sitemap protocol
 * requires of `<lastmod>`?
 *
 * Accepts the date-only `YYYY-MM-DD` form and the full RFC 3339 timestamp.
 * Deliberately strict about the shape before handing anything to `Date`, which
 * would happily accept `1755859200` (epoch seconds, a common CMS bug) and
 * every prose string a locale parser recognises.
 */
export function isW3CDateTime(value: string): boolean {
  const shape =
    /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2}))?$/;
  if (!shape.test(value)) return false;
  // The shape admits 2026-13-01; only a real parse rejects it.
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return false;
  // Round-trip the date part so an out-of-range month or day is caught rather
  // than silently rolled forward.
  return (
    parsed.toISOString().slice(0, 10) === value.slice(0, 10) ||
    value.length > 10
  );
}

/**
 * Same site host or subdomain — a sitemap index may not hand us another
 * origin's URLs.
 *
 * A parent domain is not the same site. On a shared suffix such as
 * `github.io` or `myshopify.com` the parent belongs to a different party, so
 * `foo.github.io` may not pull in a sitemap from `github.io`.
 */
function sameHost(candidate: string, reference: string): boolean {
  try {
    const candHost = new URL(candidate).hostname
      .toLowerCase()
      .replace(/^www\./, "");
    const refHost = new URL(reference).hostname
      .toLowerCase()
      .replace(/^www\./, "");
    return candHost === refHost || candHost.endsWith(`.${refHost}`);
  } catch {
    return false;
  }
}

const SitemapKind = {
  Urlset: "urlset",
  Sitemapindex: "sitemapindex",
  Text: "text",
  Feed: "feed",
  None: "none",
} as const;

type SitemapKind = (typeof SitemapKind)[keyof typeof SitemapKind];

interface ParsedSitemap {
  kind: SitemapKind;
  entries: SitemapEntry[];
  children: string[];
}

/** An absolute http(s) URL and nothing else on the line. */
function isUrlLine(line: string): boolean {
  return /^https?:\/\/\S+$/i.test(line) && URL.canParse(line);
}

/**
 * Read a text sitemap: one URL per line, no header and no other content.
 *
 * The first line must be an absolute URL and so must most of the rest, which
 * keeps prose, Markdown link lists and robots.txt bodies out. Once the file
 * qualifies, a bad line stays in as a row, so the content audits can name it
 * instead of the whole file reading as broken.
 */
function parseTextSitemap(body: string): SitemapEntry[] {
  const lines = normalizeNewlines(stripBom(body))
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  if (!lines[0] || !isUrlLine(lines[0])) return [];
  if (lines.filter(isUrlLine).length * 2 <= lines.length) return [];
  return lines.map((loc) => ({ loc, format: SitemapFormat.Text }));
}

/** Read an RSS 2.0 or Atom feed as a sitemap; undefined when it is neither. */
function parseFeedSitemap(
  $: cheerio.CheerioAPI,
  fileUrl: string,
): SitemapEntry[] | undefined {
  const root = $.root();
  const isRss = root.children("rss").length > 0;
  if (!isRss && root.children("feed").length === 0) return undefined;

  const entries: SitemapEntry[] = [];
  root.find(isRss ? "rss > channel > item" : "feed > entry").each((_, el) => {
    const item = $(el);
    const raw = isRss
      ? item.children("link").first().text().trim()
      : (item
          .children("link")
          .filter((_i, link) =>
            ["", "alternate"].includes(
              ($(link).attr("rel") ?? "").trim().toLowerCase(),
            ),
          )
          .first()
          .attr("href")
          ?.trim() ?? "");
    if (!raw) return;
    // Atom links may be relative references, unlike a sitemap's `<loc>`.
    const loc = !isRss ? (URL.parse(raw, fileUrl)?.href ?? raw) : raw;
    const date = new Date(
      item
        .children(isRss ? "pubDate" : "updated, modified")
        .first()
        .text()
        .trim(),
    );
    entries.push({
      loc,
      format: SitemapFormat.Feed,
      ...(Number.isNaN(date.getTime()) ? {} : { lastmod: date.toISOString() }),
    });
  });
  return entries;
}

/**
 * Read one sitemap file in any format the Sitemaps protocol names: XML, an
 * RSS or Atom feed, or a plain text list of URLs.
 */
function parseSitemap(result: FetchResult | undefined): ParsedSitemap {
  const empty: ParsedSitemap = {
    kind: SitemapKind.None,
    entries: [],
    children: [],
  };
  if (!result || result.status !== 200 || !result.body.trim()) return empty;

  const $ = cheerio.load(result.body, { xmlMode: true });
  if ($("sitemapindex").length > 0) {
    const children: string[] = [];
    $("sitemapindex > sitemap > loc").each((_, el) => {
      const loc = $(el).text().trim();
      if (loc) children.push(loc);
    });
    return { kind: SitemapKind.Sitemapindex, entries: [], children };
  }
  if ($("urlset").length > 0) {
    const entries: SitemapEntry[] = [];
    $("urlset > url").each((_, el) => {
      const loc = $(el).find("loc").first().text().trim();
      if (!loc) return;
      const lastmod = $(el).find("lastmod").first().text().trim();
      entries.push(lastmod ? { loc, lastmod } : { loc });
    });
    return { kind: SitemapKind.Urlset, entries, children: [] };
  }
  const feed = parseFeedSitemap($, result.finalUrl);
  if (feed) return { kind: SitemapKind.Feed, entries: feed, children: [] };
  const text = parseTextSitemap(result.body);
  if (text.length > 0)
    return { kind: SitemapKind.Text, entries: text, children: [] };
  return empty;
}

/** Reuse a small, already-read sitemap without walking child files. */
export function flatSitemapLocations(
  result: FetchResult,
  limit: number,
): string[] {
  if (result.body.length > 512 * 1024) return [];
  return parseSitemap(result)
    .entries.slice(0, limit)
    .map((entry) => entry.loc);
}

/**
 * Walk a site's sitemap roots and collect their `<url>` rows.
 *
 * Every root in `roots` is read: a robots.txt that declares three sitemaps
 * has three, and stopping at the first would judge a third of the site as
 * the whole. `fallbackRoots` are the conventional paths, probed in order only
 * when no declared root covers the site, and the first one that does ends the probe.
 *
 * Recursion stops after one level of `<sitemapindex>`: the depth of a nested
 * index is chosen by the site being scanned, so following it arbitrarily is an
 * unbounded walk driven by untrusted input. Every child URL is `isSafeUrl`- and
 * same-host-gated before it is fetched, for the same reason.
 */
export async function collectSitemapEntries(
  fetch: (options: FetchOptions) => Promise<FetchResult>,
  roots: string[],
  opts: {
    maxChildren?: number;
    maxEntries?: number;
    signal?: AbortSignal;
    fallbackRoots?: string[];
    /** Limit sitemap evidence to a mounted site, before applying sample caps. */
    siteRootUrl?: string | undefined;
  } = {},
): Promise<SitemapTree> {
  const maxChildren = opts.maxChildren ?? DEFAULT_MAX_CHILDREN;
  const maxEntries = opts.maxEntries ?? DEFAULT_MAX_ENTRIES;

  const entries: SitemapEntry[] = [];
  const childSitemaps: string[] = [];
  const readableFiles: string[] = [];
  const malformedFiles: string[] = [];
  const fetched = new Set<string>();
  /** Fetched files that yielded no sitemap: failed, unsafe or unparseable. */
  const unread = new Set<string>();
  /** Fetched files whose answer does not say whether the file exists. */
  const unavailable = new Set<string>();
  /** Roots walked, declared or conventional, in order. */
  const rootsTried: string[] = [];
  let malformedLastmod = 0;
  let truncated = false;
  let childrenRead = 0;
  let scopeIncomplete = false;
  let filesWithEntries = 0;
  const scope = opts.siteRootUrl ? new URL(opts.siteRootUrl) : undefined;
  const inScope = (url: string): boolean => {
    if (!scope) return true;
    try {
      const target = new URL(url);
      return (
        target.origin === scope.origin &&
        (target.pathname.startsWith(scope.pathname) ||
          `${target.pathname}/` === scope.pathname)
      );
    } catch {
      return false;
    }
  };
  const keepEntry = (entry: SitemapEntry, fileUrl: string): boolean => {
    if (!scope) return true;
    // Preserve invalid/relative locs in the site's own files so the content
    // audits can report them. They must not silently turn into a clean sitemap.
    try {
      const absolute = new URL(entry.loc);
      if (absolute.protocol === "http:" || absolute.protocol === "https:")
        return inScope(absolute.href);
    } catch {
      // Relative locs are defects, but their path can still identify the site.
    }
    if (inScope(fileUrl)) return true;
    try {
      return inScope(new URL(entry.loc, fileUrl).href);
    } catch {
      return false;
    }
  };

  const take = (found: SitemapEntry[]) => {
    for (const entry of found) {
      if (entries.length >= maxEntries) {
        truncated = true;
        return;
      }
      if (entry.lastmod && !isW3CDateTime(entry.lastmod)) malformedLastmod += 1;
      entries.push(entry);
    }
  };

  const load = async (
    url: string,
  ): Promise<(ParsedSitemap & { relevant: boolean }) | undefined> => {
    if (fetched.has(url)) return undefined;
    fetched.add(url);
    if (!(await isSafeUrl(url))) {
      unread.add(url);
      return undefined;
    }
    const result = await fetch({ url, signal: opts.signal });
    // A bot wall answering 200 in place of the file is no answer either.
    const walled =
      result.status === 200 &&
      detectWafProtection(url, result, {}, 1)?.isBlocked === true;
    // Only a 200, a 404 or a 410 says whether the file is there. A 403, 405 or
    // 429 refuses this scanner, and a bare 3xx never reached a file.
    if (!CONCLUSIVE_STATUSES.has(result.status) || walled) unavailable.add(url);
    const parsed = parseSitemap(result);
    if (parsed.kind === SitemapKind.None) unread.add(url);
    parsed.entries = parsed.entries.filter((entry) => keepEntry(entry, url));
    if (parsed.entries.length > 0) filesWithEntries += 1;
    const relevant = inScope(url) || parsed.entries.length > 0;
    // A file that answered 200 with a body and still did not parse is
    // present and broken. That is a finding, not an absence, so it is kept
    // apart from a 404 for `readSitemap` to name.
    if (relevant && parsed.kind !== SitemapKind.None) readableFiles.push(url);
    else if (
      relevant &&
      !walled &&
      result.status === 200 &&
      result.body.trim()
    ) {
      malformedFiles.push(url);
    }
    return { ...parsed, relevant };
  };

  /** Read one root and its children. True when they cover the site. */
  const walkRoot = async (root: string): Promise<boolean> => {
    rootsTried.push(root);
    const parsed = await load(root);
    if (!parsed || parsed.kind === SitemapKind.None) return false;

    take(parsed.entries);
    let relevant = parsed.relevant;

    for (const child of parsed.children) {
      if (childrenRead >= maxChildren) {
        truncated = true;
        break;
      }
      if (!sameHost(child, root)) continue;
      // A repeated pointer to a file already read adds no unknown coverage.
      // One that failed earlier, as a root or a child, still leaves it unread.
      if (fetched.has(child)) {
        if (unread.has(child)) scopeIncomplete = true;
        continue;
      }
      const childParsed = await load(child);
      // This applies to ordinary origin indexes as well as shared mounts.
      // A failed, unsafe, malformed or unexpanded child cannot prove that a
      // scanned URL is absent from the index. Keep the readable entries.
      if (
        !childParsed ||
        childParsed.kind === SitemapKind.None ||
        childParsed.kind === SitemapKind.Sitemapindex
      )
        scopeIncomplete = true;
      if (!childParsed) continue;
      childrenRead += 1;
      if (childParsed.relevant) {
        childSitemaps.push(child);
        relevant = true;
      }
      // One level only: a `sitemapindex` found here is not expanded.
      take(childParsed.entries);
    }
    // A shared index belongs to this scan only when it covers the mount.
    if (relevant && !readableFiles.includes(root)) readableFiles.push(root);
    return relevant;
  };

  let found = false;
  for (const root of roots) {
    if (entries.length >= maxEntries) break;
    if (await walkRoot(root)) found = true;
  }

  // Counted before the guessed paths below: a refused guess names no file.
  let unanswered = unavailable.size;

  // The conventional paths are guesses, so the first one that answers is
  // taken as the site's sitemap and the rest are left alone.
  if (!found) {
    for (const root of opts.fallbackRoots ?? []) {
      const before = unavailable.size;
      const read = await walkRoot(root);
      // The children of a guessed index that answered are declared by it.
      if (read) {
        unanswered += unavailable.size - before;
        break;
      }
    }
  }

  return {
    entries,
    childSitemaps,
    malformedLastmod,
    truncated,
    readableFiles,
    malformedFiles,
    ...(scopeIncomplete ? { scopeIncomplete: true as const } : {}),
    ...(unanswered > 0 &&
    unanswered >= filesWithEntries &&
    entries.length < maxEntries
      ? { mostlyUnanswered: true as const }
      : {}),
    // A declared file that could not be read leaves its existence open, whatever
    // the guessed paths answered.
    ...(roots.some((r) => unavailable.has(r)) ||
    (rootsTried.length > 0 && rootsTried.every((r) => unavailable.has(r)))
      ? { unavailable: true as const }
      : {}),
  };
}

/**
 * Take an even-strided sample of `n` entries.
 *
 * Deterministic rather than random: two audits sampling the same tree must
 * probe the same URLs, or a finding from one cannot be lined up against a
 * finding from the other.
 */
export function sampleEntries(
  entries: SitemapEntry[],
  n: number,
): SitemapEntry[] {
  if (n <= 0) return [];
  if (entries.length <= n) return [...entries];
  const stride = entries.length / n;
  const out: SitemapEntry[] = [];
  for (let i = 0; i < n; i += 1) out.push(entries[Math.floor(i * stride)]!);
  return out;
}

/** Where a sitemap file is looked for when robots.txt declares none. */
const FALLBACK_SITEMAP_PATHS = [
  "/sitemap.xml",
  "/sitemap-index.xml",
  "/sitemap_index.xml",
];

/**
 * The sitemap roots a site advertises, and the conventional paths to probe
 * when it advertises none that answer.
 */
function siteRoots(ctx: SitemapContext): {
  declared: string[];
  fallbacks: string[];
  offSite: string[];
} {
  const robots = ctx.rootFiles["/robots.txt"];
  const declared =
    robots && robots.status === 200
      ? parseRobotsFile(robots.body).sitemaps
      : [];
  let baseHost: string;
  try {
    baseHost = new URL(ctx.baseUrl).hostname
      .toLowerCase()
      .replace(/^www\./, "");
  } catch {
    return { declared: [], fallbacks: [], offSite: [] };
  }

  const offSite: string[] = [];
  const onSite = (raws: string[]): string[] => {
    const out: string[] = [];
    for (const raw of raws) {
      let url: URL;
      try {
        url = new URL(raw, ctx.baseUrl);
      } catch {
        continue;
      }
      if (url.protocol !== "http:" && url.protocol !== "https:") continue;
      const host = url.hostname.toLowerCase().replace(/^www\./, "");
      // An off-site sitemap is not this site's to walk, and following it
      // would turn a site-scoped scan into a crawl of somebody else's host.
      const href = url.toString();
      if (host !== baseHost && !host.endsWith(`.${baseHost}`)) {
        if (!offSite.includes(href)) offSite.push(href);
        continue;
      }
      if (!out.includes(href)) out.push(href);
    }
    return out;
  };

  return {
    offSite,
    declared: onSite(declared),
    fallbacks: onSite([
      ...(ctx.siteRootUrl
        ? FALLBACK_SITEMAP_PATHS.map(
            (p) => new URL(p.slice(1), ctx.siteRootUrl).href,
          )
        : []),
      ...FALLBACK_SITEMAP_PATHS.map((p) => `${ctx.baseUrl}${p}`),
    ]),
  };
}

/** The slice of CheckContext this gatherer needs, kept structural to avoid a cycle. */
interface SitemapContext {
  rootFiles: Record<string, FetchResult>;
  baseUrl: string;
  siteRootUrl?: string;
  fetch: (options: FetchOptions) => Promise<FetchResult>;
}

const treeCache = new WeakMap<object, Promise<SitemapTree>>();

/**
 * The site's sitemap tree, walked once per scan.
 *
 * Three audits need the same tree, and a sitemap index expands to several
 * requests. Keyed on the CheckContext object, so every audit in one scan shares
 * one walk and two scans never share anything.
 */
export function siteSitemapTree(ctx: SitemapContext): Promise<SitemapTree> {
  const cached = treeCache.get(cacheOwner(ctx));
  if (cached) return cached;
  const { declared, fallbacks, offSite } = siteRoots(ctx);
  const walk = withLogContext(
    { [LogField.Gatherer]: "sitemap" },
    async (): Promise<SitemapTree> => {
      const tree = await collectSitemapEntries(ctx.fetch, declared, {
        fallbackRoots: fallbacks,
        siteRootUrl: ctx.siteRootUrl,
      });
      if (offSite.length === 0) return tree;
      return {
        ...tree,
        scopeIncomplete: true,
        offSiteRoots: offSite,
        // With every declared sitemap elsewhere, a page at a guessed path is
        // not this site's broken sitemap.
        ...(declared.length === 0 ? { malformedFiles: [] } : {}),
      };
    },
  );
  treeCache.set(cacheOwner(ctx), walk);
  return walk;
}

export const NO_SITEMAP = "No readable sitemap found.";

/** The reason every audit gives for a sitemap file in no supported format. */
export const MALFORMED_SITEMAP =
  "Sitemap file found but is not in a supported format: XML with <urlset> or <sitemapindex>, an RSS or Atom feed, or a text file with one URL per line.";

export type SitemapReadResult =
  | { kind: "absent"; reason: string; incomplete?: true }
  // `result` is undefined when no conventional sitemap path answered 200 and
  // the sitemap was reached another way (e.g. through robots.txt).
  | { kind: "empty"; reason: string; result?: FetchResult | undefined }
  | { kind: "malformed"; reason: string; result?: FetchResult | undefined }
  | {
      kind: "readable";
      tree: SitemapTree;
      result?: FetchResult | undefined;
      defects: string[];
    };

const readResultCache = new WeakMap<object, Promise<SitemapReadResult>>();

/** The conventional sitemap file the orchestrator fetched, if it answered 200. */
function servedSitemapFile(ctx: SitemapContext): FetchResult | undefined {
  for (const path of FALLBACK_SITEMAP_PATHS) {
    const file = ctx.rootFiles[path];
    if (file && file.status === 200) return file;
  }
  return undefined;
}

/**
 * Perform a four-way read of the site's sitemap.
 *
 * Returns ABSENT when no sitemap file is served, EMPTY when a sitemap has no
 * entries, MALFORMED when a sitemap file exists in no supported format,
 * or READABLE with the parsed tree.
 *
 * Absent means absent. The verdict follows the walk, which read every file
 * robots.txt declared and probed the conventional paths, not one root file:
 * a site whose only sitemap is a broken `/sitemap-index.xml`, or a broken
 * file named in robots.txt, is told it is broken, not that it has none.
 */
export async function readSitemap(
  ctx: SitemapContext,
): Promise<SitemapReadResult> {
  const cached = readResultCache.get(cacheOwner(ctx));
  if (cached) return cached;

  const promise = withLogContext(
    { [LogField.Gatherer]: "sitemap" },
    async (): Promise<SitemapReadResult> => {
      const sitemapFile = servedSitemapFile(ctx);
      const tree = await siteSitemapTree(ctx);

      if (tree.entries.length === 0 && tree.childSitemaps.length === 0) {
        if (tree.readableFiles.length > 0) {
          return { kind: "empty", reason: NO_SITEMAP, result: sitemapFile };
        }
        if (tree.malformedFiles.length > 0) {
          return {
            kind: "malformed",
            reason: MALFORMED_SITEMAP,
            result: sitemapFile,
          };
        }
        return tree.truncated || tree.scopeIncomplete || tree.unavailable
          ? {
              kind: "absent",
              reason: tree.offSiteRoots
                ? `robots.txt declares a sitemap on another host (${tree.offSiteRoots[0]}). The scan stays on this site and did not read it.`
                : tree.truncated
                  ? "The sitemap walk reached its limit before establishing coverage of this site."
                  : tree.scopeIncomplete
                    ? "A shared sitemap index has unreadable children, so coverage of this site could not be established."
                    : "The sitemap location answered a refusal, a rate limit, a server error, a bot wall or no response, so whether a sitemap exists could not be established.",
              incomplete: true,
            }
          : { kind: "absent", reason: NO_SITEMAP };
      }

      const defects: string[] = [];
      if (tree.malformedLastmod > 0) {
        defects.push(
          `${tree.malformedLastmod} <lastmod> date(s) fail W3C Datetime shape.`,
        );
      }

      return { kind: "readable", tree, result: sitemapFile, defects };
    },
  );

  readResultCache.set(cacheOwner(ctx), promise);
  return promise;
}
