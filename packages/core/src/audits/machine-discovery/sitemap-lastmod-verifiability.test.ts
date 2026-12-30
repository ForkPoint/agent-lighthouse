import { describe, it, expect, vi } from "vitest";
import { SitemapLastmodVerifiabilityAudit } from "./sitemap-lastmod-verifiability";
import {
  mockPageContext,
  mockCheckContext,
  mockFetchResult,
} from "#core/__tests__/test-utils";
import { expectNotApplicableOnEmpty } from "#core/tests/na-contract";
import type { FetchOptions, FetchResult } from "#core/fetcher";
import { CheckStatus } from "#core/types";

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

const DAY = 86_400_000;
/** An ISO timestamp `daysAgo` days before now, so every case moves with the clock. */
const iso = (daysAgo: number) =>
  new Date(Date.now() - daysAgo * DAY).toISOString();

interface PageSpec {
  /** JSON-LD dateModified, if the page publishes one. */
  dateModified?: string;
  /** The Last-Modified response header, if the server sends one. */
  lastModified?: string;
  /** <meta property="article:modified_time">, if the page carries one. */
  metaModified?: string;
  /** A raw JSON-LD block, served beside any dateModified block. */
  jsonLd?: object;
}

function html(spec: PageSpec): string {
  const jsonLd = spec.dateModified
    ? `<script type="application/ld+json">${JSON.stringify({
        "@context": "https://schema.org",
        "@type": "Article",
        headline: "A post",
        dateModified: spec.dateModified,
      })}</script>`
    : "";
  const raw = spec.jsonLd
    ? `<script type="application/ld+json">${JSON.stringify(spec.jsonLd)}</script>`
    : "";
  const meta = spec.metaModified
    ? `<meta property="article:modified_time" content="${spec.metaModified}">`
    : "";
  return `<html><head>${jsonLd}${raw}${meta}</head><body><main><p>Copy.</p></main></body></html>`;
}

function run(
  urls: Array<{ loc: string; lastmod?: string } & PageSpec>,
  serveSitemap = true,
) {
  const audit = new SitemapLastmodVerifiabilityAudit();
  const ctx = mockCheckContext([
    mockPageContext(
      "https://example.com/",
      "<html><body><main><p>Home.</p></main></body></html>",
    ),
  ]);
  const xml = `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls
    .map(
      (u) =>
        `<url><loc>${u.loc}</loc>${u.lastmod ? `<lastmod>${u.lastmod}</lastmod>` : ""}</url>`,
    )
    .join("")}</urlset>`;

  ctx.fetch = async (o: FetchOptions): Promise<FetchResult> => {
    if (new URL(o.url).pathname === "/sitemap.xml") {
      return serveSitemap
        ? mockFetchResult(xml, 200, "application/xml")
        : mockFetchResult("", 404);
    }
    const spec = urls.find((u) => u.loc === o.url);
    if (!spec) return mockFetchResult("", 404);
    const result = mockFetchResult(html(spec), 200, "text/html");
    if (spec.lastModified) result.headers["last-modified"] = spec.lastModified;
    return result;
  };
  return audit.audit(ctx);
}

/** n URLs whose lastmod matches the page's own dateModified exactly. */
function consistent(n: number) {
  return Array.from({ length: n }, (_v, i) => ({
    loc: `https://example.com/post-${i}`,
    lastmod: iso(10 + i * 7),
    dateModified: iso(10 + i * 7),
  }));
}

