// ── URL Utilities ─────────────────────────────────────────────

export function normalizeUrl(input: string): string {
  let raw = input.trim();
  if (!/^https?:\/\//i.test(raw)) {
    raw = `https://${raw}`;
  }

  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error(`Invalid URL: ${input}`);
  }
  parsed.hostname = parsed.hostname.toLowerCase();

  let result = parsed.toString();
  if (result.endsWith("/") && parsed.pathname === "/") {
    result = result.slice(0, -1);
  }

  return result;
}

export function joinUrl(base: string, path: string): string {
  const normalizedBase = base.endsWith("/") ? base.slice(0, -1) : base;
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  return `${normalizedBase}${normalizedPath}`;
}

export function extractDomain(url: string): string {
  try {
    const parsed = new URL(url);
    return parsed.hostname;
  } catch {
    throw new Error(`Invalid URL: ${url}`);
  }
}

const PRIVATE_IPv4_PATTERNS = [
  /^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/,
  /^172\.(1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}$/,
  /^192\.168\.\d{1,3}\.\d{1,3}$/,
  /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/,
  /^169\.254\.\d{1,3}\.\d{1,3}$/,
  /^0\.0\.0\.0$/,
];

function mappedIpv4(ip: string): string | undefined {
  const prefix = /^(?:::ffff:|(?:0{1,4}:){5}ffff:)/i;
  const suffix = ip.replace(prefix, "");
  if (suffix === ip) return undefined;

  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(suffix)) return suffix;

  const [, highHex, lowHex] =
    suffix.match(/^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i) ?? [];
  if (highHex === undefined || lowHex === undefined) return undefined;

  const high = Number.parseInt(highHex, 16);
  const low = Number.parseInt(lowHex, 16);
  return `${high >> 8}.${high & 0xff}.${low >> 8}.${low & 0xff}`;
}

export function isPrivateIp(ip: string): boolean {
  const trimmed = ip.trim();
  if (trimmed === "::" || trimmed === "::1") return true;
  if (/^f[cd][0-9a-f]{2}:/i.test(trimmed)) return true;
  if (/^fe[89ab][0-9a-f]:/i.test(trimmed)) return true;

  const candidate = mappedIpv4(trimmed) ?? trimmed;

  return PRIVATE_IPv4_PATTERNS.some((re) => re.test(candidate));
}

export { isSafeUrl } from "./fetcher";

// A backwards scan stays linear even for long interior runs of slashes.
export function stripTrailingSlashes(value: string): string {
  let end = value.length;
  while (end > 0 && value[end - 1] === "/") end--;
  return value.slice(0, end);
}

/** Audit comparison only. Ignore www, query, fragment, case and trailing slashes. Never use as a fetch identity or security boundary. */
export function destinationKey(url: URL): string {
  const host = url.hostname.toLowerCase().replace(/^www\./, "");
  const path = stripTrailingSlashes(url.pathname).toLowerCase();
  return `${host}${path}`;
}

/** Treat subdomains and the www alias as the same site for link analysis only. */
export function isSameSite(url: URL, domain: string): boolean {
  const host = url.hostname.toLowerCase().replace(/^www\./, "");
  const site = domain.toLowerCase().replace(/^www\./, "");
  return host === site || host.endsWith(`.${site}`);
}

/**
 * Is this URL the site's homepage? The scanned URL's own origin counts beside
 * `baseUrl`: they differ when a bare domain redirects every path to the
 * homepage of the host that serves the site.
 */
export function isSiteHome(
  ctx: { baseUrl: string; targetUrl?: string },
  url: string,
): boolean {
  const bare = (value: string) => value.replace(/\/$/, "");
  return (
    bare(url) === bare(ctx.baseUrl) ||
    (ctx.targetUrl !== undefined &&
      URL.canParse(ctx.targetUrl) &&
      bare(url) === new URL(ctx.targetUrl).origin)
  );
}

/**
 * The same URL on the host that serves the site, when it names the host that
 * only redirects there. That host drops the path, so the URL would answer with
 * the homepage.
 */
export function onServingHost(
  ctx: { baseUrl: string; targetUrl?: string },
  url: string,
): string {
  if (ctx.targetUrl === undefined || !URL.canParse(url)) return url;
  if (!URL.canParse(ctx.targetUrl) || !URL.canParse(ctx.baseUrl)) return url;
  const parsed = new URL(url);
  const serving = new URL(ctx.baseUrl);
  if (
    parsed.host !== new URL(ctx.targetUrl).host ||
    parsed.host === serving.host
  )
    return url;
  return new URL(`${parsed.pathname}${parsed.search}`, serving).href;
}

/** The hosts that are this site's own: where it is served, and as scanned. */
export function siteHosts(ctx: {
  baseUrl: string;
  targetUrl?: string;
}): Set<string> {
  return new Set(
    [ctx.baseUrl, ctx.targetUrl]
      .filter((url): url is string => url !== undefined && URL.canParse(url))
      .map((url) => new URL(url).host),
  );
}
