import { describe, it, expect } from "vitest";
import { RssFeedContentAudit } from "./rss-feed-content";
import {
  mockCheckContext,
  mockPageContext,
  mockFetchResult,
} from "#core/__tests__/test-utils";
import { CheckStatus, NoticeKind } from "#core/types";

const longText = "x".repeat(600);
const shortText = "short summary";

const feed = (descriptions: string[]) =>
  `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0"><channel>${descriptions
    .map(
      (d) =>
        `<item><title>Item</title><link>https://example.com/a</link><description>${d}</description></item>`,
    )
    .join("")}</channel></rss>`;

describe("RssFeedContentAudit", () => {
  const audit = new RssFeedContentAudit();

  it("passes when all items have full content", async () => {
    const ctx = mockCheckContext([], {
      "/rss.xml": mockFetchResult(
        feed([longText, longText]),
        200,
        "application/rss+xml",
      ),
    });
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("have full content");
  });

  it("reports a partly excerpted feed without warning", async () => {
    const ctx = mockCheckContext([], {
      "/rss.xml": mockFetchResult(
        feed([longText, shortText]),
        200,
        "application/rss+xml",
      ),
    });
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("1/2 items carry full content");
  });

  it("reports an excerpt feed without failing it", async () => {
    const ctx = mockCheckContext([], {
      "/rss.xml": mockFetchResult(
        feed([longText, shortText, shortText]),
        200,
        "application/rss+xml",
      ),
    });
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("1/3 items carry full content");
    expect(result.message).toContain("fetch the article page");
    // Only Google and the Common Crawl news crawler are sourced; no AI vendor
    // documents taking URLs from feeds.
    expect(result.message).not.toMatch(/AI crawlers/);
    expect(result.message).toMatch(/no AI vendor documents reading/i);
  });

  it("is not applicable when the feed has no items", async () => {
    const ctx = mockCheckContext([], {
      "/rss.xml": mockFetchResult(
        '<rss version="2.0"><channel></channel></rss>',
        200,
        "application/rss+xml",
      ),
    });
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.message).toContain("no items");
  });

  it("is not applicable when no feed is found", async () => {
    const ctx = mockCheckContext([]);
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.message).toContain("No RSS or Atom feed found");
  });

  it("passes when a page <head> alternate link points to a relative RSS feed with full content", async () => {
    // Covers headLinks loop: link.rel=alternate, link.type=rss+xml, feedUrl.startsWith('/')
    const html =
      '<html><head><link rel="alternate" type="application/rss+xml" href="/rss.xml" /></head><body></body></html>';
    const feedBody = feed([longText, longText]);
    const ctx = mockCheckContext([
      mockPageContext("https://example.com/", html),
    ]);
    ctx.fetch = async ({ url }) => {
      const r = mockFetchResult(feedBody, 200, "application/rss+xml");
      r.url = url;
      r.finalUrl = url;
      return r;
    };
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("passes when a page <head> alternate link uses an absolute Atom feed URL", async () => {
    // Covers: link.type=atom+xml AND feedUrl that does NOT start with '/'
    const html =
      '<html><head><link rel="alternate" type="application/atom+xml" href="https://example.com/feed.atom" /></head><body></body></html>';
    const feedBody = feed([longText]);
    const ctx = mockCheckContext([
      mockPageContext("https://example.com/", html),
    ]);
    ctx.fetch = async ({ url }) => {
      const r = mockFetchResult(feedBody, 200, "application/atom+xml");
      r.url = url;
      r.finalUrl = url;
      return r;
    };
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("falls through to rootFiles when head-link feed fetch returns non-200", async () => {
    // isOk(result) false in headLinks loop → falls through to well-known paths
    const html =
      '<html><head><link rel="alternate" type="application/rss+xml" href="/bad-feed.xml" /></head><body></body></html>';
    const ctx = mockCheckContext(
      [mockPageContext("https://example.com/", html)],
      {
        "/rss.xml": mockFetchResult(
          feed([longText, longText]),
          200,
          "application/rss+xml",
        ),
      },
    );
    ctx.fetch = async ({ url }) => {
      const r = mockFetchResult("", 404);
      r.url = url;
      r.finalUrl = url;
      return r;
    };
    const result = await audit.audit(ctx);
    // Falls through to rootFiles → /rss.xml found with full content
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("passes when atom.xml found via direct fetch fallback (covers atom fetch true branch)", async () => {
    // head link fetch fails, no rootFiles → atom.xml fetched directly → 200 → found
    const html =
      '<html><head><link rel="alternate" type="application/rss+xml" href="/bad-feed.xml" /></head><body></body></html>';
    const atomBody = feed([longText]);
    const ctx = mockCheckContext([
      mockPageContext("https://example.com/", html),
    ]);
    ctx.fetch = async ({ url }) => {
      const ok = url === "https://example.com/atom.xml";
      const r = mockFetchResult(
        ok ? atomBody : "",
        ok ? 200 : 404,
        "application/atom+xml",
      );
      r.url = url;
      r.finalUrl = url;
      return r;
    };
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("skips non-alternate headLinks and uses well-known paths (covers if-condition false branch)", async () => {
    // rel="icon" doesn't match "alternate" → condition false → loop continues without returning
    const html =
      '<html><head><link rel="icon" href="/favicon.ico" /></head><body></body></html>';
    const ctx = mockCheckContext(
      [mockPageContext("https://example.com/", html)],
      {
        "/rss.xml": mockFetchResult(
          feed([longText]),
          200,
          "application/rss+xml",
        ),
      },
    );
    ctx.fetch = async ({ url }) => {
      const r = mockFetchResult("", 404);
      r.url = url;
      r.finalUrl = url;
      return r;
    };
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
  });
});

describe("RssFeedContentAudit thresholds and formats", () => {
  const audit = new RssFeedContentAudit();
  const ctxFor = (body: string, type = "application/rss+xml") =>
    mockCheckContext([], { "/rss.xml": mockFetchResult(body, 200, type) });

  it("does not count exactly 500 characters as full content", async () => {
    const result = await audit.audit(ctxFor(feed(["y".repeat(500)])));
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toBe("0/1 items have substantial content");
  });

  it("counts 501 characters as full content", async () => {
    const result = await audit.audit(ctxFor(feed(["y".repeat(501)])));
    expect(result.found).toBe("1/1 items");
  });

  it("reads content:encoded when the description is an excerpt", async () => {
    const body = `<rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/"><channel><item><title>T</title><description>teaser</description><content:encoded><![CDATA[<p>${"z".repeat(600)}</p>]]></content:encoded></item></channel></rss>`;
    const result = await audit.audit(ctxFor(body));
    expect(result.found).toBe("1/1 items");
  });

  it("reads Atom <content> and ignores a long <summary>", async () => {
    const body = `<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom"><title>F</title><entry><title>A</title><id>urn:a</id><updated>2026-01-01T00:00:00Z</updated><content type="html">${"c".repeat(600)}</content></entry><entry><title>B</title><id>urn:b</id><updated>2026-01-01T00:00:00Z</updated><summary>${"s".repeat(600)}</summary></entry></feed>`;
    const result = await audit.audit(ctxFor(body, "application/atom+xml"));
    expect(result.found).toBe("1/2 items have substantial content");
  });

  it("does not throw on a truncated feed", async () => {
    await expect(
      audit.audit(ctxFor("<rss><channel><item><description>abc")),
    ).resolves.toBeDefined();
  });

  it("carries the unconsumed notice and weight 0", () => {
    expect(RssFeedContentAudit.meta.weight).toBe(0);
    expect(RssFeedContentAudit.meta.deprecated?.kind).toBe(
      NoticeKind.Unconsumed,
    );
  });
});
