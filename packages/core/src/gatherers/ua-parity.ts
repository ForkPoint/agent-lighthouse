import { deflateRawSync, inflateRawSync } from "node:zlib";
import { cacheOwner } from "./cache-owner";
import type { FetchOptions, FetchResult } from "#core/fetcher";
import { isSafeUrl } from "#core/fetcher";
import { LogField, logger, withLogContext } from "#core/logger";

const log = logger.child({ [LogField.Component]: "ua-parity" });
import { getMainContentText } from "#core/parser";
import { DomWorkLimitError, parseBoundedHtml } from "#core/dom-work";
import { BOT_REGISTRY } from "#core/bot-registry";
import { BASELINE_UA } from "#core/constants";

/**
 * The AI crawler User-Agent strings the UA-parity audits send, read from the
 * bot registry (`packages/core/src/bot-registry.ts`): every documented row
 * with a probe string, in registry order.
 *
 * The OpenAI, Perplexity and Mistral strings are the vendors' own (verified
 * 2026-10-19). OpenAI labels the GPTBot and OAI-SearchBot strings "Example"
 * and says the version number may change.
 *
 * The ClaudeBot and Claude-User strings are observed, not vendor-documented:
 * Anthropic's crawler page names the bots and their robots.txt tokens but
 * publishes no User-Agent string. `observed` marks them, and each consuming
 * dossier records this under `## Implementation deviations`.
 *
 * A row gets no probe when the vendor publishes no literal string: a token
 * with no request of its own (Google-Extended), a version placeholder
 * (Amzn-User's `Chrome/W.X.Y.Z`), or a string the vendor only says logs "will
 * be similar to" (Meta). Googlebot and Bingbot are never probed: Cloudflare
 * ships managed rules that flag their UA from an unverified source.
 */
export const AI_CRAWLER_UAS: ReadonlyArray<{
  token: string;
  ua: string;
  label: string;
  observed: boolean;
}> = BOT_REGISTRY.flatMap((bot) =>
  bot.documented && bot.probe
    ? [
        {
          token: bot.token.toLowerCase(),
          label: bot.token,
          ua: bot.probe.ua,
          observed: bot.probe.observed,
        },
      ]
    : [],
);

/** The control half of every pair; defined beside the scanner's own UA. */
export { BASELINE_UA };

/**
 * How a site answered a crawler UA, relative to the same request as a browser.
 *
 * The classes are deliberately distinct rather than one "blocked" verdict:
 * a Cloudflare interstitial, a pay-per-crawl price, a proof-of-work wall and a
 * rate limit each need a different remedy from the operator, and an opaque 403
 * may even be correct impersonation defence.
 */
export const BlockClass = {
  Ok: "ok",
  CfChallenge: "cf-challenge",
  PayPerCrawl: "pay-per-crawl",
  AnubisPow: "anubis-pow",
  RateLimited: "rate-limited",
  Opaque403: "opaque-403",
  SoftBlock: "soft-block",
  TransportError: "transport-error",
} as const;

export type BlockClass = (typeof BlockClass)[keyof typeof BlockClass];

export interface UaProbe {
  url: string;
  token: string;
  baselineStatus: number;
  probeStatus: number;
  blockClass: BlockClass;
  /** Probe main-content length over baseline main-content length. */
  textRatio: number;
  /** The shortest decisive fact — a header line, a status, a body marker. */
  evidence: string;
  /** Main-content text of each side, kept so a caller can diff them word by word. */
  baselineText: string;
  probeText: string;
  /** The raw baseline body, so a caller can resolve declared markup against the DOM a browser got. */
  baselineBody: string;
  /** The raw probe body, so a caller can look for challenge fingerprints the classifier does not model. */
  probeBody: string;
  /** Baseline response headers, so a caller can read a price or a payment challenge. */
  baselineHeaders: Record<string, string>;
  /** Probe response headers, for the same reason. */
  probeHeaders: Record<string, string>;
}

/** Below this share of the baseline's text, a 200 is a block wearing a 200. */
export const SOFT_BLOCK_RATIO = 0.4;

/** Anubis serves this script path and this phrase on its interstitial. */
const ANUBIS_MARKERS = [
  "/.within.website/x/cmd/anubis/",
  "Protected by Anubis",
];

/**
 * Body markers left by the common bot-challenge products: Cloudflare's
 * interstitial, Imperva, PerimeterX and Akamai. Akamai and Imperva also inject
 * their script paths into ordinary pages, so a marker counts only where the
 * browser response does not carry it too; see `challengeMarker`.
 */
