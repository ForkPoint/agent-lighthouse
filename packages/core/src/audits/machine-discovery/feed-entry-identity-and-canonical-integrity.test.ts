import { describe, it, expect, vi } from "vitest";
import { FeedEntryIdentityAndCanonicalIntegrityAudit } from "./feed-entry-identity-and-canonical-integrity";
import {
  mockPageContext,
  mockCheckContext,
  mockFetchResult,
} from "#core/__tests__/test-utils";
import { expectNotApplicableOnEmpty } from "#core/tests/na-contract";
import type { FetchOptions, FetchResult } from "#core/fetcher";
import type { AuditResult } from "#core/types";
import { AuditResultSchema } from "#core/schemas";
import { AuditTier, CheckStatus, EvidenceGrade } from "#core/types";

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

const strings = (result: AuditResult, key: string): string[] =>
  (result.details?.[key] ?? []) as string[];

/** An item page that names `canonical` as its canonical URL. */
function itemPage(canonical: string): string {
  return `<html><head><link rel="canonical" href="${canonical}"></head><body><p>Post.</p></body></html>`;
}

interface RunOptions {
  /** Feed body served at /feed.xml. */
  feed: string;
  feedType?: string;
  /** Item pages, keyed by absolute URL. */
  items?: Record<string, string>;
  /** URLs that answer with a redirect chain, mapped to where they end up. */
  redirects?: Record<string, string>;
}

function run(options: RunOptions) {
  const audit = new FeedEntryIdentityAndCanonicalIntegrityAudit();
  const html =
    '<html><head><link rel="alternate" type="application/rss+xml" href="/feed.xml"></head><body><p>Home.</p></body></html>';
  const ctx = mockCheckContext([mockPageContext("https://example.com/", html)]);
  const requests: FetchOptions[] = [];

  ctx.fetch = async (o: FetchOptions): Promise<FetchResult> => {
    requests.push(o);
    const url = o.url;
    if (url === "https://example.com/feed.xml") {
      const result = mockFetchResult(
        options.feed,
        200,
        options.feedType ?? "application/rss+xml",
      );
      result.url = url;
      result.finalUrl = url;
      return result;
    }
    const target = options.redirects?.[url] ?? url;
    const body = options.items?.[target];
    if (body === undefined) return mockFetchResult("", 404, "text/html");
    const result = mockFetchResult(body, 200, "text/html");
    result.url = url;
    result.finalUrl = target;
    return result;
  };

  return { result: audit.audit(ctx), requests };
}

/** An Atom feed carrying `entries` verbatim. */
const atom = (entries: string) =>
  `<?xml version="1.0" encoding="utf-8"?><feed xmlns="http://www.w3.org/2005/Atom"><title>Blog</title><updated>2026-08-20T10:00:00Z</updated>${entries}</feed>`;

/** An RSS channel carrying `items` verbatim. */
const rss = (items: string) =>
  `<?xml version="1.0"?><rss version="2.0"><channel><title>Blog</title><lastBuildDate>Wed, 20 Aug 2026 10:00:00 GMT</lastBuildDate>${items}</channel></rss>`;

const CLEAN_ATOM = atom(
  `<entry><id>https://example.com/a</id><title>A</title><updated>2026-08-20T10:00:00Z</updated><link href="https://example.com/a"/><summary>A summary.</summary></entry>` +
    `<entry><id>https://example.com/b</id><title>B</title><updated>2026-08-19T10:00:00Z</updated><link href="https://example.com/b"/><summary>B summary.</summary></entry>`,
);

const CLEAN_ITEMS = {
  "https://example.com/a": itemPage("https://example.com/a"),
  "https://example.com/b": itemPage("https://example.com/b"),
};

