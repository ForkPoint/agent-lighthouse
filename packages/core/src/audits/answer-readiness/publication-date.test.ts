import { describe, it, expect } from "vitest";
import { PublicationDateAudit } from "./publication-date";
import { mockCheckContext, mockPageContext } from "#core/__tests__/test-utils";
import { CheckStatus } from "#core/types";

describe("PublicationDateAudit", () => {
  const audit = new PublicationDateAudit();

  it("does not infer publication from an unlabelled <time datetime> element", () => {
    const page = mockPageContext(
      "https://example.com/blog/my-post",
      `<html><body><article><time datetime="2025-01-15">January 15, 2025</time><p>Body</p></article></body></html>`,
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.NotApplicable);
  });

  it("passes with a visible date in main content text", () => {
    const page = mockPageContext(
      "https://example.com/blog/my-post",
      `<html><body><main><p>Published January 15, 2025 by us.</p></main></body></html>`,
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("visible date pattern");
  });

  it("is not applicable without an identified publication date", () => {
    const page = mockPageContext(
      "https://example.com/blog/my-post",
      `<html><body><main><p>This article has no date at all.</p></main></body></html>`,
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.message).toContain("No publication date was identified");
  });

  it("is not-applicable when there are no article pages", () => {
    const result = audit.audit(mockCheckContext([]));
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.message).toContain("No article pages");
  });

  it("passes when a <time> element without datetime attribute has readable text", () => {
    const page = mockPageContext(
      "https://example.com/blog/my-post",
      `<html><body><main><p>Published <time>January 15, 2025</time>.</p></main></body></html>`,
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("<time>");
  });

  it("passes when date is in JSON-LD datePublished (no time element)", () => {
    const page = mockPageContext(
      "https://example.com/blog/my-post",
      `<html><body>
        <script type="application/ld+json">
        {"@context":"https://schema.org","@type":"Article","datePublished":"2025-01-15T10:00:00Z"}
        </script>
        <main><p>Article content without a visible time element.</p></main>
      </body></html>`,
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("datePublished");
  });

  it("passes when date is in article:published_time meta tag", () => {
    const page = mockPageContext(
      "https://example.com/blog/my-post",
      `<html>
        <head><meta property="article:published_time" content="2025-01-15T10:00:00Z"></head>
        <body><main><p>Article content without a time element.</p></main></body>
      </html>`,
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("meta");
  });

  it("handles invalid page URL gracefully in isArticleContentPage", () => {
    const page = mockPageContext(
      "https://example.com/blog/my-post",
      `<html><body><main><p>No date at all here.</p></main></body></html>`,
    );
    page.url = "::not-a-valid-url::";
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.message).toContain("No publication date");
  });

  it("treats article page with XML-like body as not applicable", () => {
    const page = mockPageContext(
      "https://example.com/blog/my-post",
      `<html><body><main><p>content</p></main></body></html>`,
    );
    page.fetchResult.body =
      '<?xml version="1.0" encoding="UTF-8"?><sitemapindex></sitemapindex>';
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.NotApplicable);
  });

  it("treats article page with .xml URL as not applicable", () => {
    const page = mockPageContext(
      "https://example.com/blog/my-post",
      `<html><body><main><p>content</p></main></body></html>`,
    );
    page.url = "https://example.com/blog/feed.xml";
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.NotApplicable);
  });

  it("passes when date found via JSON-LD inside @graph", () => {
    const page = mockPageContext(
      "https://example.com/blog/my-post",
      `<html><body>
        <script type="application/ld+json">
        {"@context":"https://schema.org","@graph":[{"@type":"Article","datePublished":"2025-01-15T10:00:00Z"}]}
        </script>
        <main><p>Article content without a time element.</p></main>
      </body></html>`,
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("datePublished");
  });

  it("does not infer publication from dateModified", () => {
    const page = mockPageContext(
      "https://example.com/blog/my-post",
      `<html><body>
        <script type="application/ld+json">
        {"@context":"https://schema.org","@type":"Article","dateModified":"2025-02-20T10:00:00Z"}
        </script>
        <main><p>Article content.</p></main>
      </body></html>`,
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.NotApplicable);
  });

  it("does not infer publication from a visible update label", () => {
    const page = mockPageContext(
      "https://example.com/blog/my-post",
      '<article><p>Last updated: <time datetime="2025-02-20">February 20, 2025</time></p></article>',
    );
    expect(audit.audit(mockCheckContext([page])).status).toBe(
      CheckStatus.NotApplicable,
    );
  });

  it("reports a time explicitly marked as the publication date", () => {
    const page = mockPageContext(
      "https://example.com/blog/my-post",
      '<article><time itemprop="datePublished" datetime="2025-02-20">February 20</time></article>',
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Pass);
    expect(audit.toCheckResult(result).weight).toBe(0);
  });

  it("does not infer publication from a video upload", () => {
    const page = mockPageContext(
      "https://example.com/blog/my-post",
      `<html><body>
        <script type="application/ld+json">
        {"@context":"https://schema.org","@type":"VideoObject","uploadDate":"2025-03-10"}
        </script>
        <main><p>Video content.</p></main>
      </body></html>`,
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.NotApplicable);
  });

  it("falls through when <time> element has no text and no datetime", () => {
    const page = mockPageContext(
      "https://example.com/blog/my-post",
      `<html><body><main><p>Content without date. <time></time></p></main></body></html>`,
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.message).toContain("No publication date");
  });
  it("finds a publication date on a later article page", () => {
    const first = mockPageContext(
      "https://example.com/blog/one",
      "<html><body><main><p>No date here.</p></main></body></html>",
    );
    const second = mockPageContext(
      "https://example.com/blog/two",
      '<html><head><meta property="article:published_time" content="2025-04-01"></head><body><main><p>Text.</p></main></body></html>',
      1,
    );
    const result = audit.audit(mockCheckContext([first, second]));
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.pageUrl).toBe("https://example.com/blog/two");
    expect(result.found).toContain("2025-04-01");
  });

  it("ignores an impossible JSON-LD datePublished", () => {
    const page = mockPageContext(
      "https://example.com/blog/my-post",
      '<html><head><script type="application/ld+json">{"@type":"Article","datePublished":"2025-02-31"}</script></head><body><main><p>Body</p></main></body></html>',
    );
    expect(audit.audit(mockCheckContext([page])).status).toBe(
      CheckStatus.NotApplicable,
    );
  });

  it("does not throw on an empty article body", () => {
    const page = mockPageContext("https://example.com/blog/my-post", "");
    expect(audit.audit(mockCheckContext([page])).status).toBe(
      CheckStatus.NotApplicable,
    );
  });
});
