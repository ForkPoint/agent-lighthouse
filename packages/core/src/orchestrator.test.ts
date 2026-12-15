import { vi } from "vitest";
import type { PageOverride } from "./types";
import {
  createFetcher,
  createFetcherWith,
  type FetchResult,
  type HttpExchange,
} from "./fetcher";
import { createRequestScheduler } from "./request-scheduler";

// ── Mocks ────────────────────────────────────────────────────────
// Shared, test-controlled URL → FetchResult map. The fetcher mock looks each
// requested URL up here, defaulting to a 404 so nothing escapes to the network.
const h = vi.hoisted(() => ({
  map: new Map<string, FetchResult>(),
  calls: [] as string[],
  /** How long a mocked fetch takes to answer; the budget tests raise it. */
  delayMs: 0,
  /** Only calls after this many are slow: 0 slows every call. */
  delayFromCall: 0,
  /** A host that accepts no connection: every request to it fails to connect. */
  deadHost: "",
  /** How many robots.txt requests fail to connect before the host answers. */
  robotsConnectFailures: 0,
  /** Calls after this many are held back as a stopped scheduler holds them: 0 never. */
  stopFromCall: 0,
}));

const CONNECT_TIMEOUT =
  "Connect Timeout Error (attempted address: example.com:443, timeout: 10000ms) (UND_ERR_CONNECT_TIMEOUT)";

/** What the real fetcher returns for a request its signal cut short. */
function abortedResult(url: string): FetchResult {
  return { ...notFound(url), status: 0, error: "This operation was aborted" };
}

function notFound(url: string): FetchResult {
  return {
    url,
    finalUrl: url,
    status: 404,
    headers: {},
    body: "",
    ttfbMs: 0,
    totalMs: 0,
    contentType: "",
    contentLength: 0,
  };
}

vi.mock("./fetcher", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./fetcher")>();
  return {
    // Keep the real splitCredentials (pure helper the orchestrator uses to
    // sanitize the scanned URL); only the network fetch is stubbed.
    ...actual,
    isSafeUrl: async () => true,
    createFetcher: vi.fn(() => ({
      fetch: async ({ url, signal }: { url: string; signal?: AbortSignal }) => {
        h.calls.push(url);
        const target = new URL(url);
        const connectFails =
          target.hostname === h.deadHost ||
          (target.pathname === "/robots.txt" && h.robotsConnectFailures-- > 0);
        if (connectFails)
          return { ...notFound(url), status: 0, error: CONNECT_TIMEOUT };
        if (h.stopFromCall > 0 && h.calls.length > h.stopFromCall)
          return { ...notFound(url), status: 0, error: HOST_STOPPED_MESSAGE };
        if (h.delayMs > 0 && h.calls.length > h.delayFromCall)
          await new Promise((resolve) => setTimeout(resolve, h.delayMs));
        if (signal?.aborted) return abortedResult(url);
        return h.map.get(url) ?? notFound(url);
      },
      summary: () => ({ requests: 0, statuses: {}, failures: {}, open: [] }),
    })),
  };
});

// Avoid spinning up jsdom for every page; the orchestrator only needs
// a resolved result object.
vi.mock("./audits/operability-safety/runner", () => ({
  runA11yForHtml: vi.fn(async () => ({})),
  A11Y_RULES: [],
}));

// Use the real audit runner by default, but keep it spy-able so a single test
// can inject crafted check results to exercise the report-assembly fallbacks.
vi.mock("./audit-runner", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./audit-runner")>();
  return { ...actual, runAudits: vi.fn(actual.runAudits) };
});

import { runScan } from "./orchestrator";
import { READINESS_VITAL_IDS } from "./readiness-vitals";
import type { ScanEvent } from "./progress";
import { defaultConfig } from "./audit-config";
import { SCAN_TIMEOUT_MS } from "./constants";
import { DOM_WORK_LIMITS } from "./contracts";
import { HOST_STOPPED_MESSAGE } from "./request-scheduler";
import { RequestAbortSource } from "./request-diagnostics";
import { runA11yForHtml } from "./audits/operability-safety/runner";
import { runAudits } from "./audit-runner";
import type { AuditRunResult } from "./audit-runner";
import { hydratePortableReport, toPortableReport } from "./portable-report";

// ── Helpers ──────────────────────────────────────────────────────

function ok(url: string, body: string, contentType = "text/html"): FetchResult {
  return {
    url,
    finalUrl: url,
    status: 200,
    headers: { "content-type": contentType },
    body,
    ttfbMs: 1,
    totalMs: 2,
    contentType,
    contentLength: body.length,
  };
}

function set(url: string, body: string, contentType = "text/html"): void {
  h.map.set(url, ok(url, body, contentType));
}

const PRODUCT_HTML = `<html><head>
  <script type="application/ld+json">{"@type":"Product","name":"Widget","sku":"S1","offers":{"@type":"Offer","price":"9.99","priceCurrency":"USD","availability":"InStock"}}</script>
</head><body><h1>Widget</h1></body></html>`;

const CATEGORY_HTML = `<html><head>
  <script type="application/ld+json">{"@type":"CollectionPage"}</script>
</head><body><h1>All</h1></body></html>`;

const CONTENT_HTML = `<html><body><main><h1>Hello</h1><p>Some content here.</p></main></body></html>`;

import { defaultOriginCache, computeOriginCacheKey } from "./origin-cache";
import {
  AttemptOutcome,
  AuditTier,
  CheckPriority,
  CheckStatus,
  ClassificationConfidence,
  EvidenceKey,
  FieldStatus,
  PageType,
  PageTypeSource,
  ScoreDisplayMode,
} from "./types";
import { PhaseId } from "./progress";
import { captureLogs } from "./tests/capture-logs";

beforeEach(() => {
  h.map.clear();
  h.calls.length = 0;
  h.delayMs = 0;
  h.delayFromCall = 0;
  h.deadHost = "";
  h.robotsConnectFailures = 0;
  h.stopFromCall = 0;
  defaultOriginCache.clear();
});

describe("portable scan output", () => {
  it.each([true, false])(
    "round-trips an offline scan (origin readable: %s)",
    async (readable) => {
      const url = "https://example.com/";
      if (readable) {
        set(
          url,
          `<html><body><main><h1>Example store</h1><p>${"Product information and shipping details. ".repeat(120)}</p></main></body></html>`,
        );
        set("https://example.com/robots.txt", "User-agent: *\nAllow: /");
      }
      const report = await runScan(url, { enforceEvidenceGate: false });
      if (readable) expect(report.overallScore).toEqual(expect.any(Number));
      else expect(report.overallScore).toBeNull();

      const original = JSON.stringify(report);
      const portable = toPortableReport(report);
      expect(portable.byteLength).toBeLessThan(Buffer.byteLength(original));
      expect(hydratePortableReport(portable)).toEqual(JSON.parse(original));
    },
  );
});

// ---------------------------------------------------------------------------
// Full scan with auto-discovery
// ---------------------------------------------------------------------------

