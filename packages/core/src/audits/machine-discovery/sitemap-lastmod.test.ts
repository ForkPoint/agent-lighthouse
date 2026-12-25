import { describe, it, expect } from "vitest";
import { SitemapLastmodAudit } from "./sitemap-lastmod";
import { mockCheckContext, mockFetchResult } from "#core/__tests__/test-utils";
import { CheckPriority, CheckStatus } from "#core/types";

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