const CHALLENGE_BODY_MARKERS = [
  "Just a moment...",
  "cf-chl-",
  "__cf_chl",
  "_Incapsula_",
  "px-captcha",
  "/akam/",
];

/**
 * The first bot-challenge marker in `body` that `baselineBody` does not carry,
 * or undefined. A marker the browser got as well is part of the site's normal
 * page, not a challenge served in its place.
 */
export function challengeMarker(
  body: string,
  baselineBody: string,
): string | undefined {
  return CHALLENGE_BODY_MARKERS.find(
    (marker) => body.includes(marker) && !baselineBody.includes(marker),
  );
}

/**
 * The challenge a probe was answered with, described for a finding, or
 * undefined when the probe got no challenge.
 *
 * One reading for every UA-parity audit: a Cloudflare challenge header, an
 * Anubis proof-of-work page (served with HTTP 200 by default), or a challenge
 * marker the browser response does not carry. A challenge is a refusal an edge
 * can give an unverified request while it admits the verified bot.
 */
export function probeChallenge(probe: UaProbe): string | undefined {
  if (probe.blockClass === BlockClass.CfChallenge) {
    return `Cloudflare challenge (${probe.evidence})`;
  }
  if (probe.blockClass === BlockClass.AnubisPow) {
    return `proof-of-work wall (${probe.evidence})`;
  }
  const marker = challengeMarker(probe.probeBody, probe.baselineBody);
  return marker
    ? `challenge page (HTTP ${probe.probeStatus}, body contains "${marker}")`
    : undefined;
}

/**
 * The same challenge reading as `probeChallenge`, for a raw response such as
 * the control arm's: a `cf-mitigated` challenge header, an Anubis page, or a
 * challenge marker that `baselineBody` does not carry.
 */
export function responseChallenge(
  result: FetchResult,
  baselineBody: string,
): string | undefined {
  const cfMitigated = result.headers["cf-mitigated"];
  if (cfMitigated && cfMitigated.toLowerCase().includes("challenge")) {
    return `Cloudflare challenge (cf-mitigated: ${cfMitigated})`;
  }
  const anubis = ANUBIS_MARKERS.find((m) => result.body.includes(m));
  if (anubis) return `proof-of-work wall (body contains "${anubis}")`;
  const marker = challengeMarker(result.body, baselineBody);
  return marker
    ? `challenge page (HTTP ${result.status}, body contains "${marker}")`
    : undefined;
}

function mainText(body: string): string {
  if (!body.trim()) return "";
  return getMainContentText(parseBoundedHtml(body));
}

/**
 * Compare one crawler-UA response against the browser baseline for the same URL.
 *
 * A non-2xx baseline yields `ok` for every probe: the scanner could not read the
 * page either, so nothing observed is bot-specific and reporting it would be a
 * finding about our own fetch.
 */
