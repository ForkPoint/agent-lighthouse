import { describe, it, expect } from "vitest";
import { ArticleSchemaAudit } from "./article-schema";
import { AuditResultSchema } from "#core/schemas";
import { parsePageContext } from "#core/page-context";
import { mockPageContext, mockCheckContext } from "#core/__tests__/test-utils";
import { CheckStatus } from "#core/types";

const ld = (obj: unknown) =>
  `<script type="application/ld+json">${JSON.stringify(obj)}</script>`;
// A /blog/* URL (not the first page) is classified as an article page.
const contentPage = (head: string) =>
  mockPageContext(
    "https://example.com/blog/my-post",
    `<html><head>${head}</head><body></body></html>`,
    1,
  );

const completeArticle = {
  "@context": "https://schema.org",
  "@type": "Article",
  headline: "A Title",
  datePublished: "2025-01-01",
  dateModified: "2025-01-02",
  author: { "@type": "Person", name: "Jane" },
};

describe("ArticleSchemaAudit", () => {
  const audit = new ArticleSchemaAudit();

  it("is not applicable when there are no content/article pages", () => {
    const ctx = mockCheckContext([]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.message).toContain("No article pages");
  });

  it("passes when an article page has a complete Article schema", () => {
    const ctx = mockCheckContext([contentPage(ld(completeArticle))]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("detects a complete Article wrapped in a top-level array", () => {
    const ctx = mockCheckContext([contentPage(ld([completeArticle]))]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("detects a complete Article nested inside @graph", () => {
    const ctx = mockCheckContext([
      contentPage(
        ld({ "@context": "https://schema.org", "@graph": [completeArticle] }),
      ),
    ]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("passes headline and author without dateModified", () => {
    const ctx = mockCheckContext([
      contentPage(
        ld({
          "@context": "https://schema.org",
          "@type": "Article",
          headline: "A Title",
          datePublished: "2025-01-01",
          author: { "@type": "Person", name: "Jane" },
        }),
      ),
    ]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    // 1 complete + 1 partial: the page has an Article, but not all required props.
    expect(result.found).toContain("1 complete");
  });

  it("fails when an article page has no Article schema", () => {
    const ctx = mockCheckContext([
      contentPage(
        ld({
          "@context": "https://schema.org",
          "@type": "Organization",
          name: "Acme",
        }),
      ),
    ]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("No Article schema found");
  });

  it("detects a complete Article schema with array @type", () => {
    // Covers the Array.isArray(@type) branch in matchesAnyType
    const ctx = mockCheckContext([
      contentPage(
        ld({
          "@context": "https://schema.org",
          "@type": ["Article", "NewsArticle"],
          headline: "A Title",
          datePublished: "2025-01-01",
          dateModified: "2025-01-02",
          author: { "@type": "Person", name: "Jane" },
        }),
      ),
    ]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("detects an article page via Article schema on a non-content-typed page", () => {
    // Covers the isArticlePage schema-detection path (schemas.some callback)
    // A homepage (index 0) has pageType 'homepage', not 'content', but if it
    // carries Article JSON-LD isArticlePage should still return true.
    const ctx = mockCheckContext([
      mockPageContext(
        "https://example.com/",
        `<html><head>${ld(completeArticle)}</head><body></body></html>`,
        0,
      ),
    ]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
  });
});

describe("ArticleSchemaAudit — branch coverage", () => {
  const audit = new ArticleSchemaAudit();
  const at = (url: string, head: string, index = 1) =>
    mockPageContext(
      url,
      `<html><head>${head}</head><body></body></html>`,
      index,
    );

  it("warns when only some article pages carry Article markup", () => {
    const ctx = mockCheckContext([
      at("https://example.test/blog/a", ld(completeArticle)),
      at("https://example.test/blog/b", ""),
    ]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain(
      "found on 1 of 2 blog page(s), 1 complete",
    );
    expect(AuditResultSchema.parse(result).status).toBe(CheckStatus.Warn);
  });

  it("warns when the markup lacks author", () => {
    const { author: _author, ...noAuthor } = completeArticle;
    const result = audit.audit(mockCheckContext([contentPage(ld(noAuthor))]));
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.found).toBe("0 complete, 1 partial, out of 1 blog page(s)");
  });

  it("treats an empty headline as missing", () => {
    const result = audit.audit(
      mockCheckContext([contentPage(ld({ ...completeArticle, headline: "" }))]),
    );
    expect(result.status).toBe(CheckStatus.Warn);
  });

  it("accepts NewsArticle and BlogPosting", () => {
    for (const type of ["NewsArticle", "BlogPosting"]) {
      const result = audit.audit(
        mockCheckContext([
          contentPage(ld({ ...completeArticle, "@type": type })),
        ]),
      );
      expect(result.status).toBe(CheckStatus.Pass);
    }
  });

  it("does not count a type outside Google's three Article types", () => {
    const result = audit.audit(
      mockCheckContext([
        contentPage(ld({ ...completeArticle, "@type": "WebPage" })),
      ]),
    );
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain(
      "No Article schema found on 1 blog page(s)",
    );
  });

  it("reads typed Microdata Article markup", () => {
    const url = "https://example.test/blog/micro";
    const html =
      '<html><body><article itemscope itemtype="https://schema.org/Article">' +
      '<h1 itemprop="headline">Title</h1>' +
      '<span itemprop="author" itemscope itemtype="https://schema.org/Person"><span itemprop="name">Jane</span></span>' +
      "</article></body></html>";
    const page = {
      ...mockPageContext(url, html, 1),
      ...parsePageContext(url, html),
    };
    expect(audit.audit(mockCheckContext([page])).status).toBe(CheckStatus.Pass);
  });

  it("does not throw on a malformed script or empty body", () => {
    const ctx = mockCheckContext([
      at(
        "https://example.test/blog/x",
        '<script type="application/ld+json">{"@type":</script>',
      ),
      mockPageContext("https://example.test/blog/y", "", 1),
    ]);
    expect(audit.audit(ctx).status).toBe(CheckStatus.Fail);
  });
});
