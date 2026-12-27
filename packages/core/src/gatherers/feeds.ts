import { onServingHost, siteHosts } from "#core/url-utils";
import { cacheOwner } from "./cache-owner";
import * as cheerio from "cheerio";
import type { AnyNode } from "domhandler";
import type { FetchOptions, FetchResult } from "#core/fetcher";
import { isSafeUrl } from "#core/fetcher";
import { linksWithRel } from "./structured-fields";
import { HttpMethod } from "#core/types";
import { LogField, withLogContext } from "#core/logger";
import { causeOfError, missingResponseCause } from "#core/probe-evidence";

/**
 * Feed discovery and parsing, once per scan.
 *
 * Four Wave C audits ask the same feed the same structural questions — what are
 * its entries, what does each one claim as its identity, when was it built, and
 * what does it link to. Written here so they cannot answer them differently,
 * and cached per scan so four audits cost one fetch.
 */

/** Feed media types, MIME parameters stripped. */
const FEED_TYPES = new Set([
  "application/rss+xml",
  "application/atom+xml",
  "application/feed+json",
  "application/rdf+xml",
]);

/** Paths a feed conventionally lives at when nothing advertises it. */
export const CONVENTIONAL_FEED_PATHS = [
  "/feed",
  "/feed.xml",
  "/rss.xml",
  "/atom.xml",
  "/index.xml",
];

/** Entries parsed per feed. The newest twenty is what every consumer reads. */
const MAX_ENTRIES = 50;

export interface FeedEntry {
  /** `atom:id`, RSS `<guid>` or JSON Feed `id`. Empty when the entry has none. */
  id: string;
  /** RSS `isPermaLink`, which defaults to true. Always false for Atom, whose id is an IRI. */
  idIsPermalink: boolean;
  /** Resolved absolute item link, empty when absent or unresolvable. */
  link: string;
  /** Epoch ms in UTC. `undefined` when absent, unparseable, or carrying no timezone. */
  updated: number | undefined;
  title: string;
  summaryPresent: boolean;
  /** `atom:content/@src`, empty when absent. */
  contentSrc: string;
  /** `atom:content/@type`, empty when absent. */
  contentType: string;
  /** How many `atom:id` elements the entry carried. RFC 4287 allows exactly one. */
  idCount: number;
  /** How many `atom:updated` elements the entry carried. */
  updatedCount: number;
}

export const FeedFormat = {
  Rss: "rss",
  Atom: "atom",
  Json: "json",
  Unknown: "unknown",
} as const;

export type FeedFormat = (typeof FeedFormat)[keyof typeof FeedFormat];

export interface FeedDocument {
  url: string;
  body?: string;
  /** Response `Content-Type`, parameters included. */
  contentType: string;
  /** What the document actually is, decided by its root element. */
  declaredType: FeedFormat;
  status: number;
  /** The fetch error when the request got no HTTP response, such as a held-back request. */
  error?: string;
  /** A byte-order mark or whitespace before the first element. Both break strict parsers. */
  bomOrLeadingSpace: boolean;
  parsed: boolean;
  /** `rel=self`, header first then document. Empty when absent. */
  selfLink: string;
  /** Every `rel=self` href exactly as declared, unresolved. WebSub allows exactly one. */
  selfLinksRaw: string[];
  /** `rel=hub`, header first then document. */
  hubLinks: string[];
  /** Every `rel=hub` href exactly as declared, unresolved. */
  hubLinksRaw: string[];
  /** Whether the self/hub links came from the response headers rather than the body. */
  linksFromHeader: boolean;
  /** `<lastBuildDate>` or feed-level `<updated>`, epoch ms. */
  lastBuild: number | undefined;
  entries: FeedEntry[];
}

/** The slice of CheckContext this gatherer needs, kept structural to avoid a cycle. */
interface FeedContext {
  fetch: (options: FetchOptions) => Promise<FetchResult>;
  baseUrl: string;
  targetUrl?: string;
  pages: Array<{
    url: string;
    headLinks: Array<{ rel: string; type: string; href: string }>;
  }>;
  rootFiles?: Record<string, FetchResult>;
}

