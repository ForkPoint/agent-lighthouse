import { describe, it, expect } from "vitest";
import { DatesOnContentAudit } from "./dates-on-content";
import { mockCheckContext, mockPageContext } from "#core/__tests__/test-utils";
import { CheckStatus } from "#core/types";

describe("DatesOnContentAudit", () => {
  const audit = new DatesOnContentAudit();

  it("is not-applicable when no article page is scanned", () => {
    const result = audit.audit(mockCheckContext([]));
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.message).toContain("No article pages");
  });

  it("passes on a publication-only <time datetime> element", () => {
    const page = mockPageContext(
      "https://example.com/blog/post",
      `<html><body><main>
        <p>Published <time datetime="2025-01-15">January 15, 2025</time></p>
      </main></body></html>`,
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.score).toBe(1);
    expect(result.found).toContain("<time datetime>");
  });

  it.each([
    '<p>Published <time datetime=""></time></p>',
    "<p>Last updated <time></time></p>",
    '<p>Last updated <time datetime="">unknown</time></p>',
    '<p>Last updated <time datetime="14:15">2:15 PM</time></p>',
    '<p>Event date <time datetime="2025-01-15">January 15, 2025</time></p>',
    '<p hidden>Published: <time datetime="2025-01-15">January 15, 2025</time></p>',
    '<p>Published <time datetime="2025-02-31">February 31, 2025</time></p>',
    '<meta property="article:published_time" content="yesterday-ish">',
    '<script type="application/ld+json">{"@type":"Article","dateModified":"2025-02-31"}</script>',
  ])("rejects a missing, invalid or unrelated date: %s", (html) => {
    const page = mockPageContext("https://example.com/blog/post", html);
    expect(audit.audit(mockCheckContext([page])).status).toBe(CheckStatus.Fail);
  });

  it("leaves an unclassified localized byline unscored", () => {
    const page = mockPageContext(
      "https://example.com/blog/post",
      '<html lang="bg"><body><article><header>Публикувано: <time datetime="2025-01-15">15 януари</time></header></article></body></html>',
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.message).toContain("publication or modification");
    expect(result.found).toContain("2025-01-15");
  });

  it("leaves a standalone article date without a recognized purpose unscored", () => {
    const page = mockPageContext(
      "https://example.com/blog/post",
      '<article><h1>A guide for readers</h1><div class="article-content"><div class="article-date">January 15, 2025</div><p>Article body</p></div></article>',
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.found).toContain("January 15, 2025");
  });

  it("scores a localized byline with an explicit publication field", () => {
    const page = mockPageContext(
      "https://example.com/blog/post",
      '<html lang="bg"><body><article><header>Публикувано: <time itemprop="datePublished" datetime="2025-01-15">15 януари</time></header></article></body></html>',
    );
    expect(audit.audit(mockCheckContext([page])).status).toBe(CheckStatus.Pass);
  });

  it.each([
    '<article><div class="event-date">January 15, 2025</div></article>',
    '<article><p>Дата на събитието: <time datetime="2025-01-15">15 януари</time></p></article>',
    '<article><header>Дата на събитието: <time itemprop="startDate" datetime="2025-01-15">15 януари</time></header></article>',
    '<article><header>Час: <time datetime="14:15">14:15</time></header></article>',
  ])("excludes localized event and time-only markup: %s", (html) => {
    const page = mockPageContext("https://example.com/blog/post", html);
    expect(audit.audit(mockCheckContext([page])).status).toBe(CheckStatus.Fail);
  });

  it("passes on JSON-LD datePublished with no modification date", () => {
    const page = mockPageContext(
      "https://example.com/blog/post",
      `<html><head>
        <script type="application/ld+json">
          {"@context":"https://schema.org","@type":"Article","datePublished":"2025-04-02T10:00:00Z"}
        </script>
      </head><body><main><p>An article body with prose here.</p></main></body></html>`,
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toContain("structured data");
  });

  it("passes on a visible date pattern in content text", () => {
    const page = mockPageContext(
      "https://example.com/blog/post",
      `<html><body><main>
        <p>This guide was published on January 15, 2025 for our readers.</p>
      </main></body></html>`,
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("article date");
  });

  it("fails when an article page has no date at all", () => {
    const page = mockPageContext(
      "https://example.com/blog/post",
      "<html><body><main><p>An article with no date information present here.</p></main></body></html>",
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain(
      "No recognized publication or modification evidence",
    );
  });

  it("is not-applicable when the body starts with <?xml (xml interstitial)", () => {
    const page = mockPageContext(
      "https://example.com/blog/feed",
      '<?xml version="1.0" encoding="UTF-8"?><rss><channel><title>Feed</title></channel></rss>',
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.NotApplicable);
  });

  it("is not-applicable when the body starts with <urlset (sitemap body)", () => {
    const page = mockPageContext(
      "https://example.com/blog/sitemap",
      '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>https://example.com</loc></url></urlset>',
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.NotApplicable);
  });

  it("passes when a bare <time> element without datetime attribute contains a date", () => {
    const page = mockPageContext(
      "https://example.com/blog/post",
      `<html><body><main>
        <p>Published: <time>January 15, 2025</time></p>
        <p>An article with content about our research findings here.</p>
      </main></body></html>`,
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toContain("<time>");
  });

  it("passes when article:published_time meta tag is present", () => {
    const page = mockPageContext(
      "https://example.com/blog/post",
      `<html><head>
        <meta property="article:published_time" content="2025-01-15">
      </head><body><main><p>An article with only a meta publication date.</p></main></body></html>`,
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toContain("meta");
  });

  it("is not-applicable when the URL ends with .xml (pathname.endsWith check)", () => {
    const page = mockPageContext(
      "https://example.com/blog/sitemap.xml",
      "<html><body><main><p>An article page with .xml URL extension.</p></main></body></html>",
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.NotApplicable);
  });

  it("fails when JSON-LD has uploadDate and no other date fields", () => {
    const page = mockPageContext(
      "https://example.com/blog/post",
      `<html><head>
        <script type="application/ld+json">
          {"@context":"https://schema.org","@type":"VideoObject","uploadDate":"2025-04-02"}
        </script>
      </head><body><main><p>A video article with only an upload date.</p></main></body></html>`,
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.found).toBe("Not found");
  });

  it("fails when JSON-LD has dateCreated and no other date fields", () => {
    const page = mockPageContext(
      "https://example.com/blog/post",
      `<html><head>
        <script type="application/ld+json">
          {"@context":"https://schema.org","@type":"Article","dateCreated":"2025-04-02"}
        </script>
      </head><body><main><p>An article with only a creation date.</p></main></body></html>`,
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.found).toBe("Not found");
  });

  it("falls back to visible date when JSON-LD datePublished is a non-string value", () => {
    const page = mockPageContext(
      "https://example.com/blog/post",
      `<html><head>
        <script type="application/ld+json">
          {"@context":"https://schema.org","@type":"Article","datePublished":{"@value":"2025-01-01"}}
        </script>
      </head><body><main>
        <p>This article was published on January 15, 2025 by our editorial team.</p>
      </main></body></html>`,
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toContain("January 15, 2025");
  });

  it("fails when JSON-LD datePublished is an empty string", () => {
    const page = mockPageContext(
      "https://example.com/blog/post",
      `<html><head>
        <script type="application/ld+json">
          {"@context":"https://schema.org","@type":"Article","datePublished":""}
        </script>
      </head><body><main><p>An article without any usable date information present.</p></main></body></html>`,
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Fail);
  });

  it("fails when a bare empty <time> element exists (if(v) false branch)", () => {
    const page = mockPageContext(
      "https://example.com/blog/post",
      `<html><body><main>
        <p>Article content without any date here. <time></time></p>
      </main></body></html>`,
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Fail);
  });

  it("handles an invalid page URL (catch block in isArticleContentPage)", () => {
    const page = mockPageContext(
      "https://example.com/blog/post",
      `<html><body><main>
        <p>Published: <time datetime="2025-01-15">January 15, 2025</time></p>
      </main></body></html>`,
    );
    page.url = "not-a-valid-url";
    const result = audit.audit(mockCheckContext([page]));
    // Still treated as an article page (pathname='' does not end in .xml, body is
    // not XML), so the audit runs and finds the publication date → pass.
    expect(result.status).toBe(CheckStatus.Pass);
  });

  // --- absorbed from last-updated-indicator (v1 9.10) ----------------------

  it("passes when an update keyword sits next to a <time> element", () => {
    const page = mockPageContext(
      "https://example.com/blog/post",
      `<html><body><main>
        <p>Last updated: <time datetime="2025-01-15">January 15, 2025</time></p>
      </main></body></html>`,
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.score).toBe(1);
    expect(result.message).toContain("last updated");
  });

  it("passes when an update keyword has an adjacent text date", () => {
    const page = mockPageContext(
      "https://example.com/blog/post",
      "<html><body><main><p>Last updated January 15, 2025 by our team.</p></main></body></html>",
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("last updated");
  });

  it("passes on JSON-LD dateModified without needing a visible label", () => {
    const page = mockPageContext(
      "https://example.com/blog/post",
      `<html><head>
        <script type="application/ld+json">
          {"@context":"https://schema.org","@type":"Article","datePublished":"2025-01-01","dateModified":"2025-04-02T10:00:00Z"}
        </script>
      </head><body><main><p>An article with a modification date.</p></main></body></html>`,
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toContain("dateModified");
  });

  it("passes on an article:modified_time meta tag", () => {
    const page = mockPageContext(
      "https://example.com/blog/post",
      `<html><head>
        <meta property="article:modified_time" content="2025-04-02">
      </head><body><main><p>An article with a meta modification date.</p></main></body></html>`,
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toContain("article:modified_time");
  });

  it("passes when a bare <time> (no datetime attr) sits next to update text", () => {
    const page = mockPageContext(
      "https://example.com/blog/post",
      `<html><body><main>
        <p>Last updated: <time>January 15, 2025</time></p>
      </main></body></html>`,
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("short-circuits on the first matching <time> when several are present", () => {
    const page = mockPageContext(
      "https://example.com/blog/post",
      `<html><body><main>
        <p>Last updated: <time datetime="2025-01-15">January 15, 2025</time></p>
        <p>Event date: <time datetime="2025-03-01">March 1, 2025</time></p>
      </main></body></html>`,
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("falls through to the text search when no <time> carries an update keyword", () => {
    const page = mockPageContext(
      "https://example.com/blog/post",
      `<html><body><main>
        <p>Published: <time datetime="2025-01-15">January 15, 2025</time></p>
        <p>Last updated January 15, 2025 by our editorial team.</p>
      </main></body></html>`,
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("does not fail a dated evergreen article that was never revised", () => {
    // The double-penalty case the merge removes: v1 passed 9.8 and failed 9.10
    // on the same page. One audit, one partial result.
    const page = mockPageContext(
      "https://example.com/blog/post",
      `<html><body><main>
        <p>Published <time datetime="2025-01-15">January 15, 2025</time></p>
        <p>An evergreen article that has never needed a revision.</p>
      </main></body></html>`,
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.score).toBe(1);
  });

  it("fails rather than warns when update wording carries no date at all", () => {
    // v1 9.10 warned here on incidental prose. With no date anywhere on the
    // page there is nothing for an extractor to read, so this is the fail case.
    const page = mockPageContext(
      "https://example.com/blog/post",
      "<html><body><main><p>Our content team last updated this section for better clarity.</p></main></body></html>",
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain(
      "No recognized publication or modification evidence",
    );
  });

  it("prefers an updated page over an earlier publication-only page", () => {
    const publishedOnly = mockPageContext(
      "https://example.com/blog/a",
      '<html><body><main><p>Published <time datetime="2025-01-15">January 15, 2025</time></p></main></body></html>',
    );
    const updated = mockPageContext(
      "https://example.com/blog/b",
      '<html><body><main><p>Last updated: <time datetime="2025-04-02">April 2, 2025</time></p></main></body></html>',
      1,
    );
    const result = audit.audit(mockCheckContext([publishedOnly, updated]));
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.pageUrl).toBe("https://example.com/blog/b");
  });
  it("prefers an update signal on a later page over an earlier publication date", () => {
    const first = mockPageContext(
      "https://example.com/blog/one",
      '<html><body><main><p>Published <time datetime="2025-01-15">January 15, 2025</time></p></main></body></html>',
    );
    const second = mockPageContext(
      "https://example.com/blog/two",
      '<html><head><meta property="article:modified_time" content="2025-03-01"></head><body><main><p>Text.</p></main></body></html>',
      1,
    );
    const result = audit.audit(mockCheckContext([first, second]));
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("last updated");
    expect(result.pageUrl).toBe("https://example.com/blog/two");
  });

  it("reports the first page's publication date when no page carries an update", () => {
    const page = (url: string, date: string, i: number) =>
      mockPageContext(
        url,
        `<html><body><main><p>Published <time datetime="${date}">${date}</time></p></main></body></html>`,
        i,
      );
    const result = audit.audit(
      mockCheckContext([
        page("https://example.com/blog/one", "2025-01-15", 0),
        page("https://example.com/blog/two", "2025-02-20", 1),
      ]),
    );
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toContain("2025-01-15");
  });

  it("does not throw on malformed JSON-LD", () => {
    const page = mockPageContext(
      "https://example.com/blog/post",
      '<html><head><script type="application/ld+json">{"@type":"Article","datePublished":</script></head><body><main><p>Text.</p></main></body></html>',
    );
    const result = audit.audit(mockCheckContext([page]));
    expect([CheckStatus.Fail, CheckStatus.NotApplicable]).toContain(
      result.status,
    );
  });
});

describe("DatesOnContentAudit date under the title", () => {
  const run = (body: string) =>
    new DatesOnContentAudit().audit(
      mockCheckContext([
        mockPageContext(
          "https://example.com/news/press-releases/anniversary",
          `<html><head><meta property="og:type" content="article"></head><body><main>${body}<p>Body.</p></main></body></html>`,
          1,
        ),
      ]),
    ).status;
  const time = '<time datetime="2026-06-18T14:36:00">June 18, 2026</time>';

  it.each([
    `<h1>Anniversary</h1><div><a href="/a.pdf">PDF</a>${time}</div>`,
    `<h1>Anniversary</h1>${time}`,
  ])("leaves an unlabelled date unscored: %s", (body) => {
    expect(run(body)).toBe(CheckStatus.NotApplicable);
  });

  it.each([
    `<h1>Anniversary</h1><p>Intro.</p><div>${time}</div>`,
    `<h1>Anniversary</h1><ul><li>${time}</li><li>${time}</li></ul>`,
    `<h1>Anniversary</h1><div hidden>${time}</div>`,
    `<h1>Anniversary</h1><time itemprop="startDate" datetime="2026-06-18">June 18, 2026</time>`,
  ])("does not take another date for a byline: %s", (body) => {
    expect(run(body)).toBe(CheckStatus.Fail);
  });
});