export function classifyResponse(
  baseline: FetchResult,
  probe: FetchResult,
): {
  blockClass: BlockClass;
  textRatio: number;
  evidence: string;
  baselineText: string;
  probeText: string;
  baselineBody: string;
  probeBody: string;
  baselineHeaders: Record<string, string>;
  probeHeaders: Record<string, string>;
} {
  const baselineOk = baseline.status >= 200 && baseline.status < 300;
  if (!baselineOk) {
    return {
      blockClass: BlockClass.Ok,
      textRatio: 1,
      evidence: "baseline blocked; nothing bot-specific to report",
      baselineText: "",
      probeText: "",
      baselineBody: baseline.body,
      probeBody: probe.body,
      baselineHeaders: baseline.headers,
      probeHeaders: probe.headers,
    };
  }

  // Header and status verdicts need no DOM. A body over the DOM work limits
  // must not discard them, so its limit error waits for the text comparison.
  let limitError: DomWorkLimitError | undefined;
  const boundedText = (body: string): string => {
    try {
      return mainText(body);
    } catch (error) {
      if (!(error instanceof DomWorkLimitError)) throw error;
      limitError ??= error;
      return "";
    }
  };
  const baselineText = boundedText(baseline.body);
  const probeText = boundedText(probe.body);
  // No baseline text means no denominator; a ratio of 1 says "no shortfall
  // measured" rather than inventing a division by zero.
  const textRatio =
    limitError || baselineText.length === 0
      ? 1
      : probeText.length / baselineText.length;
  const done = (blockClass: BlockClass, evidence: string) => ({
    blockClass,
    textRatio,
    evidence,
    baselineText,
    probeText,
    baselineBody: baseline.body,
    probeBody: probe.body,
    baselineHeaders: baseline.headers,
    probeHeaders: probe.headers,
  });

  const cfMitigated = probe.headers["cf-mitigated"];
  if (cfMitigated && cfMitigated.toLowerCase().includes("challenge")) {
    return done(BlockClass.CfChallenge, `cf-mitigated: ${cfMitigated}`);
  }
  if (probe.status === 402 && probe.headers["crawler-price"] !== undefined) {
    return done(
      BlockClass.PayPerCrawl,
      `402 with crawler-price: ${probe.headers["crawler-price"]}`,
    );
  }
  const marker = ANUBIS_MARKERS.find((m) => probe.body.includes(m));
  if (marker) return done(BlockClass.AnubisPow, `body contains "${marker}"`);
  if (probe.status === 429) return done(BlockClass.RateLimited, "HTTP 429");
  if (probe.status === 403)
    return done(BlockClass.Opaque403, "HTTP 403 with no challenge header");
  if (probe.error || probe.status === 0) {
    return done(BlockClass.TransportError, probe.error ?? "no response");
  }
  if (probe.status === 200 && limitError) throw limitError;
  if (probe.status === 200 && textRatio < SOFT_BLOCK_RATIO) {
    return done(
      BlockClass.SoftBlock,
      `HTTP 200 with ${Math.round(textRatio * 100)}% of the baseline main-content text`,
    );
  }
  return done(BlockClass.Ok, `HTTP ${probe.status}`);
}

/** A local DOM limit excludes only this comparison, not other probe results. */
function classifyWithinLimits(baseline: FetchResult, probe: FetchResult) {
  try {
    return classifyResponse(baseline, probe);
  } catch (error) {
    if (!(error instanceof DomWorkLimitError)) throw error;
    return undefined;
  }
}

/**
 * A baseline with no HTTP answer: a refused or timed-out connection, a DNS or
 * TLS failure. `classifyResponse` reports any crawler probe against it as
 * "baseline blocked", so the probes cost a request each and change nothing.
 * On a host that never accepts a connection, each one waits out the connect
 * timeout in turn, and a few such sitemap URLs exhaust the scan budget.
 */
function unanswered(baseline: FetchResult): boolean {
  if (baseline.status !== 0) return false;
  log.debug(
    { [LogField.Url]: baseline.url, [LogField.Error]: baseline.error },
    "Baseline got no answer; crawler probes skipped",
  );
  return true;
}

/**
 * Fetch each URL once as a browser, then once per crawler token, and classify
 * the difference. A URL whose baseline got no HTTP answer is not probed.
 *
 * The baseline is fetched once per URL and reused across tokens, so an
 * eight-token sweep costs nine requests per URL rather than sixteen. URLs are `isSafeUrl`-
 * gated because callers pass in addresses read out of site-controlled content.
 */
export async function probeUaParity(
  fetch: (options: FetchOptions) => Promise<FetchResult>,
  urls: string[],
  tokens: string[],
  opts: { signal?: AbortSignal } = {},
): Promise<UaProbe[]> {
  const agents = tokens
    .map((token) => AI_CRAWLER_UAS.find((u) => u.token === token.toLowerCase()))
    .filter((u): u is (typeof AI_CRAWLER_UAS)[number] => u !== undefined);
  if (agents.length === 0) return [];

  const probes: UaProbe[] = [];
  for (const url of urls) {
    if (!(await isSafeUrl(url))) continue;
    const baseline = await fetch({
      url,
      userAgent: BASELINE_UA,
      followRedirects: true,
      signal: opts.signal,
    });
    if (unanswered(baseline)) continue;
    for (const agent of agents) {
      const probe = await fetch({
        url,
        userAgent: agent.ua,
        followRedirects: true,
        signal: opts.signal,
      });
      const verdict = classifyWithinLimits(baseline, probe);
      if (!verdict) continue;
      probes.push({
        url,
        token: agent.token,
        baselineStatus: baseline.status,
        probeStatus: probe.status,
        ...verdict,
      });
    }
  }
  return probes;
}

/** The slice of CheckContext this gatherer needs, kept structural to avoid a cycle. */
interface ProbeContext {
  fetch: (options: FetchOptions) => Promise<FetchResult>;
}

