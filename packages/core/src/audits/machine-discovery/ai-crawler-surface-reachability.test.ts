import { describe, it, expect, vi } from "vitest";
import { AiCrawlerSurfaceReachabilityAudit } from "./ai-crawler-surface-reachability";
import {
  mockPageContext,
  mockCheckContext,
  mockFetchResult,
} from "#core/__tests__/test-utils";
import { expectNotApplicableOnEmpty } from "#core/tests/na-contract";
import type { FetchOptions, FetchResult } from "#core/fetcher";
import { CheckPriority, CheckStatus } from "#core/types";
import { AuditResultSchema } from "#core/schemas";

vi.mock("#core/fetcher", async (importOriginal) => {
  const actual = await importOriginal<typeof import("#core/fetcher")>();
  return {
    ...actual,
    isSafeUrl: async (url: string) => {
      try {
        const { protocol, hostname } = new URL(url);
        if (protocol !== "http:" && protocol !== "https:") return false;
        return !/^(localhost$|127\.|\[?::1\]?$|10\.|192\.168\.)/.test(hostname);
      } catch {
        return false;
      }
    },
  };
});

const DOC_URLS = Array.from(
  { length: 9 },
  (_i, n) => `https://example.com/docs/page-${n}`,
);
const ALL_URLS = ["https://example.com/", ...DOC_URLS];

const sitemapXml = (urls: string[]) =>
  `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls
    .map((u) => `<url><loc>${u}</loc></url>`)
    .join("")}</urlset>`;

function run(
  options: { robots?: string; urls?: string[]; head?: string } = {},
) {
  const audit = new AiCrawlerSurfaceReachabilityAudit();
  const page = mockPageContext(
    "https://example.com/",
    `<html><head>${options.head ?? ""}</head><body><main><p>Copy.</p></main></body></html>`,
  );
  const rootFiles: Record<string, FetchResult> = options.robots
    ? { "/robots.txt": mockFetchResult(options.robots, 200, "text/plain") }
    : {};
  const ctx = mockCheckContext([page], rootFiles);
  ctx.fetch = async (o: FetchOptions) => {
    if (new URL(o.url).pathname === "/sitemap.xml" && options.urls) {
      return mockFetchResult(sitemapXml(options.urls), 200, "application/xml");
    }
    return mockFetchResult("", 404);
  };
  return audit.audit(ctx);
}

describe("AiCrawlerSurfaceReachabilityAudit", () => {
  const audit = new AiCrawlerSurfaceReachabilityAudit();

  it("is notApplicable on an empty site", async () => {
    await expectNotApplicableOnEmpty(audit);
  });

  it("is notApplicable with no robots.txt, no sitemap and no feed", async () => {
    expect((await run()).status).toBe(CheckStatus.NotApplicable);
  });

  it("passes when every panel crawler can reach every advertised surface", async () => {
    const result = await run({
      robots:
        "User-agent: *\nAllow: /\nSitemap: https://example.com/sitemap.xml\n",
      urls: ALL_URLS,
    });
    expect(result.status).toBe(CheckStatus.Pass);
  });

  // The Sitemap: directive is host-global and user-agent independent, which is
  // exactly why a file can advertise a path its own rules forbid.
  it("fails when robots.txt advertises a sitemap the same file disallows", async () => {
    const result = await run({
      robots:
        "Sitemap: https://example.com/sitemap.xml\n\nUser-agent: *\nDisallow: /sitemap.xml\n",
      urls: ALL_URLS,
    });
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain(
      "Sitemap: https://example.com/sitemap.xml",
    );
    expect(result.message).toContain("Disallow: /sitemap.xml");
  });

  it("fails a named group whose sitemap coverage drops under 50% where the wildcard allowed it", async () => {
    const result = await run({
      robots:
        "User-agent: *\nAllow: /\nSitemap: https://example.com/sitemap.xml\n\nUser-agent: GPTBot\nDisallow: /docs\n",
      urls: ALL_URLS,
    });
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("GPTBot");
  });

  it('fails a feed advertised by <link rel="alternate"> but disallowed', async () => {
    const result = await run({
      robots:
        "User-agent: *\nAllow: /\nDisallow: /feed.xml\nSitemap: https://example.com/sitemap.xml\n",
      urls: ALL_URLS,
      head: '<link rel="alternate" type="application/rss+xml" href="/feed.xml">',
    });
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("/feed.xml");
  });

  // A blanket block is a policy statement, not a broken configuration.
  it("warns rather than fails when a named AI group disallows everything", async () => {
    const result = await run({
      robots:
        "User-agent: *\nAllow: /\nSitemap: https://example.com/sitemap.xml\n\nUser-agent: ClaudeBot\nDisallow: /\n",
      urls: ALL_URLS,
    });
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("ClaudeBot");
  });

  // No operator documents Bytespider, so the panel no longer reads it.
  it("does not judge a Bytespider group", async () => {
    const result = await run({
      robots:
        "User-agent: *\nAllow: /\nSitemap: https://example.com/sitemap.xml\n\nUser-agent: Bytespider\nDisallow: /docs\n",
      urls: ALL_URLS,
    });
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toContain("16 crawlers checked");
  });

  it("reports the per-crawler coverage in the output", async () => {
    const result = await run({
      robots:
        "User-agent: *\nAllow: /\nSitemap: https://example.com/sitemap.xml\n",
      urls: ALL_URLS,
    });
    expect(result.found).toContain("10 sampled sitemap URL");
  });
});

describe("AiCrawlerSurfaceReachabilityAudit thresholds and scope", () => {
  const block = (n: number) =>
    Array.from({ length: n }, (_i, k) => `Disallow: /docs/page-${k}$`).join(
      "\n",
    );

  it("passes a named group that keeps exactly half of the sample", async () => {
    const result = await run({
      robots: `User-agent: *\nAllow: /\n\nUser-agent: GPTBot\n${block(5)}`,
      urls: ALL_URLS,
    });
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("fails a named group that keeps under half of the sample", async () => {
    const result = await run({
      robots: `User-agent: *\nAllow: /\n\nUser-agent: GPTBot\n${block(6)}`,
      urls: ALL_URLS,
    });
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.priority).toBe(CheckPriority.High);
    expect(result.message).toContain("reaches 40% of the sampled sitemap URLs");
    expect(result.message).toContain("would have allowed 100%");
  });

  it("does not fail a named group no stricter than the wildcard", async () => {
    const result = await run({
      robots: `User-agent: *\n${block(6)}\n\nUser-agent: GPTBot\n${block(6)}`,
      urls: ALL_URLS,
    });
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("ignores a Sitemap line on another host", async () => {
    const result = await run({
      robots:
        "User-agent: GPTBot\nDisallow: /sitemap.xml\n\nSitemap: https://cdn.example.net/sitemap.xml",
    });
    expect(result.status).toBe(CheckStatus.NotApplicable);
  });

  it("groups one blocked sitemap across several crawlers", async () => {
    const result = await run({
      robots:
        "User-agent: GPTBot\nUser-agent: ClaudeBot\nDisallow: /*.xml$\n\nSitemap: https://example.com/sitemap.xml",
      urls: ALL_URLS,
    });
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("blocks that path for 2 panel crawler(s)");
    expect(AuditResultSchema.safeParse(result).success).toBe(true);
  });

  it("does not throw on a garbage robots.txt", async () => {
    const result = await run({
      robots: "\u0000\uFFFD\nUser-agent\nDisallow\nSitemap:\nSitemap: ::::\n",
      urls: ALL_URLS,
    });
    expect(result.status).toBe(CheckStatus.Pass);
  });
});