describe("SitemapLastmodVerifiabilityAudit", () => {
  const audit = new SitemapLastmodVerifiabilityAudit();

  it("is notApplicable on an empty site", async () => {
    await expectNotApplicableOnEmpty(audit);
  });

  it("is notApplicable when no sitemap responds", async () => {
    expect((await run(consistent(3), false)).status).toBe(
      CheckStatus.NotApplicable,
    );
  });

  // Presence is machine-discovery/sitemap-lastmod's question; this audit only
  // asks whether the values that exist are true.
  it("is notApplicable when the sitemap carries no lastmod at all", async () => {
    const result = await run([
      { loc: "https://example.com/a" },
      { loc: "https://example.com/b" },
    ]);
    expect(result.status).toBe(CheckStatus.NotApplicable);
  });

  // A product page's customer reviews carry their own datePublished. Those
  // dates say when a shopper wrote, not when the page changed; read as page
  // signals they turned unverifiable lastmods into "divergent" ones.
  describe("contributed dates", () => {
    const product = (reviewDaysAgo: number) => ({
      "@context": "https://schema.org",
      "@type": "Product",
      name: "Hoodie",
      review: [
        {
          "@type": "Review",
          author: { "@type": "Person", name: "A shopper" },
          datePublished: iso(reviewDaysAgo),
        },
      ],
    });

    it("does not read a nested Review date as a page signal", async () => {
      const result = await run(
        Array.from({ length: 5 }, (_v, i) => ({
          loc: `https://example.com/p-${i}`,
          lastmod: iso(5 + i * 9),
          jsonLd: product(60 + i * 9),
        })),
      );
      expect(result.status).toBe(CheckStatus.Warn);
      expect(result.found).toContain("0 divergent, 5 unverifiable");
    });

    it("does not read a nested Review inside an @graph member either", async () => {
      const result = await run(
        Array.from({ length: 5 }, (_v, i) => ({
          loc: `https://example.com/p-${i}`,
          lastmod: iso(5 + i * 9),
          jsonLd: {
            "@context": "https://schema.org",
            "@graph": [product(60 + i * 9)],
          },
        })),
      );
      expect(result.found).toContain("0 divergent, 5 unverifiable");
    });

    it("keeps the dates of a page that is itself a Review", async () => {
      const result = await run(
        Array.from({ length: 5 }, (_v, i) => ({
          loc: `https://example.com/r-${i}`,
          lastmod: iso(10 + i * 7),
          jsonLd: {
            "@context": "https://schema.org",
            "@type": "Review",
            datePublished: iso(10 + i * 7),
          },
        })),
      );
      expect(result.status).toBe(CheckStatus.Pass);
    });
  });

  it("passes when every lastmod matches the page dateModified", async () => {
    const result = await run(consistent(5));
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("accepts the Last-Modified response header as the corroborating signal", async () => {
    const result = await run(
      Array.from({ length: 4 }, (_v, i) => ({
        loc: `https://example.com/h-${i}`,
        lastmod: iso(20 + i * 9),
        lastModified: new Date(Date.now() - (20 + i * 9) * DAY).toUTCString(),
      })),
    );
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("accepts article:modified_time as the corroborating signal", async () => {
    const result = await run(
      Array.from({ length: 4 }, (_v, i) => ({
        loc: `https://example.com/m-${i}`,
        lastmod: iso(20 + i * 9),
        metaModified: iso(20 + i * 9),
      })),
    );
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("fails on a future-dated lastmod", async () => {
    const urls = consistent(4);
    urls[0]!.lastmod = new Date(Date.now() + 30 * DAY).toISOString();
    const result = await run(urls);
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("future");
  });

  it("reports a lastmod that is not a W3C Datetime as malformed", async () => {
    const urls = consistent(4);
    urls[0]!.lastmod = "20 June 2026";
    const result = await run(urls);
    expect(result.message).toContain("malformed");
    expect(result.status).toBe(CheckStatus.Warn);
  });

  it("passes a shared recent lastmod when every page corroborates it", async () => {
    const stamp = iso(1);
    const urls = Array.from({ length: 10 }, (_v, i) => ({
      loc: `https://example.com/d-${i}`,
      lastmod: stamp,
      dateModified: stamp,
    }));
    const result = await run(urls);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).not.toContain("build stamp");
  });

  // A generator that writes the clock per URL spreads one run over seconds.
  // Exact-string matching saw every value as distinct and missed the stamp.
  it("fails a recent lastmod run that contradicts the content dates", async () => {
    const base = Date.now() - DAY;
    const urls = Array.from({ length: 10 }, (_v, i) => ({
      loc: `https://example.com/s-${i}`,
      lastmod: new Date(base + i * 2_000).toISOString(),
      dateModified: iso(100 + i),
    }));
    const result = await run(urls);
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("one lastmod run");
  });

  it("passes distinct recent edits within a single hour", async () => {
    const base = Date.now() - DAY;
    const result = await run(
      Array.from({ length: 6 }, (_, i) => {
        const stamp = new Date(base + i * 5 * 60_000).toISOString();
        return {
          loc: `https://example.com/edit-${i}`,
          lastmod: stamp,
          dateModified: stamp,
        };
      }),
    );
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toContain("6 corroborated, 0 divergent");
  });

  it("does not infer a bad build stamp without page dates", async () => {
    const stamp = iso(1);
    const result = await run(
      Array.from({ length: 6 }, (_, i) => ({
        loc: `https://example.com/unknown-${i}`,
        lastmod: stamp,
      })),
    );
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).not.toContain("build stamp");
  });

  // A static host stamps lastmod at build time and Last-Modified at deploy
  // time. Their agreement says when the build ran, not when content changed.
  it("does not let a deploy-time header vouch for a recent stamp run", async () => {
    const base = Date.now() - DAY;
    const result = await run(
      Array.from({ length: 6 }, (_, i) => ({
        loc: `https://example.com/static-${i}`,
        lastmod: new Date(base + i * 2_000).toISOString(),
        lastModified: new Date(base + 5 * 60_000).toUTCString(),
      })),
    );
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.found).toContain(
      "0 corroborated, 0 divergent, 6 unverifiable",
    );
    expect(result.message).not.toContain("build stamp");
  });

  it("still lets content dates corroborate a recent stamp run", async () => {
    const base = Date.now() - DAY;
    const result = await run(
      Array.from({ length: 6 }, (_, i) => {
        const stamp = new Date(base + i * 2_000).toISOString();
        return {
          loc: `https://example.com/batch-${i}`,
          lastmod: stamp,
          dateModified: stamp,
          lastModified: new Date(base).toUTCString(),
        };
      }),
    );
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("does not call lastmods hours apart a build stamp", async () => {
    const urls = Array.from({ length: 10 }, (_v, i) => ({
      loc: `https://example.com/h-${i}`,
      lastmod: new Date(Date.now() - DAY - i * 2 * 3_600_000).toISOString(),
    }));
    const result = await run(urls);
    expect(result.message).not.toContain("build stamp");
  });

  it("fails when over 20% of sampled URLs diverge from every page signal by more than 7 days", async () => {
    const urls = Array.from({ length: 5 }, (_v, i) => ({
      loc: `https://example.com/x-${i}`,
      lastmod: iso(1 + i * 3),
      dateModified: iso(200 + i * 3),
    }));
    const result = await run(urls);
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("7 days");
  });

  // A static server's Last-Modified is the file's deploy time. A rebuild moves
  // it while the content date, correctly, stays put: it cannot contradict one.
  it("does not fail an editorial lastmod against a newer deploy-time header", async () => {
    const urls = Array.from({ length: 5 }, (_v, i) => ({
      loc: `https://example.com/legal-${i}`,
      lastmod: iso(200 + i * 3),
      lastModified: new Date(Date.now() - DAY).toUTCString(),
    }));
    const result = await run(urls);
    expect(result.status).not.toBe(CheckStatus.Fail);
    expect(result.message).toContain("cannot be verified");
  });

  it("still fails a lastmod that contradicts the page's own dateModified", async () => {
    const urls = Array.from({ length: 5 }, (_v, i) => ({
      loc: `https://example.com/y-${i}`,
      lastmod: iso(1 + i * 3),
      dateModified: iso(200 + i * 3),
      lastModified: new Date(Date.now() - (200 + i * 3) * DAY).toUTCString(),
    }));
    expect((await run(urls)).status).toBe(CheckStatus.Fail);
  });

  // Nothing to compare against is a missing-signal problem on the page, not a
  // false lastmod, so it must not be scored as one.
  it("reports URLs with no page-level signal as a separate sub-finding", async () => {
    const urls = Array.from({ length: 4 }, (_v, i) => ({
      loc: `https://example.com/n-${i}`,
      lastmod: iso(10 + i * 9),
    }));
    const result = await run(urls);
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("dateModified");
  });

  it("reports how many URLs it sampled and how many it corroborated", async () => {
    const result = await run(consistent(5));
    expect(result.found).toContain("5 sampled URL");
  });
});

it("does not sample a sibling project's pages for a subpath site", async () => {
  const base = mockCheckContext([
    mockPageContext(
      "https://example.com/project/",
      "<header><a href='/project/'>Home</a></header>",
    ),
  ]);
  const seen: string[] = [];
  const ctx = { ...base, siteRootUrl: "https://example.com/project/" };
  ctx.fetch = async ({ url }) => {
    seen.push(url);
    if (url === "https://example.com/sitemap.xml")
      return mockFetchResult(
        `<urlset><url><loc>https://example.com/other-project/post/</loc><lastmod>2025-01-01</lastmod></url></urlset>`,
        200,
        "application/xml",
      );
    if (url === "https://example.com/other-project/post/")
      return mockFetchResult(
        `<meta property="article:modified_time" content="2020-01-01">`,
      );
    return mockFetchResult("", 404);
  };
  const result = await new SitemapLastmodVerifiabilityAudit().audit(ctx);
  expect(seen).not.toContain("https://example.com/other-project/post/");
  expect(result.status).toBe(CheckStatus.NotApplicable);
});

describe("SitemapLastmodVerifiabilityAudit boundaries", () => {
  it("corroborates a lastmod 6 days from the page date", async () => {
    const urls = Array.from({ length: 5 }, (_v, i) => ({
      loc: `https://example.com/b6-${i}`,
      lastmod: iso(20 + i * 30),
      dateModified: iso(26 + i * 30),
    }));
    const result = await run(urls);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toContain("5 corroborated, 0 divergent");
  });

  it("counts a lastmod 8 days from the page date as divergent", async () => {
    const urls = Array.from({ length: 5 }, (_v, i) => ({
      loc: `https://example.com/b8-${i}`,
      lastmod: iso(20 + i * 30),
      dateModified: iso(28 + i * 30),
    }));
    const result = await run(urls);
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.found).toContain("0 corroborated, 5 divergent");
  });

  it("does not fail when exactly 20% of comparable URLs diverge", async () => {
    const urls = consistent(5);
    urls[0] = { ...urls[0]!, dateModified: iso(400) };
    const result = await run(urls);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toContain("4 corroborated, 1 divergent");
  });

  it("fails when 2 of 5 comparable URLs diverge", async () => {
    const urls = consistent(5);
    urls[0] = { ...urls[0]!, dateModified: iso(400) };
    urls[1] = { ...urls[1]!, dateModified: iso(500) };
    const result = await run(urls);
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("2 of 5 comparable URLs (40%)");
  });

  it("tolerates a lastmod 30 minutes in the future", async () => {
    const soon = new Date(Date.now() + 30 * 60_000).toISOString();
    const result = await run([
      { loc: "https://example.com/f1", lastmod: soon, dateModified: soon },
    ]);
    expect(result.found).toContain("0 future-dated");
  });

  it("accepts a bare date that has already begun in the earliest time zone", async () => {
    // At 12:00 UTC it is already tomorrow at UTC+14.
    vi.useFakeTimers({
      toFake: ["Date"],
      now: new Date("2026-12-27T12:00:00Z"),
    });
    try {
      const day = "2026-12-28";
      const result = await run([
        { loc: "https://example.com/f3", lastmod: day, dateModified: day },
      ]);
      expect(result.found).toContain("0 future-dated");
    } finally {
      vi.useRealTimers();
    }
  });

  it("fails a bare date that has begun in no time zone", async () => {
    const day = new Date(Date.now() + 48 * 3_600_000)
      .toISOString()
      .slice(0, 10);
    const result = await run([
      { loc: "https://example.com/f4", lastmod: day, dateModified: day },
    ]);
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("dated in the future");
  });

  it("fails a lastmod two hours in the future", async () => {
    const later = new Date(Date.now() + 2 * 3_600_000).toISOString();
    const result = await run([
      { loc: "https://example.com/f2", lastmod: later, dateModified: later },
    ]);
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("dated in the future");
  });

  it("does not warn when exactly half the read pages publish no date", async () => {
    const urls = [
      ...consistent(2),
      { loc: "https://example.com/nd-0", lastmod: iso(40) },
      { loc: "https://example.com/nd-1", lastmod: iso(80) },
    ];
    const result = await run(urls);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toContain("2 unverifiable");
  });

  it("warns when more than half the read pages publish no date", async () => {
    const urls = [
      ...consistent(1),
      { loc: "https://example.com/nd-0", lastmod: iso(40) },
      { loc: "https://example.com/nd-1", lastmod: iso(80) },
      { loc: "https://example.com/nd-2", lastmod: iso(120) },
    ];
    const result = await run(urls);
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("3 of 4 read sample URLs (75%)");
  });

  it("is not applicable when one sampled page is unread and the rest agree", async () => {
    const audit = new SitemapLastmodVerifiabilityAudit();
    const ctx = mockCheckContext([]);
    const good = consistent(3);
    const gone = "https://example.com/gone-page";
    ctx.fetch = async (o: FetchOptions): Promise<FetchResult> => {
      if (new URL(o.url).pathname === "/sitemap.xml")
        return mockFetchResult(
          `<urlset>${[...good.map((u) => `<url><loc>${u.loc}</loc><lastmod>${u.lastmod}</lastmod></url>`), `<url><loc>${gone}</loc><lastmod>${iso(3)}</lastmod></url>`].join("")}</urlset>`,
          200,
          "application/xml",
        );
      const spec = good.find((u) => u.loc === o.url);
      return spec
        ? mockFetchResult(html(spec), 200, "text/html")
        : mockFetchResult("", 404);
    };
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.message).toContain("1 of 4 sampled pages could not be read");
    expect(result.message).toContain("3 of the 3 read agree");
  });

  it("names unread pages and counts the overflow", async () => {
    const audit = new SitemapLastmodVerifiabilityAudit();
    const ctx = mockCheckContext([]);
    const locs = Array.from(
      { length: 6 },
      (_v, i) => `https://example.com/u-${i}`,
    );
    ctx.fetch = async (o: FetchOptions): Promise<FetchResult> => {
      if (new URL(o.url).pathname === "/sitemap.xml")
        return mockFetchResult(
          `<urlset>${locs.map((l) => `<url><loc>${l}</loc><lastmod>${iso(9)}</lastmod></url>`).join("")}</urlset>`,
          200,
          "application/xml",
        );
      return mockFetchResult("", 503);
    };
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.message).toContain("6 of 6 sampled pages could not be read");
    expect(result.message).toContain("answered HTTP 503");
    expect(result.message).toContain("(3 more)");
  });

  it("warns, not fails, when every lastmod is malformed", async () => {
    const result = await run([
      { loc: "https://example.com/m1", lastmod: "yesterday" },
      { loc: "https://example.com/m2", lastmod: "2026/01/01" },
    ]);
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.found).toContain("0 sampled URL(s) of 2 with lastmod");
    expect(result.found).toContain("2 malformed");
  });

  it("does not throw on a page with broken JSON-LD", async () => {
    const result = await run([
      {
        loc: "https://example.com/j1",
        lastmod: iso(10),
        jsonLd: { "@type": ["Article", 7], dateModified: { nested: true } },
      },
    ]);
    expect(result).toBeDefined();
  });

  it("does not read a feed item's publication date as a lastmod", async () => {
    const ctx = mockCheckContext([]);
    ctx.rootFiles["/robots.txt"] = mockFetchResult(
      "Sitemap: https://example.com/feed.xml",
      200,
    );
    ctx.fetch = async ({ url }: FetchOptions) =>
      url === "https://example.com/feed.xml"
        ? mockFetchResult(
            "<rss><channel><item><link>https://example.com/a</link><pubDate>Tue, 01 Dec 2026 10:00:00 GMT</pubDate></item></channel></rss>",
            200,
          )
        : mockFetchResult(html({ dateModified: iso(1) }), 200, "text/html");
    const result = await new SitemapLastmodVerifiabilityAudit().audit(ctx);
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.found).toBe("1 sitemap entries, 0 with lastmod");
  });
});
