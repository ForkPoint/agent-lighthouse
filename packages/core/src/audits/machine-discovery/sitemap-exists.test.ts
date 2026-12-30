import { describe, it, expect, vi } from "vitest";
import { SitemapExistsAudit } from "./sitemap-exists";
import { mockCheckContext, mockFetchResult } from "#core/__tests__/test-utils";
import { CheckPriority, CheckStatus } from "#core/types";

describe("SitemapExistsAudit", () => {
  const audit = new SitemapExistsAudit();

  it("passes when a valid <urlset> sitemap exists", async () => {
    const body =
      '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>https://example.com/</loc></url></urlset>';
    const ctx = mockCheckContext([], {
      "/sitemap.xml": mockFetchResult(body, 200, "application/xml"),
    });
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("valid structure");
  });

  it("fails when the sitemap lacks <urlset> or <sitemapindex>", async () => {
    const ctx = mockCheckContext([], {
      "/sitemap.xml": mockFetchResult(
        "<html><body>not a sitemap</body></html>",
        200,
        "text/html",
      ),
    });
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("not in a supported format");
  });

  it("fails when no sitemap is found", async () => {
    const ctx = mockCheckContext([]);
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("No XML sitemap found");
  });

  it("uses sitemap-index.xml as fallback when sitemap.xml is absent (covers line 16 branch)", async () => {
    const body =
      '<?xml version="1.0" encoding="UTF-8"?>\n' +
      '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' +
      "<url><loc>https://example.com/</loc></url>" +
      "</urlset>";
    const ctx = mockCheckContext([], {
      "/sitemap-index.xml": mockFetchResult(body, 200, "application/xml"),
    });
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("passes with a <sitemapindex> root element (covers <sitemapindex> found branch)", async () => {
    // hasUrlset=false, hasSitemapindex=true → ternary returns '<sitemapindex> found'
    const body =
      '<?xml version="1.0" encoding="UTF-8"?>\n' +
      '<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' +
      "<sitemap><loc>https://example.com/sitemap1.xml</loc></sitemap>" +
      "</sitemapindex>";
    const ctx = mockCheckContext([], {
      "/sitemap.xml": mockFetchResult(body, 200, "application/xml"),
    });
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toContain("sitemapindex");
  });
});

vi.mock("#core/fetcher", async (original) => ({
  ...(await original<typeof import("#core/fetcher")>()),
  isSafeUrl: async () => true,
}));

it("does not fail absence when the sitemap walk stopped before proving it", async () => {
  const ctx = mockCheckContext([]);
  ctx.siteRootUrl = "https://example.com/project/";
  const children = Array.from(
    { length: 11 },
    (_, i) => `https://example.com/other/${i}.xml`,
  );
  ctx.fetch = async ({ url }) => {
    if (url === "https://example.com/sitemap.xml")
      return mockFetchResult(
        `<sitemapindex>${children.map((loc) => `<sitemap><loc>${loc}</loc></sitemap>`).join("")}</sitemapindex>`,
        200,
        "application/xml",
      );
    if (children.includes(url))
      return mockFetchResult(
        `<urlset><url><loc>https://example.com/other/page</loc></url></urlset>`,
        200,
        "application/xml",
      );
    return mockFetchResult("", 404);
  };
  expect((await new SitemapExistsAudit().audit(ctx)).status).toBe(
    CheckStatus.NotApplicable,
  );
});

it("does not report missing sitemap coverage when a shared index has unreadable children", async () => {
  const ctx = mockCheckContext([]);
  ctx.siteRootUrl = "https://example.com/project/";
  ctx.fetch = async ({ url }) => {
    if (url === "https://example.com/sitemap.xml")
      return mockFetchResult(
        "<sitemapindex><sitemap><loc>https://example.com/sitemaps/project.xml.gz</loc></sitemap></sitemapindex>",
        200,
        "application/xml",
      );
    if (url.endsWith(".gz"))
      return mockFetchResult("compressed bytes", 200, "application/gzip");
    return mockFetchResult("", 404);
  };
  expect((await new SitemapExistsAudit().audit(ctx)).status).toBe(
    CheckStatus.NotApplicable,
  );
});

describe("SitemapExistsAudit edge cases", () => {
  const urlset =
    '<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>https://example.com/a</loc></url></urlset>';

  it("passes on a sitemap declared only in robots.txt", async () => {
    const ctx = mockCheckContext([], {
      "/robots.txt": mockFetchResult(
        "User-agent: *\nAllow: /\nSitemap: https://example.com/maps/main.xml",
        200,
      ),
    });
    ctx.fetch = async ({ url }) =>
      url === "https://example.com/maps/main.xml"
        ? mockFetchResult(urlset, 200, "application/xml")
        : mockFetchResult("", 404);
    const result = await new SitemapExistsAudit().audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toBe("<urlset> found");
  });

  it.each([
    ["text file", "https://example.com/a\n", "Text sitemap found"],
    [
      "RSS feed",
      "<rss><channel><item><link>https://example.com/a</link></item></channel></rss>",
      "RSS or Atom feed found",
    ],
  ])("passes when the only sitemap is a %s", async (_name, body, found) => {
    const ctx = mockCheckContext([], {
      "/robots.txt": mockFetchResult(
        "Sitemap: https://example.com/sitemap.txt",
        200,
      ),
    });
    ctx.fetch = async ({ url }) =>
      url === "https://example.com/sitemap.txt"
        ? mockFetchResult(body, 200, "text/plain")
        : mockFetchResult("", 404);
    const result = await new SitemapExistsAudit().audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toBe(found);
  });

  it("ignores a Markdown list declared beside a readable XML sitemap", async () => {
    const ctx = mockCheckContext([], {
      "/robots.txt": mockFetchResult(
        "Sitemap: https://example.com/llm-sitemap.md",
        200,
      ),
    });
    ctx.fetch = async ({ url }) =>
      url === "https://example.com/llm-sitemap.md"
        ? mockFetchResult("# Site\n\n- [A](https://example.com/a)", 200)
        : url === "https://example.com/sitemap.xml"
          ? mockFetchResult(urlset, 200, "application/xml")
          : mockFetchResult("", 404);
    const result = await new SitemapExistsAudit().audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toBe("<urlset> found");
  });

  it("is not applicable when the only declared sitemap is on another host", async () => {
    const ctx = mockCheckContext([], {
      "/robots.txt": mockFetchResult(
        "Sitemap: https://cdn.example.net/sitemap.xml",
        200,
      ),
    });
    ctx.fetch = async () => mockFetchResult("", 404);
    const result = await new SitemapExistsAudit().audit(ctx);
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.message).toContain("on another host");

    // A catch-all page at the guessed paths is not a broken sitemap either.
    ctx.fetch = async () =>
      mockFetchResult("<!doctype html><title>Shop</title>", 200, "text/html");
    const shell = await new SitemapExistsAudit().audit({
      ...ctx,
      rootFiles: { ...ctx.rootFiles },
    });
    expect(shell.status).toBe(CheckStatus.NotApplicable);
  });

  it("fails as malformed when the declared sitemap is not XML", async () => {
    const ctx = mockCheckContext([], {
      "/robots.txt": mockFetchResult(
        "Sitemap: https://example.com/maps/main.xml",
        200,
      ),
    });
    ctx.fetch = async ({ url }) =>
      url === "https://example.com/maps/main.xml"
        ? mockFetchResult('{"not": "xml"}', 200, "application/json")
        : mockFetchResult("", 404);
    const result = await new SitemapExistsAudit().audit(ctx);
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.found).toBe(
      "No <urlset> or <sitemapindex> found in response",
    );
  });

  it("is not applicable when every conventional path answers 500", async () => {
    const ctx = mockCheckContext([], {
      "/sitemap.xml": mockFetchResult("error", 500),
    });
    ctx.fetch = async () => mockFetchResult("error", 500);
    const result = await new SitemapExistsAudit().audit(ctx);
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.found).toBe("Sitemap coverage could not be established");
  });

  it("fails absence at high priority when one path answers 500 and the rest 404", async () => {
    const ctx = mockCheckContext([], {
      "/sitemap.xml": mockFetchResult("error", 500),
    });
    ctx.fetch = async ({ url }) =>
      url.endsWith("/sitemap.xml")
        ? mockFetchResult("error", 500)
        : mockFetchResult("not found", 404);
    const result = await new SitemapExistsAudit().audit(ctx);
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.found).toBe("No sitemap found for this site");
    expect(result.priority).toBe(CheckPriority.High);
  });

  it("does not throw on truncated XML", async () => {
    const ctx = mockCheckContext([], {
      "/sitemap.xml": mockFetchResult(
        '<?xml version="1.0"?><urlset><url><loc>https://example.com/a',
        200,
        "application/xml",
      ),
    });
    await expect(new SitemapExistsAudit().audit(ctx)).resolves.toBeDefined();
  });

  it("does not throw on a sitemap with a byte-order mark and CRLF", async () => {
    const ctx = mockCheckContext([], {
      "/sitemap.xml": mockFetchResult(
        "\uFEFF" + urlset.replace(/></g, ">\r\n<"),
        200,
        "application/xml",
      ),
    });
    const result = await new SitemapExistsAudit().audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
  });
  it("passes an empty <urlset>: structure is valid, entries are not required", async () => {
    const ctx = mockCheckContext([], {
      "/sitemap.xml": mockFetchResult(
        '<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"></urlset>',
        200,
        "application/xml",
      ),
    });
    const result = await new SitemapExistsAudit().audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toBe("<urlset> found");
  });
});
