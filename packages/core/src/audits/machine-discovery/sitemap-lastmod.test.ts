import { describe, it, expect } from "vitest";
import { SitemapLastmodAudit } from "./sitemap-lastmod";
import { mockCheckContext, mockFetchResult } from "#core/__tests__/test-utils";
import { CheckPriority, CheckStatus } from "#core/types";
import type { FetchResult } from "#core/fetcher";

/** Build a sitemap; each entry is a [loc, hasLastmod] tuple. */
const sitemap = (entries: Array<[string, boolean]>) =>
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${entries
    .map(
      ([loc, hasMod]) =>
        `<url><loc>${loc}</loc>${hasMod ? "<lastmod>2026-01-01</lastmod>" : ""}</url>`,
    )
    .join("")}</urlset>`;

describe("SitemapLastmodAudit", () => {
  const audit = new SitemapLastmodAudit();

  it("passes when at least 80% of entries have <lastmod>", async () => {
    const ctx = mockCheckContext([], {
      "/sitemap.xml": mockFetchResult(
        sitemap([
          ["https://example.com/a", true],
          ["https://example.com/b", true],
          ["https://example.com/c", true],
          ["https://example.com/d", true],
          ["https://example.com/e", false],
        ]),
        200,
        "application/xml",
      ),
    });
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("have <lastmod>");
  });

  it("is not applicable to a text sitemap, which cannot carry dates", async () => {
    const ctx = mockCheckContext([], {
      "/sitemap.xml": mockFetchResult(
        "https://example.com/a\nhttps://example.com/b\n",
        200,
      ),
    });
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.found).toBe("Text sitemap with 2 URL(s)");
  });

  it("counts the item dates of a feed served as the sitemap", async () => {
    const ctx = mockCheckContext([], {
      "/sitemap.xml": mockFetchResult(
        "<rss><channel><item><link>https://example.com/a</link><pubDate>Tue, 01 Dec 2026 10:00:00 GMT</pubDate></item></channel></rss>",
        200,
      ),
    });
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("fails when fewer than 80% of entries have <lastmod>", async () => {
    const ctx = mockCheckContext([], {
      "/sitemap.xml": mockFetchResult(
        sitemap([
          ["https://example.com/a", true],
          ["https://example.com/b", false],
          ["https://example.com/c", false],
        ]),
        200,
        "application/xml",
      ),
    });
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("of URL entries have <lastmod>");
  });

  it("declines when the sitemap has no <url> entries", async () => {
    const ctx = mockCheckContext([], {
      "/sitemap.xml": mockFetchResult(sitemap([]), 200, "application/xml"),
    });
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.NotApplicable);
  });

  describe("sitemap files that did not all answer", () => {
    const xml = (body: string) => mockFetchResult(body, 200, "application/xml");
    const urls = (count: number, dated = false) =>
      xml(
        sitemap(
          Array.from({ length: count }, (_, i) => [
            `https://example.com/${i}`,
            dated,
          ]),
        ),
      );
    const refused = mockFetchResult("", 429);
    /** Run against an index of `children`, or against `robots` when given. */
    const run = async (children: FetchResult[], robots?: string) => {
      const loc = (i: number) => `https://example.com/child-${i}.xml`;
      const index = xml(
        `<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${children
          .map((_, i) => `<sitemap><loc>${loc(i)}</loc></sitemap>`)
          .join("")}</sitemapindex>`,
      );
      const ctx = mockCheckContext(
        [],
        robots === undefined
          ? { "/sitemap.xml": index }
          : { "/robots.txt": mockFetchResult(robots, 200, "text/plain") },
      );
      ctx.fetch = async ({ url }) => {
        const child = children.findIndex((_, i) => loc(i) === url);
        return (
          children[child] ??
          ctx.rootFiles[new URL(url).pathname] ??
          mockFetchResult("", 404)
        );
      };
      return audit.audit(ctx);
    };

    it("declines when one small file answered and the rest did not", async () => {
      const result = await run([urls(1), refused]);
      expect(result.status).toBe(CheckStatus.NotApplicable);
      expect(result.message).toContain("gave no usable answer");
    });

    it("declines when refused children also fill the child cap", async () => {
      const rest = Array.from({ length: 11 }, () => refused);
      expect((await run([urls(1), ...rest])).status).toBe(
        CheckStatus.NotApplicable,
      );
    });

    it("declines when the other file robots.txt declares did not answer", async () => {
      const robots =
        "Sitemap: https://example.com/child-0.xml\nSitemap: https://example.com/child-1.xml";
      expect((await run([urls(1), refused], robots)).status).toBe(
        CheckStatus.NotApplicable,
      );
    });

    it("keeps a pass on the part that was read", async () => {
      expect((await run([urls(1, true), refused])).status).toBe(
        CheckStatus.Pass,
      );
    });

    it.each([
      ["most files answered", [urls(5), urls(5), refused]],
      ["the other child is gone", [urls(5), mockFetchResult("", 404)]],
      ["the other child is malformed", [urls(5), xml("not a sitemap")]],
      ["the read filled the entry cap", [urls(5000), refused]],
    ])("still fails when %s", async (_name, children) => {
      expect((await run(children)).status).toBe(CheckStatus.Fail);
    });
  });

  it("declines when no sitemap is found", async () => {
    const ctx = mockCheckContext([]);
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.NotApplicable);
  });

  it("uses sitemap-index.xml as fallback when sitemap.xml is absent (covers line 16 branch)", async () => {
    const ctx = mockCheckContext([], {
      "/sitemap-index.xml": mockFetchResult(
        sitemap([
          ["https://example.com/a", true],
          ["https://example.com/b", true],
        ]),
        200,
        "application/xml",
      ),
    });
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
  });
  describe("threshold and edge cases", () => {
    const many = (n: number, withMod: number) =>
      sitemap(
        Array.from({ length: n }, (_, i): [string, boolean] => [
          `https://example.com/p${i}`,
          i < withMod,
        ]),
      );
    const ctxFor = (body: string) =>
      mockCheckContext([], {
        "/sitemap.xml": mockFetchResult(body, 200, "application/xml"),
      });

    it("passes at exactly 80 of 100", async () => {
      const result = await audit.audit(ctxFor(many(100, 80)));
      expect(result.status).toBe(CheckStatus.Pass);
      expect(result.found).toBe("80/100 (80%)");
    });

    it("fails at 79 of 100 at medium priority", async () => {
      const result = await audit.audit(ctxFor(many(100, 79)));
      expect(result.status).toBe(CheckStatus.Fail);
      expect(result.message).toBe(
        "Only 79% of URL entries have <lastmod> (79/100).",
      );
      expect(result.priority).toBe(CheckPriority.Medium);
    });

    it("fails when no entry has <lastmod>", async () => {
      const result = await audit.audit(ctxFor(many(3, 0)));
      expect(result.status).toBe(CheckStatus.Fail);
      expect(result.found).toBe("0/3 (0%)");
    });

    it("counts an empty <lastmod> element as missing", async () => {
      const body = sitemap([["https://example.com/a", false]]).replace(
        "</loc>",
        "</loc><lastmod></lastmod>",
      );
      const result = await audit.audit(ctxFor(body));
      expect(result.status).toBe(CheckStatus.Fail);
      expect(result.found).toBe("0/1 (0%)");
    });

    it("fails a malformed sitemap file", async () => {
      const result = await audit.audit(ctxFor("not xml at all"));
      expect(result.status).toBe(CheckStatus.Fail);
      expect(result.found).toBe("Malformed sitemap XML");
    });
  });
});
