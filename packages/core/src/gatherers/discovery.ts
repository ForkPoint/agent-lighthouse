import { cacheOwner } from "./cache-owner";
import type { CheckContext } from "#core/check-context";
import type { FetchResult } from "#core/fetcher";
import { isSafeUrl } from "#core/fetcher";
import { HttpMethod } from "#core/types";
import { LogField, withLogContext } from "#core/logger";
import { hasHttpResponse, wasNotSent } from "#core/probe-evidence";

export interface DiscoveryContext {
  fetch: CheckContext["fetch"];
}

const probeUrlCache = new WeakMap<
  object,
  Map<string, Promise<FetchResult | undefined>>
>();

/**
 * Perform a shared probe of a discovery URL (GET/HEAD), cached per scan.
 */
export function sharedProbeUrl(
  ctx: DiscoveryContext,
  url: string,
  options: {
    method?: HttpMethod;
    followRedirects?: boolean;
    allowRedirect?: (target: URL) => boolean;
    headers?: Record<string, string>;
  } = {},
): Promise<FetchResult | undefined> {
  let cache = probeUrlCache.get(cacheOwner(ctx));
  if (!cache) {
    cache = new Map();
    probeUrlCache.set(cacheOwner(ctx), cache);
  }
  // Headers change the answer (a CORS probe without Origin gets no ACAO from
  // many servers), so a request sent with headers never shares a cache entry
  // with one sent without. Header-less keys keep their old shape.
  const headerKey = options.headers
    ? `|${JSON.stringify(Object.entries(options.headers).sort(([a], [b]) => a.localeCompare(b)))}`
    : "";
  const cacheKey = `${options.method ?? "GET"}|${options.followRedirects ?? false}|${url}${headerKey}`;
  // A probe governed by a caller-specific policy must never reuse an unrestricted chain.
  let hit = options.allowRedirect ? undefined : cache.get(cacheKey);
  if (!hit) {
    hit = withLogContext({ [LogField.Gatherer]: "discovery" }, async () => {
      if (!(await isSafeUrl(url))) return undefined;
      try {
        return await ctx.fetch({
          url,
          method: options.method ?? HttpMethod.Get,
          followRedirects: options.followRedirects ?? false,
          ...(options.allowRedirect && {
            allowRedirect: options.allowRedirect,
          }),
          ...(options.headers ? { headers: options.headers } : {}),
        });
      } catch {
        return undefined;
      }
    });
    if (!options.allowRedirect) cache.set(cacheKey, hit);
  }
  return hit;
}

export async function checkEndpointStatus(
  ctx: DiscoveryContext,
  url: string,
): Promise<{ url: string; status: number; unsent?: boolean }> {
  if (!(await isSafeUrl(url))) return { url, status: 0 };
  let result = await sharedProbeUrl(ctx, url, { method: HttpMethod.Head });
  if (!result || result.status >= 400) {
    result = await sharedProbeUrl(ctx, url, { method: HttpMethod.Get });
  }
  if (
    !result ||
    (result.status >= 400 && (url.includes("/mcp") || url.includes("/api/")))
  ) {
    try {
      const posted = await ctx.fetch({
        url,
        method: HttpMethod.Post,
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "initialize",
          params: {
            protocolVersion: "2024-11-05",
            capabilities: {},
            clientInfo: { name: "AgentLighthouse", version: "1.0.0" },
          },
        }),
      });
      // A POST that works shows a POST-only endpoint. One that is refused or
      // unanswered must not hide what the GET already showed, such as a 404.
      const gone = result?.status === 404 || result?.status === 410;
      const works = posted.status >= 200 && posted.status < 400;
      if (works || (!gone && hasHttpResponse(posted)) || !result)
        result = posted;
    } catch {
      // ignore
    }
  }
  return {
    url,
    status: result?.status ?? 0,
    ...(wasNotSent(result) ? { unsent: true } : {}),
  };
}