/**
 * Fetch and parse one feed, at most once per scan.
 *
 * Keyed on the CheckContext object, so one scan shares its feeds and two scans
 * share nothing. `isSafeUrl`-gated because feed URLs are read out of
 * site-controlled markup.
 */
export function sharedFeed(
  ctx: FeedContext,
  url: string,
  opts: { signal?: AbortSignal } = {},
): Promise<FeedDocument | undefined> {
  const cache = cacheFor(ctx);
  let pending = cache.get(url);
  if (!pending) {
    pending = withLogContext({ [LogField.Gatherer]: "feeds" }, async () => {
      if (!(await isSafeUrl(url))) return undefined;
      const pathname = (() => {
        try {
          return new URL(url).pathname;
        } catch {
          return "";
        }
      })();
      const rootRes = ctx.rootFiles?.[pathname];
      if (rootRes && rootRes.status >= 200 && rootRes.status < 300) {
        return parseFeed(url, rootRes);
      }
      const result = await ctx.fetch({
        url,
        followRedirects: true,
        acceptHeader:
          "application/atom+xml, application/rss+xml, application/feed+json, */*",
        signal: opts.signal,
      });
      if (result.status >= 200 && result.status < 300) {
        return parseFeed(url, result);
      }
      if (rootRes) return parseFeed(url, rootRes);
      return parseFeed(url, result);
    });
    cache.set(url, pending);
  }
  return pending;
}

/**
 * A date in UTC, or `undefined` when it does not carry a timezone.
 *
 * A timezone-less timestamp cannot be compared against one that has a
 * timezone without guessing which offset the publisher meant, and every guess
 * is silently wrong for some readers. The freshness audit would rather have no
 * number than a number that is wrong by up to a day.
 */
export function parseFeedDate(raw: string): number | undefined {
  const value = raw.trim();
  if (value === "") return undefined;
  const isoWithZone =
    /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})$/i;
  const rfc822WithZone = /(GMT|UT|[A-Z]{3}|[+-]\d{4})$/;
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/;
  if (
    !isoWithZone.test(value) &&
    !rfc822WithZone.test(value) &&
    !dateOnly.test(value)
  ) {
    return undefined;
  }
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? undefined : parsed;
}

/** Resolve `href` against `base`, or return an empty string. */
function resolve(href: string, base: string): string {
  if (!href) return "";
  try {
    return new URL(href, base).toString();
  } catch {
    return "";
  }
}

/**
 * Every feed URL this site advertises, plus the conventional paths.
 *
 * Same host only: a `<link rel="alternate">` pointing at another origin is
 * someone else's feed, and auditing it would report their defects as this
 * site's.
 */
export function discoverFeedHeadUrls(ctx: FeedContext): string[] {
  const urls: string[] = [];
  const hosts = siteHosts(ctx);

  for (const page of ctx.pages) {
    for (const link of page.headLinks) {
      const rels = link.rel.toLowerCase().trim().split(/\s+/);
      if (!rels.includes("alternate")) continue;
      const type = link.type.split(";")[0]!.trim().toLowerCase();
      if (!FEED_TYPES.has(type) || !link.href) continue;
      const resolved = resolve(link.href, page.url);
      if (resolved) urls.push(onServingHost(ctx, resolved));
    }
  }

  const seen = new Set<string>();
  return urls.filter((url) => {
    if (url === "" || seen.has(url)) return false;
    try {
      if (!hosts.has(new URL(url).host)) return false;
    } catch {
      return false;
    }
    seen.add(url);
    return true;
  });
}

export function discoverFeedUrls(ctx: FeedContext): string[] {
  const head = discoverFeedHeadUrls(ctx);
  const conv = CONVENTIONAL_FEED_PATHS.map((path) =>
    resolve(path, ctx.baseUrl),
  ).filter(Boolean);
  const seen = new Set<string>();
  return [...head, ...conv].filter((url) => {
    if (seen.has(url)) return false;
    seen.add(url);
    return true;
  });
}