describe("FeedEntryIdentityAndCanonicalIntegrityAudit", () => {
  const audit = new FeedEntryIdentityAndCanonicalIntegrityAudit();

  it("is notApplicable on an empty site", async () => {
    await expectNotApplicableOnEmpty(audit);
  });

  it("is notApplicable when the site publishes no feed", async () => {
    const ctx = mockCheckContext([
      mockPageContext(
        "https://example.com/",
        "<html><body><p>Hi.</p></body></html>",
      ),
    ]);
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.NotApplicable);
  });

  it("passes a feed whose entries carry unique ids and canonical links", async () => {
    const { result } = run({
      feed: CLEAN_ATOM,
      feedType: "application/atom+xml",
      items: CLEAN_ITEMS,
    });
    const r = await result;
    expect(r.status).toBe(CheckStatus.Pass);
    expect(r.details?.["entriesChecked"]).toBe(2);
    expect(strings(r, "failures")).toHaveLength(0);
  });

  it("fails an entry with no id and names it", async () => {
    const feed = atom(
      `<entry><title>A</title><updated>2026-08-20T10:00:00Z</updated><link href="https://example.com/a"/><summary>S.</summary></entry>`,
    );
    const { result } = run({
      feed,
      feedType: "application/atom+xml",
      items: CLEAN_ITEMS,
    });
    const r = await result;
    expect(r.status).toBe(CheckStatus.Fail);
    expect(strings(r, "failures").join(" ")).toContain("no atom:id");
  });

  it("fails a feed that reuses one id across two entries", async () => {
    const feed = atom(
      `<entry><id>urn:same</id><title>A</title><updated>2026-08-20T10:00:00Z</updated><link href="https://example.com/a"/><summary>S.</summary></entry>` +
        `<entry><id>urn:same</id><title>B</title><updated>2026-08-19T10:00:00Z</updated><link href="https://example.com/b"/><summary>S.</summary></entry>`,
    );
    const { result } = run({
      feed,
      feedType: "application/atom+xml",
      items: CLEAN_ITEMS,
    });
    const r = await result;
    expect(r.status).toBe(CheckStatus.Fail);
    expect(strings(r, "failures").join(" ")).toContain("appears on 2 entries");
  });

  // RFC 4287 says exactly one atom:updated per entry, and consumers order on it.
  it("fails an Atom entry carrying two atom:updated elements", async () => {
    const feed = atom(
      `<entry><id>https://example.com/a</id><title>A</title><updated>2026-08-20T10:00:00Z</updated><updated>2026-08-18T10:00:00Z</updated><link href="https://example.com/a"/><summary>S.</summary></entry>`,
    );
    const { result } = run({
      feed,
      feedType: "application/atom+xml",
      items: CLEAN_ITEMS,
    });
    const r = await result;
    expect(r.status).toBe(CheckStatus.Fail);
    expect(strings(r, "failures").join(" ")).toContain("atom:updated");
  });

  it("fails an Atom entry whose content has a src but no summary", async () => {
    const feed = atom(
      `<entry><id>https://example.com/a</id><title>A</title><updated>2026-08-20T10:00:00Z</updated><link href="https://example.com/a"/><content src="https://example.com/a.mp3" type="audio/mpeg"/></entry>`,
    );
    const { result } = run({
      feed,
      feedType: "application/atom+xml",
      items: CLEAN_ITEMS,
    });
    const r = await result;
    expect(r.status).toBe(CheckStatus.Fail);
    expect(strings(r, "failures").join(" ")).toContain("atom:summary");
  });

  it("accepts an Atom entry whose content is inline HTML with no summary", async () => {
    const feed = atom(
      `<entry><id>https://example.com/a</id><title>A</title><updated>2026-08-20T10:00:00Z</updated><link href="https://example.com/a"/><content type="html">Body.</content></entry>`,
    );
    const { result } = run({
      feed,
      feedType: "application/atom+xml",
      items: CLEAN_ITEMS,
    });
    const r = await result;
    expect(r.status).toBe(CheckStatus.Pass);
  });

  it("fails an RSS guid that is a permalink by default but not a URL", async () => {
    const feed = rss(
      `<item><title>A</title><guid>post-17</guid><link>https://example.com/a</link><pubDate>Wed, 20 Aug 2026 10:00:00 GMT</pubDate></item>`,
    );
    const { result } = run({ feed, items: CLEAN_ITEMS });
    const r = await result;
    expect(r.status).toBe(CheckStatus.Fail);
    expect(strings(r, "failures").join(" ")).toContain('isPermaLink="false"');
  });

  it('accepts the same guid once it declares isPermaLink="false"', async () => {
    const feed = rss(
      `<item><title>A</title><guid isPermaLink="false">post-17</guid><link>https://example.com/a</link><pubDate>Wed, 20 Aug 2026 10:00:00 GMT</pubDate></item>`,
    );
    const { result } = run({ feed, items: CLEAN_ITEMS });
    const r = await result;
    expect(r.status).toBe(CheckStatus.Pass);
  });

  it("fails an item link that redirects somewhere else", async () => {
    const feed = rss(
      `<item><title>A</title><guid>https://example.com/old</guid><link>https://example.com/old</link><pubDate>Wed, 20 Aug 2026 10:00:00 GMT</pubDate></item>`,
    );
    const { result } = run({
      feed,
      items: { "https://example.com/a": itemPage("https://example.com/a") },
      redirects: { "https://example.com/old": "https://example.com/a" },
    });
    const r = await result;
    expect(r.status).toBe(CheckStatus.Fail);
    expect(strings(r, "failures").join(" ")).toContain(
      "redirects to https://example.com/a",
    );
  });

  it("fails an item link whose tracking parameters the canonical does not carry", async () => {
    const feed = rss(
      `<item><title>A</title><guid>https://example.com/a?utm_source=feed</guid><link>https://example.com/a?utm_source=feed</link><pubDate>Wed, 20 Aug 2026 10:00:00 GMT</pubDate></item>`,
    );
    const { result } = run({
      feed,
      items: {
        "https://example.com/a?utm_source=feed": itemPage(
          "https://example.com/a",
        ),
      },
    });
    const r = await result;
    expect(r.status).toBe(CheckStatus.Fail);
    const text = strings(r, "failures").join(" ");
    expect(text).toContain("names https://example.com/a as canonical");
    expect(text).toContain("utm_source");
  });

  it("fails an item link that is not absolute HTTPS", async () => {
    const feed = rss(
      `<item><title>A</title><guid isPermaLink="false">a</guid><link>http://example.com/a</link><pubDate>Wed, 20 Aug 2026 10:00:00 GMT</pubDate></item>`,
    );
    const { result } = run({
      feed,
      items: { "http://example.com/a": itemPage("http://example.com/a") },
    });
    const r = await result;
    expect(r.status).toBe(CheckStatus.Fail);
    expect(strings(r, "failures").join(" ")).toContain("not absolute HTTPS");
  });

  // A generic XML type parses everywhere and no source names a consumer that
  // treats it worse, so it is noted in details but never costs score.
  it.each(["text/xml", "application/xml"])(
    "passes a feed served as %s and notes the generic type",
    async (feedType) => {
      const { result } = run({
        feed: CLEAN_ATOM,
        feedType,
        items: CLEAN_ITEMS,
      });
      const r = await result;
      expect(r.status).toBe(CheckStatus.Pass);
      expect(strings(r, "warnings").join(" ")).toContain(feedType);
    },
  );

  it("fails a feed served as text/html", async () => {
    const { result } = run({
      feed: CLEAN_ATOM,
      feedType: "text/html",
      items: CLEAN_ITEMS,
    });
    const r = await result;
    expect(r.status).toBe(CheckStatus.Fail);
    expect(strings(r, "failures").join(" ")).toContain("not a atom media type");
  });

  it("fails a feed that starts with a byte-order mark", async () => {
    const { result } = run({
      feed: `﻿${CLEAN_ATOM}`,
      feedType: "application/atom+xml",
      items: CLEAN_ITEMS,
    });
    const r = await result;
    expect(r.status).toBe(CheckStatus.Fail);
    expect(strings(r, "failures").join(" ")).toContain("byte-order mark");
  });

  it("compares at most five item URLs against their canonical", async () => {
    const entries = Array.from(
      { length: 8 },
      (_v, i) =>
        `<entry><id>https://example.com/p${i}</id><title>P${i}</title><updated>2026-08-${String(10 + i).padStart(2, "0")}T10:00:00Z</updated><link href="https://example.com/p${i}"/><summary>S.</summary></entry>`,
    ).join("");
    const items = Object.fromEntries(
      Array.from({ length: 8 }, (_v, i) => [
        `https://example.com/p${i}`,
        itemPage(`https://example.com/p${i}`),
      ]),
    );
    const { result, requests } = run({
      feed: atom(entries),
      feedType: "application/atom+xml",
      items,
    });
    const r = await result;
    expect(r.status).toBe(CheckStatus.Pass);
    expect(r.details?.["entriesChecked"]).toBe(8);
    expect(strings(r, "canonicalChecks")).toHaveLength(5);
    // Feed discovery aside, exactly five item pages are fetched.
    expect(
      requests.filter((o) => o.url.startsWith("https://example.com/p")),
    ).toHaveLength(5);
  });

  it("declares grade B, scored, and an id inside the schema cap", () => {
    const { meta } = FeedEntryIdentityAndCanonicalIntegrityAudit;
    expect(meta.evidenceGrade).toBe(EvidenceGrade.B);
    expect(meta.tier).toBe(AuditTier.Scored);
    expect(meta.weight).toBeCloseTo(0.6);
    expect(meta.id.length).toBeLessThanOrEqual(64);
  });
});

