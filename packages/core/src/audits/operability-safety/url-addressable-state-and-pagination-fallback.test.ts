import { describe, it, expect, vi } from "vitest";
import { AuditResultSchema } from "#core/schemas";
import { UrlAddressableStateAndPaginationFallbackAudit } from "./url-addressable-state-and-pagination-fallback";
import {
  mockPageContext,
  mockCheckContext,
  mockFetchResult,
} from "#core/__tests__/test-utils";
import { expectNotApplicableOnEmpty } from "#core/tests/na-contract";
import type { CheckContext } from "#core/check-context";
import type { FetchOptions } from "#core/fetcher";
import {
  AuditTier,
  CheckStatus,
  EvidenceGrade,
  ScoreDisplayMode,
} from "#core/types";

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

const LISTING_URL = "https://example.com/collections/mugs";

/** N product cards, enough for the listing detector and for a count. */
const items = (n: number, offset = 0) =>
  Array.from(
    { length: n },
    (_v, i) =>
      `<div class="product-card"><a href="/p/${i + offset}">Mug ${i + offset}</a></div>`,
  ).join("");

/** A listing page whose only variable is the affordance under test. */
function listing(
  affordance: string,
  head = "",
  body = items(20),
): CheckContext {
  return mockCheckContext([
    mockPageContext(
      LISTING_URL,
      `<html><head>${head}</head><body><div class="product-grid">${body}</div>${affordance}</body></html>`,
      1,
    ),
  ]);
}

