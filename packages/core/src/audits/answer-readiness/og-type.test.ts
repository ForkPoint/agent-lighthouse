import { describe, it, expect } from "vitest";
import { OgTypeAudit } from "./og-type";
import { mockCheckContext, mockPageContext } from "#core/__tests__/test-utils";
import { CheckStatus } from "#core/types";

const doc = (head: string) =>
  `<html lang="en"><head>${head}</head><body></body></html>`;

describe("OgTypeAudit", () => {
  const audit = new OgTypeAudit();

  it("passes when og:type is present (non-blog page)", () => {
    const ctx = mockCheckContext([
      mockPageContext(
        "https://example.com/",
        doc('<meta property="og:type" content="website">'),
      ),
    ]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("website");
  });

  it('warns when a blog page has og:type other than "article"', () => {
    const ctx = mockCheckContext([
      mockPageContext(
        "https://example.com/blog/my-post",
        doc('<meta property="og:type" content="website">'),
      ),
    ]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("article");
  });

  it('passes when a blog page correctly uses og:type "article"', () => {
    const ctx = mockCheckContext([
      mockPageContext(
        "https://example.com/blog/my-post",
        doc('<meta property="og:type" content="article">'),
      ),
    ]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("fails when og:type is missing", () => {
    const ctx = mockCheckContext([
      mockPageContext("https://example.com/", doc("")),
    ]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("missing");
  });

  it("fails when there are no pages", () => {
    const result = audit.audit(mockCheckContext([]));
    expect(result.status).toBe(CheckStatus.Fail);
  });
  const typed = (url: string, type: string) =>
    mockCheckContext([
      mockPageContext(
        url,
        `<html><head><meta property="og:type" content="${type}"></head><body></body></html>`,
      ),
    ]);

  it("treats a whitespace-only og:type as missing", () => {
    const result = audit.audit(typed("https://example.com/", "   "));
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.found).toBe("Not found");
  });

  it.each([
    "https://example.com/Blog/Entry",
    "https://example.com/posts/kettles",
    "https://example.com/articles/kettles",
  ])("expects article on %s", (url) => {
    const result = audit.audit(typed(url, "website"));
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.found).toBe("website");
    expect(audit.audit(typed(url, "article")).status).toBe(CheckStatus.Pass);
  });

  it("accepts any non-empty og:type off blog paths", () => {
    const result = audit.audit(
      typed("https://example.com/shop/kettle", "product"),
    );
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toBe('og:type is "product".');
  });
});