describe("runScan — discovery", () => {
  const url = "https://example.com/";
  const product = `${url}products/widget`;
  const category = `${url}collections/all`;
  const article = `${url}news/release`;
  const readableText =
    "Our product and shipping information is easy to read. ".repeat(20);
  const homepage = (links: string) =>
    `<html><body><main><p>${readableText}</p>${links}</main></body></html>`;

  it("classifies the fetched contextual candidate from its own content", async () => {
    const candidate = `${url}oak-dining-chair.html`;
    set(
      url,
      homepage(`<article class="product-card" itemscope itemtype="https://schema.org/Product">
        <a href="/oak-dining-chair.html" itemprop="url">
          <img src="/chair.jpg" alt="Oak Dining Chair">
          <span itemprop="name">Oak Dining Chair</span>
        </a>
        <span itemprop="price">49.00</span><button>Add to cart</button>
      </article>`),
    );
    set(
      candidate,
      '<meta property="og:type" content="article"><article><h1>How to Restore a Chair</h1></article>',
    );

    const report = await runScan(url, { enforceEvidenceGate: false });

    expect(
      report.pagesScanned.map(({ url, pageType }) => [url, pageType]),
    ).toEqual([
      [url, PageType.Homepage],
      [candidate, PageType.Article],
    ]);
    expect(
      report.pageAttempts?.find((attempt) => attempt.url === candidate)?.source,
    ).toBe(PageTypeSource.Detected);
  });

  it("chooses one detected product, category and article from links and a fetched sitemap", async () => {
    set(
      url,
      homepage(`
        <a href="/products/widget#price">Widget</a>
        <a href="/products/second">Second product</a>
        <a href="/collections/all">Collection</a>
        <a href="https://elsewhere.test/news/release">Other site</a>
      `),
    );
    set(product, PRODUCT_HTML);
    set(category, CATEGORY_HTML);
    set(
      article,
      '<meta property="og:type" content="article"><article><h1>News</h1></article>',
    );
    set(
      `${url}sitemap.xml`,
      `<urlset><url><loc>${article}</loc></url></urlset>`,
      "application/xml",
    );
    const onEvent = vi.fn<(event: ScanEvent) => void>();
    const report = await runScan(url, { onEvent, enforceEvidenceGate: false });
    expect(
      report.pagesScanned.map(({ url, pageType }) => [url, pageType]),
    ).toEqual([
      [url, PageType.Homepage],
      [product, PageType.Product],
      [category, PageType.Category],
      [article, PageType.Article],
    ]);
    expect(report.pageAttempts).toHaveLength(4);
    expect(
      report.pageAttempts?.every((p) => p.source === PageTypeSource.Detected),
    ).toBe(true);
    expect(report.productFields).toBeUndefined();
    const offer = report.categories
      .flatMap((c) => c.checks)
      .find((c) => c.id === "agentic-commerce/offer-schema");
    expect(offer?.scoreDisplayMode).toBe(ScoreDisplayMode.Informative);
    expect(offer?.coverage?.selectedUrls).toEqual([product]);
    expect(onEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "phase:total",
        phase: PhaseId.FetchPages,
        totalUnits: 4,
      }),
    );
    const fetchProgress = onEvent.mock.calls.flatMap(([event]) =>
      event.type === "unit:done" && event.phase === PhaseId.FetchPages
        ? [[event.completed, event.total]]
        : [],
    );
    expect(fetchProgress).toEqual([
      [1, 1],
      [2, 4],
      [3, 4],
      [4, 4],
    ]);
  });

  it.each([{ pages: [] }, { pages: null }, { pageType: PageType.Homepage }])(
    "keeps explicit scope (%j)",
    async (options) => {
      set(url, homepage('<a href="/products/widget">Widget</a>'));
      const report = await runScan(url, options);
      expect(report.pageAttempts?.map((page) => page.url)).toEqual([url]);
    },
  );

  it("skips disallowed, query, credential, nofollow and cross-origin candidates", async () => {
    set(
      url,
      homepage(`
      <a href="/products/blocked">Blocked</a>
      <a href="/products/%62locked">Encoded blocked slug</a>
      <a href="/products/widget?action=add">Query</a>
      <a href="https://outside.test/products/widget">Other site</a>
      <a href="https://shop.example.com/products/widget">Subdomain</a>
      <a href="https://user:pass@example.com/products/credential">Credentials</a>
      <a href="/products/nofollow" rel="external nofollow">Nofollow</a>
      <a href="/products/widget">Widget</a>
    `),
    );
    set(
      `${url}robots.txt`,
      "User-agent: AgentLighthouse\nDisallow: /products/blocked",
      "text/plain",
    );
    set(product, PRODUCT_HTML);
    const report = await runScan(url);
    expect(report.pageAttempts?.map((page) => page.url)).toEqual([
      url,
      product,
    ]);
  });

  it("does not sample when robots cannot be read", async () => {
    set(url, homepage('<a href="/products/widget">Widget</a>'));
    const robots = `${url}robots.txt`;
    h.map.set(robots, { ...notFound(robots), status: 403 });
    const report = await runScan(url);
    expect(report.pageAttempts?.map((page) => page.url)).toEqual([url]);
  });

  it("uses the answered homepage origin, relative links and its mount path", async () => {
    const answered = "https://www.example.com/en-gb/";
    const listed = `${answered}products/widget`;
    const robots = `${url}robots.txt`;
    h.map.set(url, {
      ...ok(
        url,
        homepage(
          '<a href="/products/outside">Outside mount</a><a href="products/widget">Widget</a>',
        ),
      ),
      finalUrl: answered,
    });
    h.map.set(robots, {
      ...ok(robots, "User-agent: *\nAllow: /", "text/plain"),
      finalUrl: "https://www.example.com/robots.txt",
    });
    set(listed, PRODUCT_HTML);
    const report = await runScan(url);
    expect(report.pagesScanned.map((page) => page.url)).toEqual([url, listed]);
  });

  it.each([
    ["/en/", "https://example.com/en/products/widget"],
    ["https://outside.test/", undefined],
    ["http://[", product],
    ["data:text/plain,ignore", product],
    ["javascript:void(0)", product],
    ["VbScript:ignored", product],
    ["ftp://elsewhere.test/", undefined],
  ])(
    "resolves relative discovery candidates against the first document base %s",
    async (base, expected) => {
      set(
        url,
        homepage(
          `<base href="${base}"><base href="/ignored/"><a href="products/widget">Item</a>`,
        ),
      );
      if (expected) set(expected, PRODUCT_HTML);
      const report = await runScan(url);
      expect(report.pageAttempts?.map((a) => a.url)).toEqual(
        expected ? [url, expected] : [url],
      );
    },
  );

  it("keeps a discovered redirect as an unread attempt", async () => {
    set(url, homepage('<a href="/products/widget">Widget</a>'));
    h.map.set(product, {
      ...notFound(product),
      status: 302,
      headers: { location: "https://outside.test/products/redirected" },
    });
    const network = createFetcher();
    const fetch = vi.fn((request: Parameters<typeof network.fetch>[0]) =>
      network.fetch(request),
    );
    const report = await runScan(url, { fetcher: { ...network, fetch } });
    expect(fetch).toHaveBeenCalledWith(
      expect.objectContaining({ url: product, followRedirects: false }),
    );
    expect(report.pageAttempts?.[1]).toMatchObject({
      url: product,
      outcome: AttemptOutcome.Unread,
      status: 302,
    });
  });

  it("does not start optional requests after the caller cancels", async () => {
    set(url, homepage('<a href="/products/widget">Widget</a>'));
    const cancellation = new AbortController();
    const run = runScan(url, {
      signal: cancellation.signal,
      onEvent(event) {
        if (event.type === "phase:total" && event.phase === PhaseId.FetchPages)
          cancellation.abort(new Error("Stop before sampling"));
      },
    });
    await expect(run).rejects.toThrow("Stop before sampling");
    expect(h.calls).not.toContain(product);
  });

  it("uses the remaining scan budget to cap optional requests", async () => {
    set(url, homepage('<a href="/products/widget">Widget</a>'));
    let now = Date.parse("2026-10-10T12:00:00Z");
    const network = createFetcher();
    const fetch = vi.fn((request: Parameters<typeof network.fetch>[0]) =>
      network.fetch(request),
    );
    const report = await runScan(url, {
      fetcher: { ...network, fetch },
      now: () => now,
      timeoutMs: 20_000,
      onEvent(event) {
        if (event.type === "phase:total" && event.phase === PhaseId.FetchPages)
          now += 19_000;
      },
    });
    expect(fetch).toHaveBeenCalledWith(
      expect.objectContaining({
        url: product,
        followRedirects: false,
        timeout: 500,
      }),
    );
    expect(report.pageAttempts?.[1]?.url).toBe(product);
  });

  it("stops automatic sampling after a refusal and records the unread page", async () => {
    set(
      url,
      homepage(
        '<a href="/products/widget">Widget</a><a href="/collections/all">Collection</a>',
      ),
    );
    h.map.set(product, { ...notFound(product), status: 429 });
    const report = await runScan(url);
    expect(report.pageAttempts?.map((page) => page.url)).toEqual([
      url,
      product,
    ]);
    expect(report.pageAttempts?.[1]).toMatchObject({
      outcome: AttemptOutcome.Unread,
      source: PageTypeSource.Detected,
      status: 429,
    });
  });
});

// ---------------------------------------------------------------------------
// Credential hygiene (basic-auth targets)
// ---------------------------------------------------------------------------