interface ProbeCache {
  baselines: Map<string, Promise<FetchResult | undefined>>;
  probes: Map<string, Promise<UaProbe | undefined>>;
  controls: Map<string, Promise<FetchResult | undefined>>;
  /** Second answers to a request already sent once, keyed by UA and URL. */
  repeats: Map<string, Promise<FetchResult | undefined>>;
  /** Responses an audit needed the body of, keyed by UA and URL. */
  raw: Map<string, Promise<FetchResult | undefined>>;
}

const probeCache = new WeakMap<object, ProbeCache>();

/** Bodies of at least this many characters are cached compressed. */
const PACK_MIN_CHARS = 64 * 1024;

/** A packed response: its fields without the body, and the body reader. */
const packed = new WeakMap<
  FetchResult,
  { rest: Omit<FetchResult, "body">; read: () => string }
>();

/**
 * `result` with its body held compressed and inflated on each read.
 *
 * One scan caches a response per crawler UA and URL for its whole life, and
 * most of them repeat the same page. A 4 MB homepage probed by eighteen UAs
 * on four URLs otherwise holds about 300 MB of heap per scan. HTML compresses
 * to about a tenth, and few readers ask for a probe body again.
 */
function packBody(result: FetchResult): FetchResult {
  if (result.body.length < PACK_MIN_CHARS) return result;
  const bytes = deflateRawSync(result.body, { level: 1 });
  const { body: _body, ...rest } = result;
  const read = () => inflateRawSync(bytes).toString();
  const out = Object.defineProperty({ ...rest }, "body", {
    get: read,
    enumerable: true,
  }) as FetchResult;
  packed.set(out, { rest, read });
  return out;
}

/** `result` with a plain body string, inflated once. */
function unpackBody(result: FetchResult): FetchResult {
  const entry = packed.get(result);
  return entry ? { ...entry.rest, body: entry.read() } : result;
}

function cacheFor(ctx: object): ProbeCache {
  let cache = probeCache.get(cacheOwner(ctx));
  if (!cache) {
    cache = {
      baselines: new Map(),
      probes: new Map(),
      controls: new Map(),
      repeats: new Map(),
      raw: new Map(),
    };
    probeCache.set(cacheOwner(ctx), cache);
  }
  return cache;
}

/**
 * `probeUaParity`, with every request memoised for the life of one scan.
 *
 * Three audits probe overlapping URL sets with the same crawler UAs, and each
 * pair costs a real request to a live origin. Keyed on the CheckContext object,
 * so one scan shares its probes and two scans share nothing.
 */
export async function sharedUaProbes(
  ctx: ProbeContext,
  urls: string[],
  tokens: string[],
  opts: { signal?: AbortSignal } = {},
): Promise<UaProbe[]> {
  const agents = tokens
    .map((token) => AI_CRAWLER_UAS.find((u) => u.token === token.toLowerCase()))
    .filter((u): u is (typeof AI_CRAWLER_UAS)[number] => u !== undefined);
  if (agents.length === 0) return [];

  const cache = cacheFor(ctx);
  const out: UaProbe[] = [];

  for (const url of urls) {
    let baseline = cache.baselines.get(url);
    if (!baseline) {
      baseline = withLogContext(
        { [LogField.Gatherer]: "ua-parity" },
        async () => {
          if (!(await isSafeUrl(url))) return undefined;
          return ctx.fetch({
            url,
            userAgent: BASELINE_UA,
            followRedirects: true,
            signal: opts.signal,
          });
        },
      );
      cache.baselines.set(url, baseline);
    }
    const baselineResult = await baseline;
    if (!baselineResult || unanswered(baselineResult)) continue;

    for (const agent of agents) {
      const key = `${agent.token}|${url}`;
      let pending = cache.probes.get(key);
      if (!pending) {
        pending = withLogContext(
          { [LogField.Gatherer]: "ua-parity" },
          async () => {
            const probe = await sharedUaFetch(ctx, url, agent.ua, opts);
            if (!probe) return undefined;
            const verdict = classifyWithinLimits(
              baselineResult,
              unpackBody(probe),
            );
            if (!verdict) return undefined;
            const entry: UaProbe = {
              url,
              token: agent.token,
              baselineStatus: baselineResult.status,
              probeStatus: probe.status,
              ...verdict,
            };
            // Keep the compressed copy, not the string classification read.
            const read = packed.get(probe)?.read;
            if (read)
              Object.defineProperty(entry, "probeBody", {
                get: read,
                enumerable: true,
              });
            return entry;
          },
        );
        cache.probes.set(key, pending);
      }
      const probe = await pending;
      if (probe) out.push(probe);
    }
  }
  return out;
}

