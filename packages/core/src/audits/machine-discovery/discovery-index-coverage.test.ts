import { describe, it, expect, vi } from "vitest";
import { DiscoveryIndexCoverageAudit } from "./discovery-index-coverage";
import {
  mockCheckContext,
  mockPageContext,
  mockFetchResult,
} from "#core/__tests__/test-utils";
import type { CheckContext } from "#core/check-context";
import { CheckPriority, CheckStatus } from "#core/types";

// isSafeUrl performs a real DNS lookup before the audit fetches a sub-sitemap
// harvested from the scanned site's own sitemap index. Stub it with an offline
// stand-in that still blocks loopback and private ranges, so the tripwire test
// below proves the gate rather than the mock.
vi.mock("#core/fetcher", async (importOriginal) => {
  const actual = await importOriginal<typeof import("#core/fetcher")>();
  return {
    ...actual,
    isSafeUrl: async (url: string) => {
      try {
        const { protocol, hostname } = new URL(url);
        if (protocol !== "http:" && protocol !== "https:") return false;
        // `internal.*` stands in for a public-looking hostname that resolves
        // into a private range — the case the real DNS lookup rejects
        // (see fetcher.test.ts, 'https://internal.example.com/' -> false).
        if (hostname.startsWith("internal.")) return false;
        return !/^(localhost$|127\.|\[?::1\]?$|10\.|192\.168\.)/.test(hostname);
      } catch {
        return false;
      }
    },
  };
});