/** Read `rel=self` and `rel=hub` out of the response headers. */
function headerLinks(result: FetchResult): {
  self: string;
  hubs: string[];
  selfRaw: string[];
  hubsRaw: string[];
} {
  const header = result.headers["link"] ?? "";
  if (header === "") return { self: "", hubs: [], selfRaw: [], hubsRaw: [] };
  const selfRaw = linksWithRel(header, "self").map((entry) => entry.href);
  const hubsRaw = linksWithRel(header, "hub").map((entry) => entry.href);
  return {
    self: resolve(selfRaw[0] ?? "", result.url),
    hubs: hubsRaw.map((h) => resolve(h, result.url)),
    selfRaw,
    hubsRaw,
  };
}

/** Parse a JSON Feed document. */
function parseJsonFeed(url: string, result: FetchResult): FeedEntry[] {
  try {
    const doc = JSON.parse(result.body) as {
      items?: Array<Record<string, unknown>>;
    };
    return (doc.items ?? []).slice(0, MAX_ENTRIES).map((item) => ({
      id: typeof item["id"] === "string" ? item["id"] : "",
      idIsPermalink: false,
      link: typeof item["url"] === "string" ? resolve(item["url"], url) : "",
      updated: parseFeedDate(
        typeof item["date_modified"] === "string"
          ? item["date_modified"]
          : typeof item["date_published"] === "string"
            ? item["date_published"]
            : "",
      ),
      title: typeof item["title"] === "string" ? item["title"] : "",
      summaryPresent:
        typeof item["summary"] === "string" && item["summary"] !== "",
      contentSrc: "",
      contentType: "",
      idCount: typeof item["id"] === "string" ? 1 : 0,
      updatedCount:
        item["date_published"] === undefined &&
        item["date_modified"] === undefined
          ? 0
          : 1,
    }));
  } catch {
    return [];
  }
}

const ATOM_NS = "http://www.w3.org/2005/Atom";

/**
 * Whether an element is an Atom `link`: unprefixed, as in an Atom feed's
 * default namespace, or under any prefix bound to the Atom namespace, as RSS
 * 2.0 carries it (`<atom:link>`). A prefix bound elsewhere is another
 * vocabulary's element.
 */
function isAtomLink(el: AnyNode): boolean {
  const name = (el as { tagName?: string }).tagName ?? "";
  const colon = name.indexOf(":");
  if (colon === -1) return name.toLowerCase() === "link";
  if (name.slice(colon + 1).toLowerCase() !== "link") return false;
  const attr = `xmlns:${name.slice(0, colon)}`;
  for (
    let node: AnyNode | null = el;
    node;
    node = node.parent as AnyNode | null
  ) {
    const ns = (node as { attribs?: Record<string, string> }).attribs?.[attr];
    if (ns !== undefined) return ns === ATOM_NS;
  }
  return false;
}

/**
 * The hrefs of the feed-level links carrying `rel`: direct children of the
 * Atom `feed` or of the RSS `channel`. An entry's own links name the entry,
 * not the feed, so they are not read.
 */
function feedLinks($: cheerio.CheerioAPI, rel: string): string[] {
  return $("feed, channel")
    .first()
    .children()
    .toArray()
    .filter(
      (el) =>
        isAtomLink(el) &&
        ($(el).attr("rel") ?? "").toLowerCase().split(/\s+/).includes(rel),
    )
    .map((el) => $(el).attr("href") ?? "")
    .filter((href) => href !== "");
}