describe("runScan — credential hygiene", () => {
  it("scans a basic-auth URL but never echoes credentials into the report", async () => {
    const credUrl = "https://user:pass@example.com/";
    // The homepage is fetched with the credentialed URL (the fetcher converts
    // the userinfo into an Authorization header); mock keys on exactly that.
    set(
      credUrl,
      '<html><body><a href="https://example.com/about-page">A</a></body></html>',
    );
    set("https://example.com/about-page", CONTENT_HTML);

    const report = await runScan(credUrl);

    expect(report.url).toBe("https://example.com/");
    expect(report.domain).toBe("example.com");
    // Credentials must not leak anywhere into the serialized report.
    expect(JSON.stringify(report)).not.toContain("user:pass");
    expect(report.pagesScanned.every((p) => !p.url.includes("@"))).toBe(true);
    // The homepage is still present, under its credential-free URL.
    expect(
      report.pagesScanned.some((p) => p.url === "https://example.com/"),
    ).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Page overrides
// ---------------------------------------------------------------------------

describe("runScan — page overrides", () => {
  it("verifies the same fields for top-level and listed product declarations", async () => {
    const url = "https://example.com/widget";
    set(url, PRODUCT_HTML);
    const direct = await runScan(url, { pageType: PageType.Product });
    const listed = await runScan(url, {
      pages: [{ url, pageType: PageType.Product }],
    });
    expect(direct.productFields?.sku).toBe(FieldStatus.Found);
    expect(direct.productFields).toEqual(listed.productFields);
  });

  it("uses the first target declaration unless the top-level type overrides it", async () => {
    const url = "https://example.com/widget";
    set(url, PRODUCT_HTML);
    const pages = [
      { url: url + "/", pageType: PageType.Product },
      { url, pageType: PageType.Article },
    ];
    const report = await runScan(url, { pages });
    expect(report.conditions?.pageType.type).toBe(PageType.Product);
    expect(report.productFields?.sku).toBe(FieldStatus.Found);
    expect(
      (await runScan(url, { pages: pages.slice().reverse() })).productFields,
    ).toBeUndefined();
  });

  it("never verifies an overridden or unread product", async () => {
    const url = "https://example.com/widget";
    const pages = [{ url, pageType: PageType.Product }];
    expect((await runScan(url, { pages })).productFields).toBeUndefined();
    set(url, PRODUCT_HTML);
    expect(
      (await runScan(url, { pages, pageType: PageType.General })).productFields,
    ).toBeUndefined();
  });

  it("honours a product override, dedupes/normalizes, and runs field verification", async () => {
    const url = "https://example.com/";
    set(
      url,
      `<html><body>
        <a href="https://example.com/products/special">Special</a>
        <a href="https://example.com/blog/post">Blog</a>
      </body></html>`,
    );
    set("https://example.com/products/special", PRODUCT_HTML);
    set("https://example.com/blog/post", CONTENT_HTML);

    const overrides: PageOverride[] = [
      {
        url: "https://example.com/products/special",
        pageType: PageType.Product,
      },
      { url: "https://example.com/", pageType: PageType.General }, // homepage collision → skipped
      {
        url: "https://example.com/products/special/",
        pageType: PageType.General,
      }, // dup key → skipped
    ];

    const report = await runScan(url, { pages: overrides });

    const special = report.pagesScanned.find(
      (p) => p.url === "https://example.com/products/special",
    );
    expect(special).toBeDefined();
    expect(special?.pageType).toBe(PageType.Product);
    // The override URL must not be fetched twice via discovery.
    expect(
      report.pagesScanned.filter((p) => p.url.includes("/products/special")),
    ).toHaveLength(1);

    // A product override turns on field-level verification.
    expect(report.productFields).toBeDefined();
    expect(report.productFields?.sku).toBe(FieldStatus.Found);
  });
});

// ---------------------------------------------------------------------------
// Homepage unreachable
// ---------------------------------------------------------------------------

describe("runScan — homepage unreachable", () => {
  it("produces an empty page set when the homepage cannot be fetched", async () => {
    const url = "https://example.com/";
    // No entries set → homepage and every root file resolve to 404.

    const report = await runScan(url);

    expect(report.pagesScanned).toEqual([]);
    expect(report.productFields).toBeUndefined();
    // A scan that reached nothing makes no claim about the site. Reverting the
    // suppression puts a number back here, which is what this pins.
    expect(report.overallScore).toBeNull();
    expect(report.scoreTier).toBeNull();
    expect(report.scanValidity?.judgeable).toBe(false);
    expect(report.scanValidity?.unscoredReason).toBeTruthy();
    expect(typeof report.summary).toBe("string");
  });

  it("sends no more root files once robots.txt twice fails to connect", async () => {
    h.deadHost = "example.com";

    const report = await runScan("https://example.com/");

    expect(h.calls).toEqual([
      "https://example.com/robots.txt",
      "https://example.com/robots.txt",
      "https://example.com/",
    ]);
    expect(report.pagesScanned).toEqual([]);
    expect(report.overallScore).toBeNull();
  });

  it("fetches every root file after one connect failure on robots.txt", async () => {
    h.robotsConnectFailures = 1;
    set("https://example.com/", CONTENT_HTML);

    await runScan("https://example.com/");

    expect(h.calls.slice(0, 2)).toEqual([
      "https://example.com/robots.txt",
      "https://example.com/robots.txt",
    ]);
    expect(h.calls).toContain("https://example.com/llms.txt");
    expect(h.calls).toContain("https://example.com/.well-known/security.txt");
  });
});

// ---------------------------------------------------------------------------
// The evidence gate, end to end
// ---------------------------------------------------------------------------

describe("runScan — the evidence gate", () => {
  const url = "https://example.com/";
  /** A page an agent can read: comfortably over the word threshold. */
  const FULL_HTML = `<html><body><main><h1>Kettles</h1><p>${"copper kettle ".repeat(60)}</p></main></body></html>`;

  it("skips the audits it could not feed, and says why", async () => {
    set(url, '<html><body><div id="root"></div></body></html>');

    const report = await runScan(url);
    const checks = report.categories.flatMap((c) => c.checks);
    const gated = checks.filter((c) => c.tags?.includes("skipped:no-evidence"));

    expect(gated.length).toBeGreaterThan(0);
    expect(gated.every((c) => c.status === CheckStatus.NotApplicable)).toBe(
      true,
    );
    expect(gated[0]!.explanation).toContain("Not assessed");
  });

  it("still reports the shell itself: server-rendered is never gated", async () => {
    set(url, '<html><body><div id="root"></div></body></html>');

    const report = await runScan(url);
    const serverRendered = report.categories
      .flatMap((c) => c.checks)
      .find((c) => c.id === "content-extraction/server-rendered");

    expect(serverRendered?.status).toBe(CheckStatus.Fail);
    expect(serverRendered?.tags ?? []).not.toContain("skipped:no-evidence");
  });

  it("reports no score for a shell, rather than a flattering one", async () => {
    set(url, '<html><body><div id="root"></div></body></html>');

    const report = await runScan(url);

    expect(report.overallScore).toBeNull();
    expect(report.scoreTier).toBeNull();
    expect(report.scanValidity?.unscoredReason).toBeTruthy();
  });

  // A wall reaches `overallScore: null` by a different route than a shell: the
  // shell is judgeable and gets suppressed by the gated-mass escalation, while
  // a 403 denies `origin-reachable` outright. Pinning `judgeable: false` is what
  // keeps this test on the wall's path instead of re-pinning the shell's.
  it("reports no score for a site that refused the scanner", async () => {
    // The homepage answers with the wall, which is what a 403 storefront does.
    h.map.set(url, {
      url,
      finalUrl: url,
      status: 403,
      headers: { "cf-ray": "8a0f0000000-LHR", "content-type": "text/html" },
      body: "<html><body>Attention Required! | Cloudflare</body></html>",
      ttfbMs: 1,
      totalMs: 2,
      contentType: "text/html",
      contentLength: 58,
    });

    const report = await runScan(url);

    expect(report.overallScore).toBeNull();
    expect(report.scoreTier).toBeNull();
    expect(report.scanValidity?.judgeable).toBe(false);
    // The branch does not decide *whether* the score is suppressed — denying
    // `origin-reachable` also gates enough mass to trip the escalation — it
    // decides the wording. A walled site must be told it was walled, not handed
    // a percentage of registry mass, so pin the sentence and not just truthiness.
    expect(report.scanValidity?.unscoredReason).toContain("HTTP 403");
  });

  it("scores a page an agent can actually read", async () => {
    set(url, FULL_HTML);

    const report = await runScan(url);

    expect(typeof report.overallScore).toBe("number");
    expect(report.scanValidity?.judgeable).toBe(true);
    expect(report.scanValidity?.evidence[EvidenceKey.RenderedBody]).toBe(true);
  });

  it("keeps na out of the recommendations", async () => {
    set(url, '<html><body><div id="root"></div></body></html>');

    const report = await runScan(url);

    // `recommendations` is typed as advice, but the orchestrator fills it from
    // checks, so compare by id: nothing that ended `na` may appear.
    const naIds = new Set(
      report.categories
        .flatMap((c) => c.checks)
        .filter((c) => c.status === CheckStatus.NotApplicable)
        .map((c) => c.id),
    );
    const recommendedIds = (
      report.recommendations as unknown as Array<{ id?: string }>
    ).map((r) => r.id);
    expect(recommendedIds.filter((id) => id && naIds.has(id))).toEqual([]);
    expect(naIds.size).toBeGreaterThan(0);
  });
});

// ---------------------------------------------------------------------------
// No root files, only "other" discovery bucket
// ---------------------------------------------------------------------------

describe("runScan — evidence tier", () => {
  // Every registered audit declares a tier, and toCheckResult stamps it. If a
  // check ever reached a report without one, the advisory badge would silently
  // stop rendering.
  it("stamps a tier on every check in the report", async () => {
    const url = "https://example.com/";
    set(url, "<html><body><h1>Home</h1></body></html>");

    const report = await runScan(url);
    const all = report.categories.flatMap((c) => c.checks);

    expect(all.length).toBeGreaterThan(0);
    const tiers: readonly string[] = Object.values(AuditTier);
    expect(
      all.every((c) => c.tier !== undefined && tiers.includes(c.tier)),
    ).toBe(true);
  });
});

describe("runScan — category filter", () => {
  it("scans only the requested categories", async () => {
    const url = "https://example.com/";
    set(url, "<html><body><h1>Home</h1></body></html>");

    const report = await runScan(url, { categories: ["machine-discovery"] });

    expect(report.categories.map((c) => c.id)).toEqual(["machine-discovery"]);
  });

  it("excludes experimental audits unless asked for them", async () => {
    const url = "https://example.com/";
    set(url, "<html><body><h1>Home</h1></body></html>");

    const off = await runScan(url, { categories: ["access-crawl-control"] });
    const on = await runScan(url, {
      categories: ["access-crawl-control"],
      includeExperimental: true,
    });

    const ids = (r: typeof off) =>
      r.categories.flatMap((c) => c.checks).map((c) => c.id);
    // tdm-rep left the experimental tier in 9.0.0; ai-content-declaration is
    // the category's remaining experimental audit.
    expect(ids(off)).not.toContain(
      "access-crawl-control/ai-content-declaration",
    );
    expect(ids(on)).toContain("access-crawl-control/ai-content-declaration");
  });
});

describe("runScan — no root files", () => {
  it("discovers from internal links when there is no sitemap or llms.txt", async () => {
    const url = "https://example.com/";
    set(
      url,
      `<html><body><nav>
        <a href="/docs">Docs</a>
        <a href="/about-page">About</a>
      </nav></body></html>`,
    );
    set("https://example.com/docs", CONTENT_HTML);
    set("https://example.com/about-page", CONTENT_HTML);

    const report = await runScan(url);

    // Phase 5: single target page scanned.
    expect(report.pagesScanned).toHaveLength(1);
    expect(report.pagesScanned[0]?.url).toBe(url);
    expect(report.productFields).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// Sitemap-index fallback + non-root scan URL
// ---------------------------------------------------------------------------

describe("runScan — origin homepage evidence", () => {
  it("caches the homepage a homepage scan read, so a later scan of the origin reuses it", async () => {
    set("https://example.com/", CONTENT_HTML);
    set("https://example.com/shop", CONTENT_HTML);
    const spy = vi.mocked(runAudits);

    await runScan("https://example.com/");
    const cached = defaultOriginCache.get(
      computeOriginCacheKey("https://example.com/"),
    );
    expect(cached?.originHomepage?.status).toBe(200);

    // The second scan reads the origin from the cache, homepage included.
    spy.mockClear();
    await runScan("https://example.com/shop");
    const ctx = spy.mock.calls[0]?.[0];
    expect(ctx?.originEvidence?.cached).toBe(true);
    expect(ctx?.originEvidence?.originHomepage?.status).toBe(200);
  });

  it("hands the origin homepage to the audits", async () => {
    set("https://example.com/", CONTENT_HTML);
    set("https://example.com/shop", CONTENT_HTML);
    const spy = vi.mocked(runAudits);
    spy.mockClear();

    await runScan("https://example.com/shop");

    const ctx = spy.mock.calls[0]?.[0];
    expect(ctx?.originEvidence?.originHomepage?.status).toBe(200);
    expect(ctx?.originEvidence?.cached).toBe(false);
  });

  it("keys the origin cache by request headers", async () => {
    set("https://example.com/", CONTENT_HTML);

    await runScan("https://example.com/");
    await runScan("https://example.com/", {
      headers: { "User-Agent": "GPTBot/1.0" },
    });

    expect(
      h.calls.filter((u) => u === "https://example.com/robots.txt"),
    ).toHaveLength(2);
  });
});

describe("runScan — a scheduler stop during the audits", () => {
  const url = "https://example.com/";
  const FULL_HTML = `<html><body><main><h1>Kettles</h1><p>${"copper kettle ".repeat(60)}</p></main></body></html>`;

  it.each([403, 429])(
    "names the redirected robots response that stopped the homepage on HTTP %s",
    async (statusCode) => {
      const requestScheduler = createRequestScheduler();
      const exchanges: HttpExchange[] = [];
      const redirected = "https://www.example.com/robots.txt?private=example";
      const robots = "https://example.com/robots.txt";
      const transport = vi.fn(async (target: string) => ({
        statusCode: target === robots ? 302 : statusCode,
        headers: target === robots ? { location: redirected } : {},
        body: {
          async *[Symbol.asyncIterator]() {
            yield new Uint8Array();
          },
          async dump() {},
        },
      }));
      const fetcher = createFetcherWith(
        {
          requestScheduler,
          requestDiagnostics: true,
          readyRequestScheduling: true,
          onExchange: (exchange) => exchanges.push(exchange),
        },
        transport,
      );
      const report = await runScan(url, { fetcher, requestScheduler });

      expect(report.overallScore).toBeNull();
      expect(report.scanValidity?.unscoredReason).toContain(
        `The scheduler held back a homepage request after HTTP ${statusCode} at www.example.com/robots.txt.`,
      );
      expect(report.scanValidity?.unscoredReason).not.toContain("private");
      expect(transport.mock.calls.map(([target]) => target)).toEqual([
        robots,
        redirected,
      ]);
      const homepage = exchanges.find(
        (exchange) => exchange.request.url === url,
      );
      expect(homepage?.diagnostics).toMatchObject({
        abortSource: RequestAbortSource.Scheduler,
        created: false,
        responseHeaders: false,
      });
    },
  );

  it("reports no stop when every request was sent", async () => {
    set(url, FULL_HTML);
    const report = await runScan(url);
    expect(report.conditions?.requestStop).toEqual({
      stopped: false,
      reason: null,
      unsentCount: 0,
      affectedAuditCount: 0,
      affectedMass: 0,
    });
  });

  it("states what the audits lost and keeps the score", async () => {
    set(url, FULL_HTML);
    // Root files and the page are read; requests the audits make are held back.
    h.stopFromCall = 30;
    const report = await runScan(url);
    const stop = report.conditions?.requestStop;
    expect(stop?.stopped).toBe(true);
    expect(stop?.reason).toBeNull();
    expect(stop?.unsentCount).toBeGreaterThan(0);
    expect(stop?.affectedAuditCount).toBeGreaterThan(0);
    expect(stop?.affectedMass).toBeGreaterThan(0);
    // The audits that lost requests name them in their own coverage.
    const listed = report.categories
      .flatMap((category) => category.checks)
      .filter((check) => (check.coverage?.unsentUrls?.length ?? 0) > 0);
    expect(listed.length).toBeLessThanOrEqual(stop!.affectedAuditCount);
    expect(listed.length).toBeGreaterThan(0);
    expect(report.overallScore).not.toBeNull();
    expect(report.scanValidity?.unscoredReason).toBeUndefined();
  });
});

describe("runScan — the scan budget", () => {
  const url = "https://example.com/";
  const FULL_HTML = `<html><body><main><h1>Kettles</h1><p>${"copper kettle ".repeat(60)}</p></main></body></html>`;

  it("records the default budget on a scan that stayed inside it", async () => {
    set(url, FULL_HTML);

    const report = await runScan(url);

    expect(report.conditions?.budget).toMatchObject({
      limitMs: SCAN_TIMEOUT_MS,
      exhausted: false,
      skippedCount: 0,
    });
    expect(report.conditions?.budget?.elapsedMs).toBeGreaterThanOrEqual(0);
    expect(report.conditions?.budget?.elapsedMs).toBeLessThan(SCAN_TIMEOUT_MS);
    expect(report.conditions?.unscored.reasons["skipped-scan-budget"]).toBe(
      undefined,
    );
  });

  /**
   * Root files and the page answer at once, so the site is read; only the
   * requests the audits make themselves are slow. The budget then runs out
   * inside the audits phase, which is where a slow origin spends a scan.
   */
  function slowAudits(delayMs: number): void {
    set(url, FULL_HTML);
    h.delayFromCall = 30;
    h.delayMs = delayMs;
  }

  it("finishes with what it has when the budget runs out, and reports no score", async () => {
    // The budget must outlive phases 1 and 2, which are microtask-only plus
    // one small parse; 200 ms is two orders above what they take, so the
    // asserted shape — page read, audits cut — holds on a loaded runner.
    slowAudits(400);

    const report = await runScan(url, { timeoutMs: 200 });
    const checks = report.categories.flatMap((c) => c.checks);
    const cut = checks.filter((c) => c.tags?.includes("skipped:scan-budget"));

    expect(cut.length).toBeGreaterThan(0);
    expect(cut.every((c) => c.status === CheckStatus.NotApplicable)).toBe(true);
    expect(cut[0]!.explanation).toContain("The scan budget of 200 ms ran out.");
    expect(report.conditions?.budget).toMatchObject({
      limitMs: 200,
      exhausted: true,
      skippedCount: cut.length,
    });
    expect(report.conditions?.budget?.elapsedMs).toBeGreaterThanOrEqual(200);
    // The reasons map files advisory stubs under `informative`, so its
    // budget count is the scored subset of what the budget cut.
    const scoredCut =
      report.conditions?.unscored.reasons["skipped-scan-budget"];
    expect(scoredCut).toBeGreaterThan(0);
    expect(scoredCut).toBeLessThanOrEqual(cut.length);
    // The page was read, so the scan is judgeable; the budget is what cut it.
    expect(report.scanValidity?.judgeable).toBe(true);
    expect(report.overallScore).toBeNull();
    expect(report.scanValidity?.unscoredReason).toContain(
      "The scan budget of 200 ms ran out.",
    );
    expect(report.scanValidity?.unscoredReason).toContain("was never assessed");
  });

  it("sends no further request once the budget is gone", async () => {
    slowAudits(30);
    // Both runs bypass the origin cache, or the second one skips every root
    // file the first one stored and the comparison measures the cache.
    await runScan(url, { timeoutMs: 0, bypassOriginCache: true });
    const unbudgeted = h.calls.length;

    h.calls.length = 0;
    await runScan(url, { timeoutMs: 60, bypassOriginCache: true });
    const budgeted = h.calls.length;

    // The same scan, cut short: every request after the cut was never sent.
    expect(budgeted).toBeGreaterThan(0);
    expect(budgeted).toBeLessThan(unbudgeted);
  });

  it("refuses a budget that is not a non-negative number", async () => {
    set(url, FULL_HTML);
    await expect(runScan(url, { timeoutMs: -1 })).rejects.toThrow(RangeError);
    await expect(runScan(url, { timeoutMs: Number.NaN })).rejects.toThrow(
      RangeError,
    );
  });

  it("still throws for the caller's own cancellation", async () => {
    set(url, FULL_HTML);
    const cancel = new AbortController();
    cancel.abort();
    await expect(runScan(url, { signal: cancel.signal })).rejects.toThrow();
  });

  it("runs without a budget when asked", async () => {
    set(url, FULL_HTML);
    h.delayMs = 5;

    const report = await runScan(url, { timeoutMs: 0 });

    expect(report.conditions?.budget).toMatchObject({
      limitMs: 0,
      exhausted: false,
      skippedCount: 0,
    });
    expect(report.overallScore).not.toBeNull();
  });
});

describe("runScan — conditions name the target", () => {
  it("does not describe an override page as the target's page type", async () => {
    const target = "https://example.com/this-path-does-not-exist";
    set("https://example.com/", PRODUCT_HTML);

    const report = await runScan(target, {
      pages: [{ url: "https://example.com/", pageType: PageType.Product }],
    });

    expect(report.conditions?.url).toBe(target);
    expect(report.pagesScanned[0]?.url).toBe("https://example.com/");
    expect(report.conditions?.pageType.type).not.toBe("product");
    expect(report.conditions?.pageType.source).toBe(PageTypeSource.Detected);
  });
});

describe("runScan — non-root scan URL", () => {
  it.each([
    PageType.Product,
    PageType.Category,
    PageType.Article,
    PageType.General,
  ])(
    "scores a readable %s target without a scanned homepage",
    async (pageType) => {
      const url = `https://example.com/${pageType}/item`;
      set(
        url,
        `<html><head><link rel="canonical" href="${url}"></head><body><main><h1>Item</h1><p>${"Readable item details. ".repeat(60)}</p></main></body></html>`,
      );

      const report = await runScan(url, { pageType });
      expect(report.pagesScanned).toEqual([
        {
          url,
          pageType,
          classification: {
            type: pageType,
            source: PageTypeSource.Declared,
            confidence: ClassificationConfidence.Strong,
            signals: [`declared:${pageType}`],
          },
        },
      ]);
      expect(report.scanValidity?.judgeable).toBe(true);
      expect(typeof report.overallScore).toBe("number");
      expect(report.scanValidity?.unscoredReason).toBeUndefined();
      const canonical = report.categories
        .flatMap((c) => c.checks)
        .find((c) => c.id === "access-crawl-control/canonical");
      expect(canonical?.status).toBe(CheckStatus.Pass);
      expect(canonical?.tags ?? []).not.toContain("skipped:no-evidence");
    },
  );

  it("scans a non-root target URL as the page unit", async () => {
    const url = "https://example.com/shop";
    set(
      url,
      `<html><body><a href="https://example.com/news/x">N</a></body></html>`,
    );
    set(
      "https://example.com/sitemap-index.xml",
      `<?xml version="1.0"?><urlset><url><loc>https://example.com/news/x</loc></url></urlset>`,
      "application/xml",
    );

    const report = await runScan(url);

    expect(report.pagesScanned).toHaveLength(1);
    expect(report.pagesScanned[0]?.url).toBe(url);
  });
});

// ---------------------------------------------------------------------------
// Discovery slot accounting with many overrides
// ---------------------------------------------------------------------------

describe("runScan — page overrides", () => {
  it("scans the target page plus any explicit user-supplied overrides", async () => {
    const url = "https://example.com/";
    set(url, `<html><body><nav><a href="/o1">O1</a></nav></body></html>`);
    for (const path of ["o1", "o2", "o3", "o4"]) {
      set(`https://example.com/${path}`, CONTENT_HTML);
    }

    const overrides: PageOverride[] = [
      { url: "https://example.com/o1", pageType: PageType.General },
      { url: "https://example.com/o2", pageType: PageType.General },
      { url: "https://example.com/o3", pageType: PageType.General },
      { url: "https://example.com/o4", pageType: PageType.General },
    ];

    const report = await runScan(url, { pages: overrides });

    // Target (1) + overrides (4) = 5 pages total.
    expect(report.pagesScanned).toHaveLength(5);
    expect(report.pagesScanned[0]?.url).toBe(url);
    expect(report.pagesScanned.map((p) => p.url)).toContain(
      "https://example.com/o1",
    );
  });
});

// ---------------------------------------------------------------------------
// Report-assembly fallbacks (crafted check results)
// ---------------------------------------------------------------------------

describe("runScan — report assembly fallbacks", () => {
  it("handles unknown priorities, unweighted passes and empty readiness prefixes", async () => {
    const url = "https://example.com/";
    set(url, CONTENT_HTML);

    const mk = (over: Record<string, unknown>) =>
      ({
        category: "misc",
        title: "t",
        description: "d",
        score: 0,
        scoreDisplayMode: ScoreDisplayMode.Binary,
        impact: "Low",
        fix: "f",
        explanation: "e",
        details: {},
        ...over,
      }) as unknown;

    const crafted: AuditRunResult = {
      checks: [
        mk({
          id: "m1",
          status: CheckStatus.Fail,
          priority: "mystery",
          score: 0,
        }),
        mk({
          id: "m2",
          status: CheckStatus.Fail,
          priority: "enigma",
          score: 0,
        }),
        mk({
          id: "m3",
          status: CheckStatus.Pass,
          priority: CheckPriority.Low,
          score: 1,
        }),
        mk({
          id: "m4",
          status: CheckStatus.Pass,
          priority: CheckPriority.Low,
          score: 1,
        }),
      ] as AuditRunResult["checks"],
      categories: [
        {
          id: "misc",
          name: "Misc",
          weight: 1,
          score: 50,
          checks: [],
          passCount: 2,
          warnCount: 0,
          failCount: 2,
        },
      ],
      overallScore: 50,
    };
    vi.mocked(runAudits).mockResolvedValueOnce(crafted);

    const report = await runScan(url);

    // Both fails surface as recommendations (sorted via the priority fallback).
    expect(report.recommendations).toHaveLength(2);
    // Both passes surface as top passes (sorted via the weight fallback).
    expect(report.topPasses).toHaveLength(2);
    // No access-crawl-control / content-extraction checks → those vitals are 0.
    expect(report.readinessVitals?.botAccessibility).toBe(0);
    expect(report.readinessVitals?.technical).toBe(0);
  });

  it("never lets an na check move a readiness vital", async () => {
    const url = "https://example.com/";

    const mk = (over: Record<string, unknown>) =>
      ({
        category: "misc",
        title: "t",
        description: "d",
        score: 0,
        scoreDisplayMode: ScoreDisplayMode.Binary,
        impact: "Low",
        fix: "f",
        explanation: "e",
        details: {},
        ...over,
      }) as unknown;

    // One passing check per vital, so each vital has real evidence to average.
    const applicable = [
      mk({
        id: "structured-data/service-schema",
        status: CheckStatus.Pass,
        priority: CheckPriority.Low,
        score: 1,
      }),
      mk({
        id: "machine-discovery/llms-txt-exists",
        status: CheckStatus.Pass,
        priority: CheckPriority.Low,
        score: 1,
      }),
      mk({
        id: "cp1",
        category: "access-crawl-control",
        status: CheckStatus.Pass,
        priority: CheckPriority.Low,
        score: 1,
      }),
      mk({
        id: "tr1",
        category: "content-extraction",
        status: CheckStatus.Pass,
        priority: CheckPriority.Low,
        score: 1,
      }),
    ];

    // The na stubs a real scan emits: status 'na' with the stub score of 0.
    const naStubs = [
      mk({
        id: "agentic-commerce/offer-schema",
        status: CheckStatus.NotApplicable,
        priority: CheckPriority.Low,
        score: 0,
      }),
      mk({
        id: "machine-discovery/llms-txt-structure",
        status: CheckStatus.NotApplicable,
        priority: CheckPriority.Low,
        score: 0,
      }),
      mk({
        id: "cp2",
        category: "access-crawl-control",
        status: CheckStatus.NotApplicable,
        priority: CheckPriority.Low,
        score: 0,
      }),
      mk({
        id: "tr2",
        category: "content-extraction",
        status: CheckStatus.NotApplicable,
        priority: CheckPriority.Low,
        score: 0,
      }),
    ];

    const run = async (checks: unknown[]) => {
      h.map.clear();
      set(url, CONTENT_HTML);
      vi.mocked(runAudits).mockResolvedValueOnce({
        checks: checks as AuditRunResult["checks"],
        categories: [],
        overallScore: 100,
      });
      return runScan(url);
    };

    const without = await run(applicable);
    const withNa = await run([...applicable, ...naStubs]);

    expect(without.readinessVitals).toEqual({
      commerce: 100,
      content: 100,
      botAccessibility: 100,
      technical: 100,
    });
    expect(withNa.readinessVitals).toEqual(without.readinessVitals);
    expect(withNa.readinessScore).toBe(without.readinessScore);
  });
});

// ---------------------------------------------------------------------------
// v2 vitals remap (Plan 3, Task 11)
// ---------------------------------------------------------------------------

describe("readiness vitals — v2 id translation", () => {
  it("every id the vitals name is a registered audit", () => {
    const registered = new Set(
      Object.values(defaultConfig.audits)
        .flat()
        .map((reg) => reg.meta.id),
    );
    const dangling = [
      ...READINESS_VITAL_IDS.commerce,
      ...READINESS_VITAL_IDS.content,
    ].filter((id) => !registered.has(id));
    expect(dangling).toEqual([]);
  });

  it("commerce names exactly the v2 ids of v1 3.8/3.14/3.21/3.22/3.23/3.24", () => {
    expect([...READINESS_VITAL_IDS.commerce].sort()).toEqual(
      [
        "structured-data/service-schema",
        "agentic-commerce/offer-schema",
        "agentic-commerce/product-identifiers",
        "structured-data/advanced-product-details",
        // 3.23 resolves through its Plan 4 merge target, 3.13.
        "structured-data/review-schema",
        "agentic-commerce/product-transaction-certainty",
      ].sort(),
    );
  });

  // Differential: the same evidence, once under its v1 ids and once under the
  // v2 ids Tasks 3–10 renamed it to, must produce identical vitals. The v1
  // column carries the v1 rules (numeric id lists, `crawler-permissions`
  // category); the v2 column is what the scanner emits today.
  it("a translated fixture scores the same as its pre-translation self", async () => {
    const url = "https://example.com/";

    // v1 id → v2 id, with the score the check reports on both sides.
    const rows = [
      // commerce (v1 3.8 / 3.14)
      {
        v1: "3.8",
        v2: "structured-data/service-schema",
        v2Category: "structured-data",
        score: 1,
      },
      {
        v1: "3.14",
        v2: "agentic-commerce/offer-schema",
        v2Category: "agentic-commerce",
        score: 0,
      },
      // content (v1 1.1 / 2.4)
      {
        v1: "1.1",
        v2: "machine-discovery/llms-txt-exists",
        v2Category: "machine-discovery",
        score: 1,
      },
      {
        v1: "2.4",
        v2: "answer-readiness/faq-sections",
        v2Category: "answer-readiness",
        score: 0.5,
      },
      // botAccessibility (v1 category `crawler-permissions`)
      {
        v1: "4.1",
        v2: "access-crawl-control/gptbot",
        v2Category: "access-crawl-control",
        score: 1,
      },
      {
        v1: "4.2",
        v2: "access-crawl-control/anthropic-ai",
        v2Category: "access-crawl-control",
        score: 0,
      },
    ];

    // Pre-translation expectations, computed with the v1 rules over the v1 column.
    const V1_COMMERCE = ["3.8", "3.14", "3.21", "3.22", "3.23", "3.24"];
    const V1_CONTENT = ["1.1", "2.4"];
    const mean = (scores: number[]) =>
      scores.length === 0
        ? 0
        : Math.round((scores.reduce((s, x) => s + x, 0) / scores.length) * 100);
    const expected = {
      commerce: mean(
        rows.filter((r) => V1_COMMERCE.includes(r.v1)).map((r) => r.score),
      ),
      content: mean(
        rows.filter((r) => V1_CONTENT.includes(r.v1)).map((r) => r.score),
      ),
      botAccessibility: mean(
        rows
          .filter((r) => r.v2Category === "access-crawl-control")
          .map((r) => r.score),
      ),
    };

    h.map.clear();
    set(url, CONTENT_HTML);
    vi.mocked(runAudits).mockResolvedValueOnce({
      checks: rows.map((r) => ({
        id: r.v2,
        category: r.v2Category,
        title: "t",
        description: "d",
        status:
          r.score === 1
            ? CheckStatus.Pass
            : r.score === 0
              ? CheckStatus.Fail
              : CheckStatus.Warn,
        score: r.score,
        scoreDisplayMode: ScoreDisplayMode.Binary,
        priority: CheckPriority.Low,
        impact: "Low",
        fix: "f",
        explanation: "e",
        details: {},
      })),
      categories: [],
      overallScore: 50,
    });

    const report = await runScan(url);
    expect(report.readinessVitals?.commerce).toBe(expected.commerce);
    expect(report.readinessVitals?.content).toBe(expected.content);
    expect(report.readinessVitals?.botAccessibility).toBe(
      expected.botAccessibility,
    );
  });

  it("technical reads the content-extraction category", async () => {
    const url = "https://example.com/";
    h.map.clear();
    set(url, CONTENT_HTML);
    vi.mocked(runAudits).mockResolvedValueOnce({
      checks: [
        {
          id: "content-extraction/single-h1",
          category: "content-extraction",
          title: "t",
          description: "d",
          status: CheckStatus.Warn,
          score: 0.5,
          scoreDisplayMode: ScoreDisplayMode.Binary,
          priority: CheckPriority.Low,
          impact: "Low",
          fix: "f",
          explanation: "e",
          details: {},
        },
        {
          // operability-safety no longer feeds a vital, so it must not move it.
          id: "operability-safety/security-header-hygiene",
          category: "operability-safety",
          title: "t",
          description: "d",
          status: CheckStatus.Fail,
          score: 0,
          scoreDisplayMode: ScoreDisplayMode.Binary,
          priority: CheckPriority.Low,
          impact: "Low",
          fix: "f",
          explanation: "e",
          details: {},
        },
      ],
      categories: [],
      overallScore: 50,
    });

    const report = await runScan(url);
    expect(report.readinessVitals?.technical).toBe(50);
  });
});

// ---------------------------------------------------------------------------
// Informative checks are advisory-only: they never drive user-facing lists
// ---------------------------------------------------------------------------

describe("runScan — informative checks stay out of recommendations and top lists", () => {
  it("omits informative checks from recommendations, topFails and topPasses", async () => {
    const url = "https://example.com/";
    set(url, CONTENT_HTML);

    const mk = (over: Record<string, unknown>) =>
      ({
        category: "misc",
        title: "t",
        description: "d",
        score: 0,
        scoreDisplayMode: ScoreDisplayMode.Binary,
        impact: "Low",
        fix: "f",
        explanation: "e",
        details: {},
        ...over,
      }) as unknown;

    const crafted: AuditRunResult = {
      checks: [
        mk({
          id: "info-fail",
          description: "info-fail-description",
          status: CheckStatus.Fail,
          priority: CheckPriority.Critical,
          score: 0,
          scoreDisplayMode: ScoreDisplayMode.Informative,
        }),
        mk({
          id: "real-fail",
          description: "real-fail-description",
          status: CheckStatus.Fail,
          priority: CheckPriority.High,
          score: 0,
        }),
        mk({
          id: "info-pass",
          status: CheckStatus.Pass,
          priority: CheckPriority.Low,
          score: 1,
          scoreDisplayMode: ScoreDisplayMode.Informative,
        }),
        mk({
          id: "real-pass",
          status: CheckStatus.Pass,
          priority: CheckPriority.Low,
          score: 1,
        }),
      ] as AuditRunResult["checks"],
      categories: [
        {
          id: "misc",
          name: "Misc",
          weight: 1,
          score: 50,
          checks: [],
          passCount: 2,
          warnCount: 0,
          failCount: 2,
        },
      ],
      overallScore: 50,
    };
    vi.mocked(runAudits).mockResolvedValueOnce(crafted);

    const report = await runScan(url);

    // `recommendations` is typed as CheckRecommendation (no `id`), so identify
    // the entries by their description instead.
    const recommendationDescriptions = report.recommendations.map(
      (r) => r.description,
    );
    expect(recommendationDescriptions).not.toContain("info-fail-description");
    expect(recommendationDescriptions).toContain("real-fail-description");

    expect(report.topFails.map((c) => c.id)).not.toContain("info-fail");
    expect(report.topFails.map((c) => c.id)).toContain("real-fail");

    const topPassIds = report.topPasses.map((c) => c.id);
    expect(topPassIds).not.toContain("info-pass");
    expect(topPassIds).toContain("real-pass");
  });
});

// ---------------------------------------------------------------------------
// Informative checks must not move readiness vitals / readinessScore
// ---------------------------------------------------------------------------

describe("runScan — informative checks stay out of readiness vitals", () => {
  it("adding a failing informative check leaves readinessVitals and readinessScore unchanged", async () => {
    const url = "https://example.com/";
    set(url, CONTENT_HTML);

    const mk = (over: Record<string, unknown>) =>
      ({
        category: "misc",
        title: "t",
        description: "d",
        status: CheckStatus.Pass,
        priority: CheckPriority.Low,
        score: 1,
        scoreDisplayMode: ScoreDisplayMode.Binary,
        impact: "Low",
        fix: "f",
        explanation: "e",
        details: {},
        ...over,
      }) as unknown;

    // Baseline: every vital-feeding check passes, so `content` (id list) and
    // `botAccessibility` (category prefix) both come out at 100.
    const baseChecks = [
      mk({
        id: "machine-discovery/llms-txt-exists",
        category: "content-structure",
      }),
      mk({
        id: "machine-discovery/llms-txt-structure",
        category: "content-structure",
      }),
      mk({ id: "cp-1", category: "access-crawl-control" }),
    ];

    const craft = (checks: unknown[]): AuditRunResult => ({
      checks: checks as AuditRunResult["checks"],
      categories: [
        {
          id: "misc",
          name: "Misc",
          weight: 1,
          score: 100,
          checks: [],
          passCount: checks.length,
          warnCount: 0,
          failCount: 0,
        },
      ],
      overallScore: 100,
    });

    vi.mocked(runAudits).mockResolvedValueOnce(craft(baseChecks));
    const baseline = await runScan(url);

    // Same run plus two failing informative checks — one on the id-list vital
    // (`content`), one on the category-prefix vital (`botAccessibility`).
    // Unfiltered they would drag both averages down.
    const withInformative = [
      ...baseChecks,
      mk({
        id: "machine-discovery/llms-txt-link-descriptions",
        category: "content-structure",
        status: CheckStatus.Fail,
        score: 0,
        scoreDisplayMode: ScoreDisplayMode.Informative,
      }),
      mk({
        id: "cp-2",
        category: "access-crawl-control",
        status: CheckStatus.Fail,
        score: 0,
        scoreDisplayMode: ScoreDisplayMode.Informative,
      }),
    ];

    vi.mocked(runAudits).mockResolvedValueOnce(craft(withInformative));
    const withInfo = await runScan(url);

    // Sanity: the baseline vitals are actually non-zero, so "unchanged" is a
    // real claim and not two empty objects matching by accident.
    expect(baseline.readinessVitals?.content).toBe(100);
    expect(baseline.readinessVitals?.botAccessibility).toBe(100);

    expect(withInfo.readinessVitals).toEqual(baseline.readinessVitals);
    expect(withInfo.readinessScore).toBe(baseline.readinessScore);
  });
});

// ---------------------------------------------------------------------------
// Progress events (options-bag API)
// ---------------------------------------------------------------------------

describe("runScan — progress events", () => {
  const url = "https://example.com/";

  beforeEach(() => {
    set(
      url,
      `<html><body><nav>
        <a href="/products/widget">W</a>
      </nav></body></html>`,
    );
    set("https://example.com/products/widget", PRODUCT_HTML);
  });

  it("emits an ordered, monotonic event stream through a full scan", async () => {
    const events: ScanEvent[] = [];
    const report = await runScan(url, {
      onEvent: (e) => events.push(e),
      enforceEvidenceGate: false,
    });

    expect(events[0]).toMatchObject({ type: "scan:start", url, fraction: 0 });
    expect(events.at(-1)).toMatchObject({
      type: "scan:done",
      score: report.overallScore,
      fraction: 1,
      durationMs: expect.any(Number),
    });

    // Phases run in order, each bracketed by phase:start / phase:done.
    const phaseStarts = events
      .filter((e) => e.type === "phase:start")
      .map((e) => e.phase);
    const phaseDones = events
      .filter((e) => e.type === "phase:done")
      .map((e) => e.phase);
    const order = ["fetch-root", "fetch-pages", "analyze", "audits", "report"];
    expect(phaseStarts).toEqual(order);
    expect(phaseDones).toEqual(order);

    // fetch-root emits one unit:done per fetched root file.
    const rootUnits = events.filter(
      (e) => e.type === "unit:done" && e.phase === PhaseId.FetchRoot,
    );
    const rootStart = events.find(
      (e) => e.type === "phase:start" && e.phase === PhaseId.FetchRoot,
    )!;
    expect(rootStart).toMatchObject({ totalUnits: rootUnits.length });
    expect(rootUnits.length).toBeGreaterThan(20);

    // audits phase: every runnable audit settles into exactly one unit event.
    const auditsStart = events.find(
      (e) => e.type === "phase:start" && e.phase === PhaseId.Audits,
    )!;
    const auditUnits = events.filter(
      (e) =>
        (e.type === "unit:done" || e.type === "unit:fail") &&
        e.phase === PhaseId.Audits,
    );
    expect(auditsStart).toMatchObject({ totalUnits: auditUnits.length });
    expect(auditUnits.length).toBeGreaterThan(100);

    // fraction is monotonic non-decreasing, elapsedMs always present.
    let prev = -1;
    for (const e of events) {
      expect(e.fraction).toBeGreaterThanOrEqual(prev);
      expect(e.elapsedMs).toBeGreaterThanOrEqual(0);
      prev = e.fraction;
    }
  });
});

// ---------------------------------------------------------------------------
// A robots.txt the caller already fetched
// ---------------------------------------------------------------------------

describe("runScan — prefetched robots.txt", () => {
  it("uses the response the caller passed instead of asking the origin again", async () => {
    const url = "https://robots.example.com/";
    set(
      url,
      '<html lang="en"><body><main><h1>Home</h1><p>Text.</p></main></body></html>',
    );
    // The origin would answer with an empty file. The caller's copy carries a
    // crawl-delay, so a scan that re-fetched would report the empty one.
    const robotsUrl = "https://robots.example.com/robots.txt";
    h.map.set(
      robotsUrl,
      ok(robotsUrl, "User-agent: *\nAllow: /\n", "text/plain"),
    );
    const prefetched = ok(
      robotsUrl,
      "User-agent: *\nCrawl-delay: 10\n",
      "text/plain",
    );

    const report = await runScan(url, { robotsTxt: prefetched });
    const crawlDelay = report.categories
      .flatMap((c) => c.checks)
      .find((c) => c.id === "access-crawl-control/crawl-delay")!;
    expect(crawlDelay.explanation).toContain("Crawl-delay");
  });
});

describe("runScan — mounted site sitemap scope", () => {
  it.each([undefined, "homepage"] as const)(
    "scopes discovery and samples with pageType %s",
    async (pageType) => {
      const url = "https://example.com/project/";
      set(
        url,
        '<header><a href="/project/">Home</a></header><main>Project home.</main>',
      );
      set(
        "https://example.com/sitemap.xml",
        "<urlset><url><loc>https://example.com/other-project/post/</loc><lastmod>2025-01-01</lastmod></url></urlset>",
        "application/xml",
      );
      set(
        "https://example.com/project/sitemap.xml",
        "<urlset><url><loc>https://example.com/project/page/</loc><lastmod>2025-01-01</lastmod></url></urlset>",
        "application/xml",
      );
      set(
        "https://example.com/project/page/",
        '<meta property="article:modified_time" content="2025-01-01"><p>Page</p>',
      );
      set(
        "https://example.com/other-project/post/",
        '<meta property="article:modified_time" content="2020-01-01"><p>Sibling</p>',
      );
      const report = await runScan(url, {
        pageType,
        categories: ["machine-discovery"],
        enforceEvidenceGate: false,
      });
      const checks = report.categories.flatMap((category) => category.checks);
      expect(
        checks.find((check) => check.id === "machine-discovery/sitemap-exists")
          ?.status,
      ).toBe(CheckStatus.Pass);
      expect(
        checks.find(
          (check) =>
            check.id === "machine-discovery/sitemap-lastmod-verifiability",
        )?.status,
      ).toBe(CheckStatus.Pass);
      expect(h.calls).toContain("https://example.com/project/page/");
      expect(h.calls).not.toContain("https://example.com/other-project/post/");
      expect(h.calls).toContain("https://example.com/robots.txt");
      expect(h.calls).not.toContain("https://example.com/project/robots.txt");
      expect(vi.mocked(runAudits).mock.calls.at(-1)?.[0].siteRootUrl).toBe(url);
    },
  );

  it("does not treat an ordinary content-page directory as a site root", async () => {
    const url = "https://example.com/project/article/";
    set(
      url,
      '<header><a href="/project/">Home</a></header><article>A post</article>',
    );
    await runScan(url, {
      categories: ["machine-discovery"],
      enforceEvidenceGate: false,
    });
    expect(
      vi.mocked(runAudits).mock.calls.at(-1)?.[0].siteRootUrl,
    ).toBeUndefined();
    expect(h.calls).not.toContain(`${url}sitemap.xml`);
  });
});

it("does not reuse one mount's sitemap scope for a sibling with cached origin evidence", async () => {
  for (const name of ["one", "two"]) {
    const url = `https://example.com/${name}/`;
    set(url, `<header><a href="/${name}/">Home</a></header>`);
    set(
      `${url}sitemap.xml`,
      `<urlset><url><loc>${url}page</loc></url></urlset>`,
      "application/xml",
    );
    await runScan(url, {
      categories: ["machine-discovery"],
      enforceEvidenceGate: false,
    });
    expect(vi.mocked(runAudits).mock.calls.at(-1)?.[0].siteRootUrl).toBe(url);
    expect(h.calls).toContain(`${url}sitemap.xml`);
    expect(
      vi.mocked(runAudits).mock.calls.at(-1)?.[0].originEvidence?.cached,
    ).toBe(name === "two");
  }
});

describe("runScan — v7 article scope", () => {
  const articleIds = [
    "content-extraction/article-element",
    "structured-data/article-schema",
    "structured-data/author-schema",
    "structured-data/speakable-schema",
    // meta-author left this list on 2026-10-18: the tag is site-wide, so it
    // now runs on every page type.
    "answer-readiness/named-author",
    "answer-readiness/author-page",
    "answer-readiness/author-same-as",
    "answer-readiness/publication-date",
    "answer-readiness/last-modified-schema",
    "answer-readiness/dates-on-content",
    "answer-readiness/first-paragraph-answers",
  ];
  const html = `<html lang="en"><body><main><h1>Guide</h1><p>${"Useful guide text. ".repeat(60)}</p></main></body></html>`;
  it.each([undefined, PageType.General])(
    "keeps general pages outside article obligations for %s",
    async (pageType) => {
      const url = "https://example.com/privacy";
      set(url, html);
      const report = await runScan(url, {
        pageType,
        includeExperimental: true,
      });
      const checks = report.categories.flatMap((c) => c.checks);
      const articleChecks = checks.filter((c) => articleIds.includes(c.id));
      expect(articleChecks).toHaveLength(articleIds.length);
      for (const check of articleChecks) {
        expect(check.status, check.id).toBe(CheckStatus.NotApplicable);
        expect(check.tags, check.id).toContain("skipped:page-type");
      }
      expect(
        checks.find((c) => c.id === "content-extraction/language-attribute")
          ?.status,
      ).toBe(CheckStatus.Pass);
      expect(report.pagesScanned[0]!.classification?.type).toBe(
        PageType.General,
      );
    },
  );
  it.each([false, true])(
    "keeps missing-schema findings visible; explicit article = %s",
    async (declared) => {
      const url = "https://example.com/story";
      set(
        url,
        html.replace(
          '<html lang="en">',
          '<html lang="en"><head><meta property="og:type" content="article"></head>',
        ),
      );
      const report = await runScan(
        url,
        declared ? { pageType: PageType.Article } : {},
      );
      const check = report.categories
        .flatMap((c) => c.checks)
        .find((c) => c.id === "structured-data/article-schema");
      expect(check?.status).toBe(CheckStatus.Fail);
      expect(check?.scoreDisplayMode).toBe(
        declared ? "ternary" : "informative",
      );
      expect(check?.tags ?? []).not.toContain("skipped:no-evidence");
      expect(report.conditions?.pageType).toEqual({
        type: "article",
        source: declared ? "declared" : "detected",
        confidence: ClassificationConfidence.Strong,
        signals: [declared ? "declared:article" : "article-open-graph"],
      });
      expect(report.pagesScanned[0]!.classification).toEqual(
        report.conditions?.pageType,
      );
    },
  );
  it("does not invent homepage purpose for an unread target", async () => {
    const report = await runScan("https://example.com/unread");
    expect(report.conditions?.pageType).toEqual({
      type: PageType.General,
      source: PageTypeSource.Detected,
      confidence: ClassificationConfidence.Unknown,
      signals: ["page-unread"],
    });
  });
});

describe("runScan — selected page evidence and mixed scope", () => {
  const text = "Readable article text with useful detail. ".repeat(60);
  const article = `<html><head><meta property="og:type" content="article"></head><body><main><h1>Story</h1><p>${text}</p></main></body></html>`;

  it("reports a failed declared fetch beside the detected article finding", async () => {
    const url = "https://example.com/story";
    set(url, article);
    const report = await runScan(url, {
      pages: [
        { url: "https://example.com/missing", pageType: PageType.Article },
      ],
    });
    const check = report.categories
      .flatMap((c) => c.checks)
      .find((c) => c.id === "structured-data/article-schema")!;
    expect(check.status).toBe(CheckStatus.NotApplicable);
    expect(check.tags).toContain("skipped:no-evidence");
    expect(check.advisoryResults?.[0]).toMatchObject({
      status: CheckStatus.Fail,
      scoreDisplayMode: ScoreDisplayMode.Informative,
    });
    expect(check.coverage?.unreadUrls).toEqual(["https://example.com/missing"]);
    expect(report.pageAttempts).toContainEqual({
      url: "https://example.com/missing",
      pageType: PageType.Article,
      source: PageTypeSource.Declared,
      outcome: AttemptOutcome.Unread,
      status: 404,
    });
    expect(report.pagesScanned.map((p) => p.url)).toEqual([url]);
  });

  it("records the URL that answered when a redirect moved the page", async () => {
    const url = "https://example.com";
    const moved = "https://www.example.com/home";
    h.map.set(url, { ...ok(url, CONTENT_HTML), finalUrl: moved });
    const report = await runScan(url);
    expect(report.pageAttempts).toEqual([
      expect.objectContaining({ url, status: 200, finalUrl: moved }),
    ]);
  });

  it("leaves finalUrl out when only a trailing slash or credentials differ", async () => {
    const url = "https://user:pass@example.com";
    h.map.set(url, {
      ...ok(url, CONTENT_HTML),
      finalUrl: "https://example.com/",
    });
    const report = await runScan(url);
    expect(report.pageAttempts?.[0]).not.toHaveProperty("finalUrl");
  });

  it("keeps one result, progress event and trace per registered audit", async () => {
    const url = "https://example.com/story";
    const declared = "https://example.com/declared";
    set(url, article);
    set(declared, article);
    const traces: import("./audit-trace").AuditTrace[] = [];
    const events: import("./progress").ScanEvent[] = [];
    const report = await runScan(url, {
      pages: [{ url: declared, pageType: PageType.Article }],
      onAuditTrace: (t) => traces.push(t),
      onEvent: (e) => events.push(e),
      includeExperimental: true,
    });
    const checks = report.categories.flatMap((c) => c.checks);
    expect(traces).toHaveLength(checks.length);
    expect(new Set(traces.map((t) => t.id)).size).toBe(checks.length);
    expect(checks).toHaveLength(
      Object.values(defaultConfig.audits).flat().length,
    );
    const check = checks.find(
      (c) => c.id === "structured-data/article-schema",
    )!;
    expect(check.coverage?.inputUrls).toEqual([declared]);
    expect(check.advisoryResults?.[0]!.coverage?.inputUrls).toEqual([url]);
    const auditTrace = traces.find((t) => t.id === check.id)!;
    expect(auditTrace.advisoryResults?.[0]!.status).toBe(CheckStatus.Fail);
    // Tracker completion counts both executed and skipped registrations.
    const done = events.filter(
      (e) =>
        (e.type === "unit:done" || e.type === "unit:fail") &&
        e.phase === PhaseId.Audits,
    );
    expect(done).toHaveLength(checks.length);
  });
});

describe("runScan — DOM work limits", () => {
  const text = "Readable HTTP content with useful facts. ".repeat(20);
  const deepHtml = `<html><body>${"<div>".repeat(DOM_WORK_LIMITS.maxDepth + 10)}<p>${text}</p>${"</div>".repeat(DOM_WORK_LIMITS.maxDepth + 10)}</body></html>`;

  it("passes combined caller and budget cancellation to accessibility work", async () => {
    const controller = new AbortController();
    set("https://example.com/", PRODUCT_HTML);
    vi.mocked(runA11yForHtml).mockClear();
    await runScan("https://example.com/", {
      categories: ["operability-safety"],
      signal: controller.signal,
    });
    const signals = vi.mocked(runA11yForHtml).mock.calls.map((call) => call[3]);
    expect(signals.length).toBeGreaterThan(0);
    expect(signals.every((signal) => signal instanceof AbortSignal)).toBe(true);
    expect(signals.every((signal) => signal !== controller.signal)).toBe(true);
    controller.abort();
    expect(signals.every((signal) => signal?.aborted)).toBe(true);
  });

  it("skips deep HTTP DOM analysis before a11y and keeps real HTTP evidence", async () => {
    const url = "https://example.com/";
    const response = ok(url, deepHtml);
    response.headers["server"] = "akamaighost";
    h.map.set(url, response);
    vi.mocked(runA11yForHtml).mockClear();
    const report = await runScan(url, {
      categories: ["content-extraction"],
      timeoutMs: 0,
    });
    expect(report.pagesScanned).toEqual([]);
    expect(vi.mocked(runA11yForHtml)).not.toHaveBeenCalled();
    expect(report.pageAttempts).toMatchObject([
      { url, outcome: AttemptOutcome.Unread, status: 200 },
    ]);
    expect(report.scanValidity?.evidence[EvidenceKey.OriginReachable]).toBe(
      true,
    );
    expect(report.scanValidity?.evidence[EvidenceKey.UnblockedFetches]).toBe(
      true,
    );
    expect(report.wafProtection?.isBlocked).not.toBe(true);
    expect(report.overallScore).toBeNull();
    expect(report.scanValidity?.reasons[EvidenceKey.RenderedBody]).toContain(
      `deeper than ${DOM_WORK_LIMITS.maxDepth}`,
    );
    const server = report.categories
      .flatMap((category) => category.checks)
      .find((check) => check.id === "content-extraction/server-rendered");
    expect(server?.status).toBe(CheckStatus.NotApplicable);
    expect(server?.explanation).toContain("analysis limit");
  });

  it("keeps usable HTTP pages when one declared page exceeds the DOM limits", async () => {
    const url = "https://example.com/";
    const article = "https://example.com/article";
    set(url, `<html><body><h1>Home</h1><p>${text}</p></body></html>`);
    set(article, deepHtml);
    const report = await runScan(url, {
      pages: [{ url: article, pageType: PageType.Article }],
      categories: ["answer-readiness", "content-extraction"],
      timeoutMs: 0,
    });
    expect(report.pagesScanned.map((page) => page.url)).toEqual([url]);
    expect(
      report.pageAttempts?.find((page) => page.url === article),
    ).toMatchObject({ outcome: AttemptOutcome.Unread, status: 200 });
    const namedAuthor = report.categories
      .flatMap((category) => category.checks)
      .find((check) => check.id === "answer-readiness/named-author");
    expect(namedAuthor?.status).toBe(CheckStatus.NotApplicable);
    expect(namedAuthor?.explanation).toContain("analysis limit");
    expect(namedAuthor?.coverage?.unreadUrls).toContain(article);
    expect(report.scanValidity?.evidence[EvidenceKey.RenderedBody]).toBe(true);
  });
});

describe("runScan — gateway root", () => {
  const url = "https://example.com/";
  const target = "https://example.com/en/";
  const FULL_HTML = `<html><body><main><h1>Kettles</h1><p>${"copper kettle ".repeat(60)}</p></main></body></html>`;
  const gateway = (head: string): string =>
    `<html><head>${head}</head><body><h1>Brand</h1><p>Entering the store</p></body></html>`;

  it("reads the meta refresh target of a gateway root and scores the site", async () => {
    set(url, gateway(`<meta http-equiv="refresh" content="4;url=/en/">`));
    set(target, FULL_HTML);

    const report = await runScan(url);

    expect(h.calls).toContain(target);
    expect(report.pageAttempts?.map((page) => page.url)).toEqual([url, target]);
    expect(report.pagesScanned.map((page) => page.url)).toEqual([url, target]);
    expect(report.scanValidity?.evidence[EvidenceKey.RenderedBody]).toBe(true);
    expect(report.overallScore).not.toBeNull();
  });

  it("follows a same-origin canonical when the gateway has no refresh", async () => {
    set(url, gateway(`<link rel="canonical" href="${target}">`));
    set(target, FULL_HTML);

    const report = await runScan(url);

    expect(report.pagesScanned.map((page) => page.url)).toContain(target);
  });

  it("does not leave the origin for a cross-origin target", async () => {
    set(
      url,
      gateway(
        `<meta http-equiv="refresh" content="0;url=https://other.example/">`,
      ),
    );

    const report = await runScan(url);

    expect(h.calls).not.toContain("https://other.example/");
    expect(report.pageAttempts?.map((page) => page.url)).toEqual([url]);
    expect(report.overallScore).toBeNull();
  });

  it("does not hop from a page with readable text", async () => {
    set(
      url,
      FULL_HTML.replace(
        "<html>",
        `<html><head><meta http-equiv="refresh" content="4;url=/en/"></head>`,
      ),
    );
    set(target, FULL_HTML);

    const report = await runScan(url);

    expect(h.calls).not.toContain(target);
    expect(report.pageAttempts?.map((page) => page.url)).toEqual([url]);
  });

  it("makes one hop only, even when the target is a gateway too", async () => {
    set(url, gateway(`<meta http-equiv="refresh" content="0;url=/en/">`));
    set(
      target,
      gateway(`<meta http-equiv="refresh" content="0;url=/en/home">`),
    );

    const report = await runScan(url);

    expect(h.calls).not.toContain("https://example.com/en/home");
    expect(report.overallScore).toBeNull();
  });

  it("counts the hop in the page-fetch progress", async () => {
    set(url, gateway(`<meta http-equiv="refresh" content="4;url=/en/">`));
    set(target, FULL_HTML);
    const events: ScanEvent[] = [];

    await runScan(url, { onEvent: (event) => events.push(event) });

    const fetched = events.filter(
      (event) =>
        event.type === "unit:done" && event.phase === PhaseId.FetchPages,
    );
    expect(fetched).toHaveLength(2);
  });
});

describe("runScan — burst-limit 428 on the homepage", () => {
  const url = "https://example.com/";
  const FULL_HTML = `<html><body><main><h1>Kettles</h1><p>${"copper kettle ".repeat(60)}</p></main></body></html>`;
  const throttled = (): FetchResult => ({
    ...notFound(url),
    status: 428,
    headers: { "retry-after": "1" },
  });

  it("retries the homepage once and reads it when the limit has passed", async () => {
    h.map.set(url, throttled());
    setTimeout(() => set(url, FULL_HTML), 200);

    const report = await runScan(url);

    expect(report.pageAttempts?.[0]).toMatchObject({ url, status: 200 });
    expect(report.overallScore).not.toBeNull();
  });

  it("reports a throttle, not a refusal, when the retry is limited too", async () => {
    h.map.set(url, throttled());

    const report = await runScan(url);

    expect(report.wafProtection).toMatchObject({
      isRateLimit: true,
      statusCode: 428,
    });
    expect(report.scanValidity?.unscoredReason).toContain("throttled");
  });
});

// The WAF verdict is about the pages the scan read. Walled or throttled root
// files beside a homepage that was read leave the scan unblocked.
describe("runScan — walled root files beside a read homepage", () => {
  const url = "https://example.com/";
  const FULL_HTML = `<html><body><main><h1>Kettles</h1><p>${"copper kettle ".repeat(60)}</p></main></body></html>`;
  const refused = (path: string, over: Partial<FetchResult>): void => {
    h.map.set(`https://example.com${path}`, {
      ...notFound(`https://example.com${path}`),
      ...over,
    });
  };

  it("reports no wall and scores the site", async () => {
    set(url, FULL_HTML);
    refused("/sitemap.xml", {
      status: 403,
      headers: { server: "cloudflare", "cf-ray": "abc" },
    });
    refused("/llms.txt", {
      status: 403,
      headers: { "x-datadome": "protected" },
    });
    refused("/robots.txt", { status: 429 });

    const report = await runScan(url);

    expect(report.wafProtection ?? null).toBeNull();
    expect(report.scanValidity?.evidence[EvidenceKey.UnblockedFetches]).toBe(
      true,
    );
    expect(report.overallScore).not.toBeNull();
  });
});

describe("runScan — logging", () => {
  it("names the scan and site on every line, and shares the id with the report", async () => {
    set("https://example.com/", CONTENT_HTML);
    const logs = captureLogs();
    let report;
    try {
      report = await runScan("https://user:secret@example.com/");
    } finally {
      logs.restore();
    }
    const lines = logs.lines;

    expect(lines.length).toBeGreaterThan(5);
    const scans = new Set(lines.map((l) => l["scan"]));
    expect([...scans]).toEqual([report.scanId]);
    expect(report.scanId).toMatch(/^[0-9a-f-]{36}$/);
    expect(lines.every((l) => l["site"] === "example.com")).toBe(true);
    expect(lines.filter((l) => JSON.stringify(l).includes("secret"))).toEqual(
      [],
    );
    const phases = lines.filter(
      (l) => l["component"] === "orchestrator" && l["msg"] === "Phase done",
    );
    expect(phases.map((l) => l["phase"])).toContain(PhaseId.Audits);
    const audits = lines.filter((l) => l["msg"] === "Audit finished");
    expect(audits.length).toBeGreaterThan(0);
    expect(audits.every((l) => l["phase"] === PhaseId.Audits)).toBe(true);
    expect(lines.at(-1)).toMatchObject({
      level: "info",
      component: "orchestrator",
      msg: "Scan finished",
      pages: expect.any(Number),
      budgetExhausted: false,
    });
  });

  it("uses the caller's scan id and logger", async () => {
    set("https://example.com/", CONTENT_HTML);
    const calls: Array<{
      level: string;
      fields: Record<string, unknown>;
      msg?: string;
    }> = [];
    const method =
      (level: string) =>
      (fields: Record<string, unknown> | string, msg?: string) => {
        calls.push(
          typeof fields === "string"
            ? { level, fields: {}, msg: fields }
            : { level, fields, ...(msg !== undefined && { msg }) },
        );
      };
    const target = {
      error: method("error"),
      warn: method("warn"),
      info: method("info"),
      debug: method("debug"),
      trace: method("trace"),
      child: () => target,
      isLevelEnabled: () => true,
    };
    const logs = captureLogs();
    let report;
    try {
      report = await runScan("https://example.com/", {
        logger: target,
        scanId: "run-42",
      });
    } finally {
      logs.restore();
    }

    expect(report.scanId).toBe("run-42");
    expect(logs.lines).toEqual([]);
    expect(calls.length).toBeGreaterThan(5);
    expect(calls.every((c) => c.fields["scan"] === "run-42")).toBe(true);
    expect(calls.at(-1)).toMatchObject({ level: "info", msg: "Scan finished" });
  });
});

describe("ready request scan options", () => {
  it("gives a normal scan's fetcher no scheduler and no ready admission", async () => {
    vi.mocked(createFetcher).mockClear();
    await runScan("https://example.com/");
    const options = vi.mocked(createFetcher).mock.calls[0]?.[0];
    expect(options).toBeDefined();
    expect(options).not.toHaveProperty("requestScheduler");
    expect(options).not.toHaveProperty("readyRequestScheduling");
  });
  it("forwards an explicit opt-out unchanged", async () => {
    vi.mocked(createFetcher).mockClear();
    await runScan("https://example.com/", { readyRequestScheduling: false });
    expect(vi.mocked(createFetcher).mock.calls[0]?.[0]).toMatchObject({
      readyRequestScheduling: false,
    });
  });
  it("forwards admission configuration to its fetcher", async () => {
    const scheduler = createRequestScheduler();
    vi.mocked(createFetcher).mockClear();
    await runScan("https://example.com/", {
      requestScheduler: scheduler,
      readyRequestScheduling: true,
      maxConcurrent: 1,
    });
    expect(createFetcher).toHaveBeenCalledWith(
      expect.objectContaining({
        requestScheduler: scheduler,
        readyRequestScheduling: true,
        maxConcurrent: 1,
      }),
    );
  });
  it("rejects ready admission configuration for a supplied fetcher", async () => {
    const fetcher = {
      fetch: vi.fn(),
      summary: () => ({ requests: 0, statuses: {}, failures: {}, open: [] }),
    };
    await expect(
      runScan("https://example.com/", {
        fetcher,
        readyRequestScheduling: true,
      }),
    ).rejects.toThrow("cannot configure a supplied fetcher");
    expect(fetcher.fetch).not.toHaveBeenCalled();
  });
});