const sitemap = (locs: string[]) =>
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${locs
    .map((l) => `<url><loc>${l}</loc></url>`)
    .join("")}</urlset>`;

const sitemapIndex = (locs: string[]) =>
  `<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${locs
    .map((l) => `<sitemap><loc>${l}</loc></sitemap>`)
    .join("")}</sitemapindex>`;

const page = (url: string, index = 0) =>
  mockPageContext(url, "<html><body>Page</body></html>", index);

it.each([true, false])(
  "declines an unread child sitemap (other entries: %s)",
  async (hasEntries) => {
    const ctx = mockCheckContext([page("https://example.com/")], {
      "/sitemap.xml": mockFetchResult(
        sitemapIndex([
          "https://example.com/products.xml",
          "https://example.com/pages.xml",
        ]),
        200,
        "application/xml",
      ),
      "/products.xml": mockFetchResult(
        sitemap(hasEntries ? ["https://example.com/product"] : []),
        200,
        "application/xml",
      ),
      "/pages.xml": mockFetchResult("", 503),
    });
    expect((await new DiscoveryIndexCoverageAudit().audit(ctx)).status).toBe(
      CheckStatus.NotApplicable,
    );
  },
);

it("passes a listed page even when another child cannot be read", async () => {
  const ctx = mockCheckContext([page("https://example.com/")], {
    "/sitemap.xml": mockFetchResult(
      sitemapIndex([
        "https://example.com/products.xml",
        "https://example.com/pages.xml",
      ]),
      200,
      "application/xml",
    ),
    "/products.xml": mockFetchResult(
      sitemap(["https://example.com/"]),
      200,
      "application/xml",
    ),
    "/pages.xml": mockFetchResult("", 503),
  });
  expect((await new DiscoveryIndexCoverageAudit().audit(ctx)).status).toBe(
    CheckStatus.Pass,
  );
});

describe("DiscoveryIndexCoverageAudit", () => {
  const audit = new DiscoveryIndexCoverageAudit();

  // A stray `%` is legal in a URL path and common in legacy CMS exports.
  // `decodeURI` throws on it; the whole key used to be discarded, so the page
  // could never match its own sitemap entry however the sitemap spelled it.
  it("covers a page whose path carries a malformed percent escape", async () => {
    const url = "https://example.com/50%-off";
    const ctx = mockCheckContext([page(url)], {
      "/sitemap.xml": mockFetchResult(
        sitemap([url, "https://example.com/other"]),
        200,
        "application/xml",
      ),
    });
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("passes when all scanned pages are in the sitemap", async () => {
    const ctx = mockCheckContext([page("https://example.com/about")], {
      "/sitemap.xml": mockFetchResult(
        sitemap(["https://example.com/about"]),
        200,
        "application/xml",
      ),
    });
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("listed in the sitemap");
  });

  it("declines coverage without sitemap entries even when llms.txt lists the page", async () => {
    const ctx = mockCheckContext([page("https://example.com/about")], {
      "/llms.txt": mockFetchResult(
        "# Site\n\n## Pages\n- [About](https://example.com/about): About page",
        200,
        "text/plain",
      ),
    });
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.NotApplicable);
  });

  it.each(["/missing", "https://example.com/missing"])(
    "keeps sitemap coverage unchanged when llms.txt adds %s",
    async (link) => {
      const pages = [
        page("https://example.com/about"),
        page("https://example.com/missing", 1),
      ];
      const rootFiles = {
        "/sitemap.xml": mockFetchResult(
          sitemap(["https://example.com/about"]),
          200,
          "application/xml",
        ),
      };
      const withoutLink = await audit.audit(mockCheckContext(pages, rootFiles));
      const withLink = await audit.audit(
        mockCheckContext(pages, {
          ...rootFiles,
          "/llms.txt": mockFetchResult(
            `# Site\n\n## Pages\n- [Missing](${link}): Missing page`,
            200,
            "text/plain",
          ),
        }),
      );
      expect(withoutLink.status).toBe(CheckStatus.Warn);
      expect(withLink).toEqual(withoutLink);
    },
  );

  it("fails when a majority of scanned pages are in no index", async () => {
    const ctx = mockCheckContext([page("https://example.com/orphan")], {
      "/sitemap.xml": mockFetchResult(
        sitemap(["https://example.com/about"]),
        200,
        "application/xml",
      ),
    });
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("missing from the sitemap");
  });

  it("warns when a minority of scanned pages are in no index", async () => {
    const ctx = mockCheckContext(
      [
        page("https://example.com/about"),
        page("https://example.com/orphan", 1),
      ],
      {
        "/sitemap.xml": mockFetchResult(
          sitemap(["https://example.com/about"]),
          200,
          "application/xml",
        ),
      },
    );
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("missing from the sitemap");
  });

  it('lists at most five uncovered pages with a "+N more" suffix', async () => {
    const pages = Array.from({ length: 6 }, (_, i) =>
      page(`https://example.com/orphan${i + 1}`, i),
    );
    const ctx = mockCheckContext(pages, {
      "/sitemap.xml": mockFetchResult(
        sitemap(["https://example.com/listed"]),
        200,
        "application/xml",
      ),
    });
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.found).toContain("+1 more");
  });

  // Review finding (1.8): a <sitemapindex> short-circuited to an unconditional
  // pass without reading a single URL — a vacuous pass on the most common real
  // configuration. Review finding (1.22): the Shopify-only filename heuristic
  // reported every page of a Yoast/Next.js site as an orphan.
  it("fetches sub-sitemaps from a sitemap index instead of passing vacuously", async () => {
    const rootSpec = mockFetchResult(
      sitemapIndex(["https://example.com/post-sitemap.xml"]),
      200,
      "application/xml",
    );
    const ctx: CheckContext = {
      ...mockCheckContext([page("https://example.com/about")], {
        "/sitemap.xml": rootSpec,
      }),
      fetch: vi.fn(async ({ url }) => {
        if (url === "https://example.com/sitemap.xml") return rootSpec;
        return mockFetchResult(
          sitemap(["https://example.com/about"]),
          200,
          "application/xml",
        );
      }),
    };
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(ctx.fetch).toHaveBeenCalledTimes(2);
  });

  it("reports pages that no sub-sitemap of the index lists", async () => {
    const ctx: CheckContext = {
      ...mockCheckContext([page("https://example.com/orphan")], {
        "/sitemap.xml": mockFetchResult(
          sitemapIndex(["https://example.com/post-sitemap.xml"]),
          200,
          "application/xml",
        ),
      }),
      fetch: async () =>
        mockFetchResult(
          sitemap(["https://example.com/about"]),
          200,
          "application/xml",
        ),
    };
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("missing from the sitemap");
  });

  // Final-review finding I1: <loc> values are site-controlled input for a fetch
  // this audit initiates, so they are origin-filtered and isSafeUrl-gated.
  it("fetches no sub-sitemap that is off-origin or unsafe to probe", async () => {
    const rootSpec = mockFetchResult(
      sitemapIndex([
        "https://attacker.example.net/sitemap.xml", // off-origin
        "http://localhost/sitemap.xml", // off-origin and unsafe
        "http://127.0.0.1/sitemap.xml", // off-origin and unsafe
        "file:///etc/passwd", // not an HTTP(S) URL
        "https://internal.example.com/sitemap.xml", // on-origin but unsafe
        "https://cdn.example.com/post-sitemap.xml", // the only fetchable one
      ]),
      200,
      "application/xml",
    );
    const fetch = vi.fn(async ({ url }) => {
      if (url === "https://example.com/sitemap.xml") return rootSpec;
      return mockFetchResult(
        sitemap(["https://example.com/about"]),
        200,
        "application/xml",
      );
    });
    const ctx: CheckContext = {
      ...mockCheckContext([page("https://example.com/about")], {
        "/sitemap.xml": rootSpec,
      }),
      fetch,
    };

    const result = await audit.audit(ctx);

    expect(fetch).toHaveBeenCalledTimes(2);
    expect(fetch).toHaveBeenCalledWith({
      url: "https://cdn.example.com/post-sitemap.xml",
    });
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("caps sub-sitemap fetches at ten", async () => {
    const subs = Array.from(
      { length: 25 },
      (_, i) => `https://example.com/sitemap-${i}.xml`,
    );
    const rootSpec = mockFetchResult(
      sitemapIndex(subs),
      200,
      "application/xml",
    );
    const fetch = vi.fn(async ({ url }) => {
      if (url === "https://example.com/sitemap.xml") return rootSpec;
      return mockFetchResult(sitemap([]), 200, "application/xml");
    });
    const ctx: CheckContext = {
      ...mockCheckContext([page("https://example.com/about")], {
        "/sitemap.xml": rootSpec,
      }),
      fetch,
    };
    await audit.audit(ctx);
    expect(fetch).toHaveBeenCalledTimes(11);
  });

  // A large product sitemap fills the walk's entry cap before the one-URL
  // sitemap that lists the homepage. The page is missing only from the part
  // the scan read, which proves nothing about the sitemap as a whole.
  it("declines the verdict when the sitemap walk stopped at its limit", async () => {
    const products = Array.from(
      { length: 600 },
      (_, i) => `https://example.com/product-${i}.html`,
    );
    const rootSpec = mockFetchResult(
      sitemapIndex([
        "https://example.com/sitemap_0-product.xml",
        "https://example.com/sitemap_4.xml",
      ]),
      200,
      "application/xml",
    );
    const fetch = vi.fn(async ({ url }) => {
      if (url === "https://example.com/sitemap.xml") return rootSpec;
      if (url === "https://example.com/sitemap_0-product.xml")
        return mockFetchResult(sitemap(products), 200, "application/xml");
      return mockFetchResult(
        sitemap(["https://example.com/"]),
        200,
        "application/xml",
      );
    });
    const ctx: CheckContext = {
      ...mockCheckContext([page("https://example.com/")], {
        "/sitemap.xml": rootSpec,
      }),
      fetch,
    };
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.message).toContain("read only part of the sitemap");
  });

  it("still fails an unlisted page when the walk read the whole sitemap", async () => {
    const ctx = mockCheckContext([page("https://example.com/")], {
      "/sitemap.xml": mockFetchResult(
        sitemap(["https://example.com/product-1.html"]),
        200,
        "application/xml",
      ),
    });
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Fail);
  });

  // Review finding (1.8 + 1.22): raw string equality over trailing-slash
  // variants only, so protocol/host/case/encoding differences produced phantom
  // "missing" pages.
  it("matches across protocol, www, trailing slash, case and query differences", async () => {
    const ctx = mockCheckContext(
      [page("https://www.example.com/About/?utm_source=x")],
      {
        "/sitemap.xml": mockFetchResult(
          sitemap(["http://example.com/about"]),
          200,
          "application/xml",
        ),
      },
    );
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it.each([
    ["https://example.com/product?id=2", CheckStatus.Fail],
    [
      "https://example.com/product?id=1&utm_source=newsletter",
      CheckStatus.Pass,
    ],
    ["https://example.com:8443/product?id=1", CheckStatus.Fail],
  ])("checks sitemap identity for %s", async (url, status) => {
    const ctx = mockCheckContext([page(url)], {
      "/sitemap.xml": mockFetchResult(
        sitemap(["https://example.com/product?id=1"]),
        200,
        "application/xml",
      ),
    });
    expect((await audit.audit(ctx)).status).toBe(status);
  });

  it("falls back to sitemap-index.xml when sitemap.xml is absent", async () => {
    const ctx = mockCheckContext([page("https://example.com/about")], {
      "/sitemap-index.xml": mockFetchResult(
        sitemap(["https://example.com/about"]),
        200,
        "application/xml",
      ),
    });
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
  });

  // The absent-sitemap failure belongs to sitemap-exists (1.7); levying it here
  // too charged one missing file twice.
  it("declines coverage when no sitemap exists", async () => {
    const ctx = mockCheckContext([page("https://example.com/")]);
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.found).toContain("No sitemap found");
  });

  it("declines coverage when no sitemap <loc> entries are available", async () => {
    const ctx = mockCheckContext([page("https://example.com/about")], {
      "/sitemap.xml": mockFetchResult(sitemap([]), 200, "application/xml"),
    });
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.found).toContain("No sitemap URL entries");
  });

  it("discloses a malformed sitemap when coverage cannot be measured", async () => {
    const ctx = mockCheckContext([page("https://example.com/about")], {
      "/sitemap.xml": mockFetchResult("<broken/>", 200, "application/xml"),
    });
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.found).toContain("Malformed sitemap");
  });

  it("skips empty <loc> entries", async () => {
    const body =
      '<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' +
      "<url><loc></loc></url><url><loc>https://example.com/about</loc></url></urlset>";
    const ctx = mockCheckContext([page("https://example.com/about")], {
      "/sitemap.xml": mockFetchResult(body, 200, "application/xml"),
    });
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("reports no pages to check when the scan found none", async () => {
    const ctx = mockCheckContext([], {
      "/sitemap.xml": mockFetchResult(
        sitemap(["https://example.com/about"]),
        200,
        "application/xml",
      ),
    });
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.NotApplicable);
  });
});