/** Parse an RSS, Atom or RDF document into the shape every audit reads. */
export function parseFeed(url: string, result: FetchResult): FeedDocument {
  const body = result.body ?? "";
  const bomOrLeadingSpace = /^[﻿\s]/.test(body) && body.trim() !== "";
  const header = headerLinks(result);
  const base: FeedDocument = {
    url,
    body,
    contentType: result.headers["content-type"] ?? result.contentType ?? "",
    declaredType: FeedFormat.Unknown,
    status: result.status,
    ...(result.error !== undefined && { error: result.error }),
    bomOrLeadingSpace,
    parsed: false,
    selfLink: header.self,
    selfLinksRaw: header.selfRaw,
    hubLinks: header.hubs,
    hubLinksRaw: header.hubsRaw,
    linksFromHeader: header.self !== "" || header.hubs.length > 0,
    lastBuild: undefined,
    entries: [],
  };

  const trimmed = body.trim();
  if (trimmed === "") return base;

  if (trimmed.startsWith("{")) {
    const entries = parseJsonFeed(url, result);
    return {
      ...base,
      declaredType: FeedFormat.Json,
      parsed: entries.length > 0,
      entries,
    };
  }

  const $ = cheerio.load(trimmed, { xmlMode: true });
  const isAtom = $("feed").length > 0;
  const isRss =
    $("rss").length > 0 || $("rdf\\:RDF").length > 0 || $("channel").length > 0;
  if (!isAtom && !isRss) return base;

  // Header links win: WebSub gives the response headers discovery precedence,
  // and the document is read only when the headers carried nothing.
  if (base.selfLinksRaw.length === 0) {
    base.selfLinksRaw = feedLinks($, "self");
    base.selfLink = resolve(base.selfLinksRaw[0] ?? "", url);
  }
  if (base.hubLinksRaw.length === 0) {
    base.hubLinksRaw = feedLinks($, "hub");
    base.hubLinks = base.hubLinksRaw
      .map((href) => resolve(href, url))
      .filter((href) => href !== "");
  }

  if (isAtom) {
    const entries = $("entry")
      .toArray()
      .slice(0, MAX_ENTRIES)
      .map((el): FeedEntry => {
        const $entry = $(el);
        const content = $entry.children("content").first();
        const links = $entry.children("link").toArray();
        const alternate =
          links.find(
            (l) => ($(l).attr("rel") ?? "alternate") === "alternate",
          ) ?? links[0];
        return {
          id: $entry.children("id").first().text().trim(),
          idIsPermalink: false,
          link: resolve(
            alternate ? ($(alternate).attr("href") ?? "") : "",
            url,
          ),
          updated: parseFeedDate(
            $entry.children("updated").first().text() ||
              $entry.children("published").first().text(),
          ),
          title: $entry.children("title").first().text().trim(),
          summaryPresent: $entry.children("summary").first().length > 0,
          contentSrc: content.attr("src") ?? "",
          contentType: content.attr("type") ?? "",
          idCount: $entry.children("id").length,
          updatedCount: $entry.children("updated").length,
        };
      });
    return {
      ...base,
      declaredType: FeedFormat.Atom,
      parsed: true,
      lastBuild: parseFeedDate($("feed > updated").first().text()),
      entries,
    };
  }

  const entries = $("item")
    .toArray()
    .slice(0, MAX_ENTRIES)
    .map((el): FeedEntry => {
      const $item = $(el);
      const guid = $item.children("guid").first();
      const guidText = guid.text().trim();
      return {
        id: guidText,
        // RSS says isPermaLink defaults to true, which is why a guid that is not
        // a URL is a conformance defect rather than a style choice.
        idIsPermalink:
          guidText !== "" && (guid.attr("isPermaLink") ?? "true") !== "false",
        link: resolve($item.children("link").first().text().trim(), url),
        updated: parseFeedDate($item.children("pubDate").first().text()),
        title: $item.children("title").first().text().trim(),
        summaryPresent: $item.children("description").first().length > 0,
        contentSrc: "",
        contentType: "",
        idCount: $item.children("guid").length,
        updatedCount: $item.children("pubDate").length,
      };
    });

  return {
    ...base,
    declaredType: FeedFormat.Rss,
    parsed: true,
    lastBuild: parseFeedDate(
      $("channel > lastBuildDate").first().text() ||
        $("channel > pubDate").first().text(),
    ),
    entries,
  };
}