describe("UrlAddressableStateAndPaginationFallbackAudit", () => {
  const audit = new UrlAddressableStateAndPaginationFallbackAudit();

  it("is notApplicable on an empty site", async () => {
    await expectNotApplicableOnEmpty(audit);
  });

  it("passes href pagination and reports the deepest item index reachable by URL", async () => {
    const result = await audit.audit(
      listing(
        '<nav class="pagination"><a href="?page=2">2</a><a href="?page=3">3</a></nav>',
      ),
    );
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toContain("60");
  });

  it('passes a listing whose only pagination is <link rel="next">', async () => {
    const result = await audit.audit(
      listing("", '<link rel="next" href="?page=2">'),
    );
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("fails a listing whose only affordance is an infinite-scroll sentinel", async () => {
    const result = await audit.audit(
      listing('<div class="infinite-sentinel"></div>'),
    );
    expect(result.status).toBe(CheckStatus.Fail);
  });

  // A button is a discrete action, so it beats a scroll sentinel; it still
  // needs a click per page, so it loses to an href.
  it("orders href pagination above a Load more button above a scroll sentinel", async () => {
    const href = await audit.audit(
      listing('<nav class="pagination"><a href="?page=2">2</a></nav>'),
    );
    const button = await audit.audit(
      listing('<button class="load-more">Load more</button>'),
    );
    const sentinel = await audit.audit(
      listing('<div class="infinite-sentinel"></div>'),
    );
    expect(button.status).toBe(CheckStatus.Warn);
    expect(href.score).toBeGreaterThan(button.score);
    expect(button.score).toBeGreaterThan(sentinel.score);
  });

  it("fails when a declared total dwarfs the items in the initial HTML", async () => {
    const schema = `<script type="application/ld+json">${JSON.stringify({
      "@context": "https://schema.org",
      "@type": "ItemList",
      numberOfItems: 100,
    })}</script>`;
    const result = await audit.audit(listing("", schema));
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("100");
    expect(result.message).toContain("20");
  });

  it("reports a facet as client-only when the filtered URL returns the same page", async () => {
    const html = `<html><head></head><body><div class="product-grid">${items(20)}</div><nav class="pagination"><a href="?page=2">2</a></nav><a class="facet" href="?colour=red">Red</a></body></html>`;
    const ctx = mockCheckContext([mockPageContext(LISTING_URL, html, 1)]);
    ctx.fetch = async (_options: FetchOptions) => {
      const result = mockFetchResult(html, 200, "text/html");
      return result;
    };
    const result = await audit.audit(ctx);
    expect(result.details?.["clientOnlyFacets"]).toBe(1);
  });

  it("accepts a facet whose filtered URL returns a different item count", async () => {
    const html = `<html><head></head><body><div class="product-grid">${items(20)}</div><nav class="pagination"><a href="?page=2">2</a></nav><a class="facet" href="?colour=red">Red</a></body></html>`;
    const filtered = `<html><head></head><body><div class="product-grid">${items(4)}</div></body></html>`;
    const ctx = mockCheckContext([mockPageContext(LISTING_URL, html, 1)]);
    ctx.fetch = async (_options: FetchOptions) =>
      mockFetchResult(filtered, 200, "text/html");
    const result = await audit.audit(ctx);
    expect(result.details?.["clientOnlyFacets"]).toBe(0);
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("is notApplicable when the site has no listing page", async () => {
    const ctx = mockCheckContext([
      mockPageContext(
        "https://example.com/about",
        "<html><body><p>About us.</p></body></html>",
        1,
      ),
    ]);
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.NotApplicable);
  });

  // Tabs and modals need a live browser to click. The audit must not claim them.
  it("does not promise the headless tab and modal extension", () => {
    const { meta } = UrlAddressableStateAndPaginationFallbackAudit;
    expect(meta.description).not.toContain("modal");
    expect(meta.evidenceGrade).toBe(EvidenceGrade.B);
    expect(meta.tier).toBe(AuditTier.Scored);
    expect(meta.scoreDisplayMode).toBe(ScoreDisplayMode.Ternary);
  });
});

describe("UrlAddressableStateAndPaginationFallbackAudit — evidence pass 2026-12-24", () => {
  const audit = new UrlAddressableStateAndPaginationFallbackAudit();

  it("warns on a listing that pages only through a Load more button", async () => {
    const result = await audit.audit(
      listing('<button class="btn">Load more</button>'),
    );
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain('"Load more" button');
    expect(result.details?.["buttonOnly"]).toBe(1);
  });

  it("reads /page/N paths as href pagination", async () => {
    const result = await audit.audit(
      listing(
        '<nav><a href="/collections/mugs/page/2">2</a><a href="/collections/mugs/page/5">5</a></nav>',
      ),
    );
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.details?.["deepestIndex"]).toBe(100);
  });

  it("passes a declared total when href pagination reaches it", async () => {
    const result = await audit.audit(
      listing('\n<p>1,240 results</p>\n<a href="?page=62">62</a>'),
    );
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("does not fail a declared total within 1.5 times the rendered items", async () => {
    const at = (total: number) =>
      audit.audit(
        listing(`\n<p>${total} products</p>\n<button>Load more</button>`),
      );
    expect((await at(30)).status).toBe(CheckStatus.Warn);
    expect((await at(31)).status).toBe(CheckStatus.Fail);
  });

  it("reads numberOfItems from JSON-LD as the declared total", async () => {
    const head = `<script type="application/ld+json">${JSON.stringify({
      "@context": "https://schema.org",
      "@type": "ItemList",
      numberOfItems: 400,
    })}</script>`;
    const result = await audit.audit(listing("", head));
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("declares 400 item(s) and renders 20");
  });

  it("probes at most two facets and skips cross-origin and page-parameter links", async () => {
    const facets =
      '<a class="facet" href="?colour=red">r</a><a class="facet" href="?colour=blue">b</a><a class="facet" href="?colour=green">g</a><a class="facet" href="https://other.example.net/?c=1">x</a><a class="filter" href="?page=3">3</a>';
    const ctx = listing(`<a href="?page=2">2</a>${facets}`);
    const requests: string[] = [];
    ctx.fetch = async (o: FetchOptions) => {
      requests.push(o.url);
      return mockFetchResult(
        `<html><body>${items(3)}</body></html>`,
        200,
        "text/html",
      );
    };
    const result = await audit.audit(ctx);
    expect(requests).toHaveLength(2);
    expect(requests.every((u) => u.startsWith("https://example.com/"))).toBe(
      true,
    );
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("parses through AuditResultSchema on pass, warn and fail", async () => {
    for (const affordance of [
      '<a href="?page=2">2</a>',
      "<button>Load more</button>",
      '<div class="infinite-scroll-sentinel"></div>',
    ]) {
      const result = await audit.audit(listing(affordance));
      expect(() => AuditResultSchema.parse(result)).not.toThrow();
    }
  });

  it("does not throw on malformed hrefs, totals and JSON-LD", async () => {
    const head =
      '<script type="application/ld+json">{"numberOfItems":"lots"}</script>';
    for (const affordance of [
      '<a href="http://[::1?page=2">x</a><a class="facet" href="http://%%?c=1">y</a>',
      "<p>99999999999999 results</p>",
      '<a href="?page=Infinity">x</a><a href="?page=-3">y</a>',
    ]) {
      await expect(
        audit.audit(listing(affordance, head)),
      ).resolves.toBeDefined();
    }
  });
});