describe("DiscoveryIndexCoverageAudit keys and priorities", () => {
  const audit = new DiscoveryIndexCoverageAudit();
  const sm = (locs: string[]) => ({
    "/sitemap.xml": mockFetchResult(sitemap(locs), 200, "application/xml"),
  });

  it("covers a page through its declared canonical", async () => {
    const p = mockPageContext(
      "https://example.com/a?session=1",
      '<html><head><link rel="canonical" href="/a-canonical"></head><body>x</body></html>',
    );
    const ctx = mockCheckContext([p], sm(["https://example.com/a-canonical"]));
    expect((await audit.audit(ctx)).status).toBe(CheckStatus.Pass);
  });

  it("keeps a document-selecting query parameter in the key", async () => {
    const ctx = mockCheckContext(
      [page("https://example.com/product?id=2")],
      sm(["https://example.com/product?id=1"]),
    );
    expect((await audit.audit(ctx)).status).toBe(CheckStatus.Fail);
  });

  it("keeps a nondefault port in the key", async () => {
    const ctx = mockCheckContext(
      [page("https://example.com:8443/a")],
      sm(["https://example.com/a"]),
    );
    expect((await audit.audit(ctx)).status).toBe(CheckStatus.Fail);
  });

  it("fails at medium when two of three pages are missing, warns at low for one", async () => {
    const pages = [
      page("https://example.com/a"),
      page("https://example.com/b", 1),
      page("https://example.com/c", 2),
    ];
    const fail = await audit.audit(
      mockCheckContext(pages, sm(["https://example.com/a"])),
    );
    expect(fail.status).toBe(CheckStatus.Fail);
    expect(fail.priority).toBe(CheckPriority.Medium);
    expect(fail.message).toBe(
      "2/3 scanned page(s) are missing from the sitemap.",
    );
    const warn = await audit.audit(
      mockCheckContext(
        pages,
        sm(["https://example.com/a", "https://example.com/b"]),
      ),
    );
    expect(warn.status).toBe(CheckStatus.Warn);
    expect(warn.priority).toBe(CheckPriority.Low);
  });

  it("does not throw on unparseable loc values and an unparseable canonical", async () => {
    const p = mockPageContext(
      "https://example.com/a",
      '<html><head><link rel="canonical" href="http://[bad"></head><body>x</body></html>',
    );
    const ctx = mockCheckContext(
      [p],
      sm(["not a url", "http://[::1", "https://example.com/a"]),
    );
    expect((await audit.audit(ctx)).status).toBe(CheckStatus.Pass);
  });
});