const feedCache = new WeakMap<
  object,
  Map<string, Promise<FeedDocument | undefined>>
>();

function cacheFor(ctx: object): Map<string, Promise<FeedDocument | undefined>> {
  let cache = feedCache.get(cacheOwner(ctx));
  if (!cache) {
    cache = new Map();
    feedCache.set(cacheOwner(ctx), cache);
  }
  return cache;
}

/** Every discoverable feed that fetched and parsed, newest-entry data included. */
export async function sharedFeeds(
  ctx: FeedContext,
  opts: { signal?: AbortSignal; max?: number } = {},
): Promise<FeedDocument[]> {
  const headUrls = discoverFeedUrls(ctx);
  const docs: FeedDocument[] = [];
  for (const url of headUrls.slice(0, opts.max ?? 4)) {
    const doc = await sharedFeed(ctx, url, opts);
    if (doc && doc.status >= 200 && doc.status < 300 && doc.parsed)
      docs.push(doc);
  }
  if (docs.length === 0) {
    for (const path of CONVENTIONAL_FEED_PATHS) {
      const url = resolve(path, ctx.baseUrl);
      if (!url) continue;
      const doc = await sharedFeed(ctx, url, opts);
      if (doc && doc.status >= 200 && doc.status < 300 && doc.parsed) {
        docs.push(doc);
        break;
      }
    }
  }
  return docs;
}

/**
 * The feed URLs {@link sharedFeeds} tried that got no HTTP response, each with
 * its cause. Read after `sharedFeeds` found nothing: an empty list means every
 * candidate answered, so the absence was observed rather than assumed.
 */
export async function unansweredFeedUrls(
  ctx: FeedContext,
  opts: { max?: number } = {},
): Promise<Array<{ url: string; cause: string }>> {
  const candidates = [
    ...discoverFeedUrls(ctx).slice(0, opts.max ?? 4),
    ...CONVENTIONAL_FEED_PATHS.map((path) => resolve(path, ctx.baseUrl)),
  ].filter(Boolean);
  const out: Array<{ url: string; cause: string }> = [];
  for (const url of new Set(candidates)) {
    const doc = await sharedFeed(ctx, url);
    if (doc && doc.status >= 100 && doc.status <= 599) continue;
    out.push({
      url,
      cause: doc ? causeOfError(doc.error) : missingResponseCause(undefined),
    });
  }
  return out;
}

const canonicalCheckCache = new WeakMap<
  object,
  Map<string, Promise<FetchResult | undefined>>
>();

export function sharedCanonicalCheck(
  ctx: FeedContext,
  url: string,
): Promise<FetchResult | undefined> {
  let cache = canonicalCheckCache.get(cacheOwner(ctx));
  if (!cache) {
    cache = new Map();
    canonicalCheckCache.set(cacheOwner(ctx), cache);
  }
  let hit = cache.get(url);
  if (!hit) {
    hit = withLogContext({ [LogField.Gatherer]: "feeds" }, async () => {
      if (!(await isSafeUrl(url))) return undefined;
      try {
        return await ctx.fetch({ url, followRedirects: true });
      } catch {
        return undefined;
      }
    });
    cache.set(url, hit);
  }
  return hit;
}

const hubHeadCache = new WeakMap<
  object,
  Map<string, Promise<FetchResult | undefined>>
>();

export function probeHubHead(
  ctx: FeedContext,
  url: string,
): Promise<FetchResult | undefined> {
  let cache = hubHeadCache.get(cacheOwner(ctx));
  if (!cache) {
    cache = new Map();
    hubHeadCache.set(cacheOwner(ctx), cache);
  }
  let hit = cache.get(url);
  if (!hit) {
    hit = withLogContext({ [LogField.Gatherer]: "feeds" }, async () => {
      if (!(await isSafeUrl(url))) return undefined;
      try {
        return await ctx.fetch({
          url,
          method: HttpMethod.Head,
          followRedirects: true,
        });
      } catch {
        return undefined;
      }
    });
    cache.set(url, hit);
  }
  return hit;
}