describe("FeedEntryIdentityAndCanonicalIntegrityAudit branches", () => {
  const entry = (id: string, extra = "", updated = 1) =>
    `<entry><id>${id}</id><title>T</title>${"<updated>2026-08-20T10:00:00Z</updated>".repeat(updated)}<link href="${id}"/>${extra}</entry>`;

  it("fails an item page that answers 404", async () => {
    const { result } = run({
      feed: atom(entry("https://example.com/gone", "<summary>S.</summary>")),
      feedType: "application/atom+xml",
      items: {},
    });
    const r = await result;
    expect(r.status).toBe(CheckStatus.Fail);
    expect(strings(r, "failures").join(" ")).toContain("answered HTTP 404");
  });

  it("fails tracking parameters when the page declares no canonical", async () => {
    const link = "https://example.com/a?utm_source=rss";
    const { result } = run({
      feed: rss(
        `<item><title>A</title><guid>https://example.com/a</guid><link>${link}</link></item>`,
      ),
      items: { [link]: "<html><head></head><body>x</body></html>" },
    });
    const r = await result;
    expect(r.status).toBe(CheckStatus.Fail);
    expect(strings(r, "failures").join(" ")).toContain(
      "carries utm_source and the page declares no canonical",
    );
  });

  it("passes a tracking link the page itself names as canonical", async () => {
    const link = "https://example.com/a?ref=feed";
    const { result } = run({
      feed: rss(
        `<item><title>A</title><guid>https://example.com/a</guid><link>${link}</link></item>`,
      ),
      items: { [link]: itemPage(link) },
    });
    expect((await result).status).toBe(CheckStatus.Pass);
  });

  it("fails an Atom entry with two atom:id elements", async () => {
    const { result } = run({
      feed: atom(
        entry(
          "https://example.com/a",
          "<id>https://example.com/dup</id><summary>S.</summary>",
        ),
      ),
      feedType: "application/atom+xml",
      items: CLEAN_ITEMS,
    });
    expect(strings(await result, "failures").join(" ")).toContain(
      "2 atom:id elements",
    );
  });

  it("fails an Atom entry with no atom:updated", async () => {
    const { result } = run({
      feed: atom(entry("https://example.com/a", "<summary>S.</summary>", 0)),
      feedType: "application/atom+xml",
      items: CLEAN_ITEMS,
    });
    expect(strings(await result, "failures").join(" ")).toContain(
      "0 atom:updated elements",
    );
  });

  it("requires a summary beside Base64 content but not beside +xml content", async () => {
    const bin = await run({
      feed: atom(
        entry(
          "https://example.com/a",
          '<content type="image/png">iVBORw0KGgo=</content>',
        ),
      ),
      feedType: "application/atom+xml",
      items: CLEAN_ITEMS,
    }).result;
    expect(strings(bin, "failures").join(" ")).toContain(
      'type="image/png", so RFC 4287 requires an atom:summary',
    );
    const svg = await run({
      feed: atom(
        entry(
          "https://example.com/a",
          '<content type="image/svg+xml"><svg/></content>',
        ),
      ),
      feedType: "application/atom+xml",
      items: CLEAN_ITEMS,
    }).result;
    expect(strings(svg, "failures").join(" ")).not.toContain("atom:summary");
  });

  it("checks identity on the newest twenty entries only", async () => {
    const entries = Array.from({ length: 25 }, (_v, i) =>
      entry(`https://example.com/p${i}`, "<summary>S.</summary>"),
    ).join("");
    const items = Object.fromEntries(
      Array.from({ length: 25 }, (_v, i) => [
        `https://example.com/p${i}`,
        itemPage(`https://example.com/p${i}`),
      ]),
    );
    const r = await run({
      feed: atom(entries),
      feedType: "application/atom+xml",
      items,
    }).result;
    expect(r.details?.["entriesChecked"]).toBe(20);
  });

  it("parses through the result schema on pass and fail", async () => {
    const pass = await run({
      feed: CLEAN_ATOM,
      feedType: "application/atom+xml",
      items: CLEAN_ITEMS,
    }).result;
    const fail = await run({
      feed: CLEAN_ATOM,
      feedType: "text/html",
      items: CLEAN_ITEMS,
    }).result;
    for (const r of [pass, fail]) {
      expect(() => AuditResultSchema.parse(r)).not.toThrow();
    }
  });

  it("does not throw on a truncated feed", async () => {
    const r = await run({
      feed: '<?xml version="1.0"?><rss version="2.0"><channel><item><title>A',
    }).result;
    expect(r).toBeDefined();
  });
});
