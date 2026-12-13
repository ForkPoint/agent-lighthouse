import { SCANNER_USER_AGENT } from "#core/constants";
import type { FetchResult } from "#core/fetcher";
import { ExpectedKind, isRealFile } from "./fetch-classify";
import { isPathAllowed, parseRobots } from "./robots";

const SCANNER_TOKEN = SCANNER_USER_AGENT.split("/")[0]!;

function isRobotsResponseForOrigin(
  robots: FetchResult,
  origin: string,
): boolean {
  const isRobotsUrl = (raw: string) => {
    const url = URL.parse(raw);
    return url?.origin === origin && url.pathname === "/robots.txt";
  };
  return isRobotsUrl(robots.url) || isRobotsUrl(robots.finalUrl);
}

export function scannerPath(path: string): string | undefined {
  // Compare both the literal request path and unreserved percent-escapes.
  // Encoded separators can be rewritten as a different path by servers.
  if (/%(?:2f|5c)/i.test(path)) return undefined;
  return path.replace(/%[\da-f]{2}/gi, (escaped) => {
    const character = String.fromCharCode(
      Number.parseInt(escaped.slice(1), 16),
    );
    return /^[\w.~-]$/.test(character) ? character : escaped;
  });
}

/** An absent file permits probes. An unread file or a different origin does not. */
export function scannerPermission(file: FetchResult | undefined) {
  if (!file || file.error) return undefined;
  const absent = file.status === 404 || file.status === 410;
  if (!absent && !isRealFile(file, ExpectedKind.Text)) return undefined;
  const groups = absent ? [] : parseRobots(file.body);
  return (url: URL): boolean => {
    if (
      url.username ||
      url.password ||
      !isRobotsResponseForOrigin(file, url.origin)
    )
      return false;
    const path = scannerPath(url.pathname);
    if (path === undefined) return false;
    const targets = new Set([url.pathname, path]);
    if (url.search) {
      targets.add(url.pathname + url.search);
      targets.add(path + url.search);
    }
    for (const target of targets) {
      if (!isPathAllowed(groups, SCANNER_TOKEN, target)) return false;
    }
    return true;
  };
}