/**
 * A bot UA no site has ever heard of. The control arm of a divergence test.
 *
 * A site that serves an unknown bot the same reduced page it serves GPTBot is
 * running bot management, not AI-crawler branching, and the difference decides
 * whether a divergence is a finding at all. Honest about who is asking: the
 * point is to be unrecognised, not to be disguised.
 */
export const CONTROL_UA =
  "Mozilla/5.0 (compatible; AgentLighthouseControl/1.0; +https://github.com/ForkPoint/agent-lighthouse)";

/**
 * Fetch one URL as the unrecognised control bot, at most once per scan.
 *
 * Shares the per-CheckContext cache with `sharedUaProbes`, so an audit that
 * needs the control arm costs one extra request per URL for the whole scan.
 */
export function sharedControlProbe(
  ctx: ProbeContext,
  url: string,
  opts: { signal?: AbortSignal } = {},
): Promise<FetchResult | undefined> {
  const cache = cacheFor(ctx);
  let pending = cache.controls.get(url);
  if (!pending) {
    pending = withLogContext({ [LogField.Gatherer]: "ua-parity" }, async () => {
      if (!(await isSafeUrl(url))) return undefined;
      return packBody(
        await ctx.fetch({
          url,
          userAgent: CONTROL_UA,
          followRedirects: true,
          signal: opts.signal,
        }),
      );
    });
    cache.controls.set(url, pending);
  }
  return pending;
}

/**
 * A second answer to a request this scan already sent, at most once per UA and
 * URL. It never reads the first answer from a cache: the point is to tell a
 * difference that comes back every time from one that a cache refresh, a
 * session id or a random pick put into a single response.
 */
export function sharedRepeatFetch(
  ctx: ProbeContext,
  url: string,
  userAgent: string,
): Promise<FetchResult | undefined> {
  const cache = cacheFor(ctx);
  const key = `${userAgent}|${url}`;
  let pending = cache.repeats.get(key);
  if (!pending) {
    pending = withLogContext({ [LogField.Gatherer]: "ua-parity" }, async () => {
      if (!(await isSafeUrl(url))) return undefined;
      return packBody(
        await ctx.fetch({ url, userAgent, followRedirects: true }),
      );
    });
    cache.repeats.set(key, pending);
  }
  return pending;
}

/**
 * One URL under one user agent, at most once per scan, body included.
 *
 * Raw readers and `sharedUaProbes` share the same response, including its body.
 * Parity classification keeps a separate derived-result cache. Browser-UA
 * requests also share the baseline cache, regardless of which caller runs first.
 * The first caller supplies the request signal, as with the baseline cache;
 * audit callers use the scan-bound fetcher for cancellation. Responses remain
 * available for the scan lifetime, including bodies classification cannot read.
 * Crawler-UA bodies are held compressed and inflated on each read.
 */
export function sharedUaFetch(
  ctx: ProbeContext,
  url: string,
  userAgent: string,
  opts: { signal?: AbortSignal } = {},
): Promise<FetchResult | undefined> {
  const cache = cacheFor(ctx);
  const baseline = userAgent === BASELINE_UA;
  const map = baseline ? cache.baselines : cache.raw;
  const key = baseline ? url : `${userAgent}|${url}`;

  let pending = map.get(key);
  if (!pending) {
    pending = withLogContext({ [LogField.Gatherer]: "ua-parity" }, async () => {
      if (!(await isSafeUrl(url))) return undefined;
      const result = await ctx.fetch({
        url,
        userAgent,
        followRedirects: true,
        signal: opts.signal,
      });
      // The baseline is read by every comparison, so it stays a plain string.
      return baseline ? result : packBody(result);
    });
    map.set(key, pending);
  }
  return pending;
}

/** Display the registered crawler label, falling back to the token. */
export function crawlerLabel(token: string): string {
  return AI_CRAWLER_UAS.find((agent) => agent.token === token)?.label ?? token;
}

/** Use the root when a probe URL has no parseable path. */
export function probePath(url: string): string {
  try {
    return new URL(url).pathname;
  } catch {
    return "/";
  }
}
