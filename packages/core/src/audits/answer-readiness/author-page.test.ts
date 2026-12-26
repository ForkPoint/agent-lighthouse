import { describe, it, expect } from "vitest";
import { AuthorPageAudit } from "./author-page";
import {
  mockCheckContext,
  mockPageContext,
  mockFetchResult,
} from "#core/__tests__/test-utils";
import { CheckStatus } from "#core/types";

describe("AuthorPageAudit", () => {
  const audit = new AuthorPageAudit();

  it("passes when the author page URL returns 200", async () => {
    const page = mockPageContext(
      "https://example.com/blog/post",
      `<html><body>
        <script type="application/ld+json">
        {"@context":"https://schema.org","@type":"Article","author":{"@type":"Person","name":"Jane","url":"https://example.com/authors/jane"}}
        </script>
      </body></html>`,
    );
    const ctx = mockCheckContext([page]);
    ctx.fetch = async () => mockFetchResult("bio", 200, "text/html");
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("returns 200");
  });

  it("fails when no author page links are found", async () => {
    const page = mockPageContext(
      "https://example.com/blog/post",
      `<html><body><p>No author links here.</p></body></html>`,
    );
    const result = await audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("No author page links found");
  });

  it("fails when the author page returns a non-200 status", async () => {
    const page = mockPageContext(
      "https://example.com/blog/post",
      `<html><body>
        <script type="application/ld+json">
        {"@context":"https://schema.org","@type":"Article","author":{"@type":"Person","name":"Jane","url":"https://example.com/authors/jane"}}
        </script>
      </body></html>`,
    );
    const ctx = mockCheckContext([page]);
    ctx.fetch = async () => mockFetchResult("", 404);
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("HTTP 404");
  });

  it("fails when no pages scanned", async () => {
    const result = await audit.audit(mockCheckContext([]));
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("No pages scanned");
  });

  it('finds author URL via HTML rel="author" link and passes when fetch returns 200', async () => {
    const page = mockPageContext(
      "https://example.com/blog/post",
      `<html><body>
        <a rel="author" href="/authors/jane">Jane Smith</a>
        <p>Article content</p>
      </body></html>`,
    );
    const ctx = mockCheckContext([page]);
    ctx.fetch = async () => mockFetchResult("bio page", 200, "text/html");
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it('finds author URL via class*="author" link', async () => {
    const page = mockPageContext(
      "https://example.com/blog/post",
      `<html><body>
        <div class="author-bio"><a href="/authors/john">John Doe</a></div>
        <p>Article content</p>
      </body></html>`,
    );
    const ctx = mockCheckContext([page]);
    ctx.fetch = async () => mockFetchResult("bio page", 200, "text/html");
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("leaves the author page unassessed when the probe gets no response", async () => {
    const page = mockPageContext(
      "https://example.com/blog/post",
      `<html><body>
        <script type="application/ld+json">
        {"@context":"https://schema.org","@type":"Article","author":{"@type":"Person","name":"Jane","url":"https://example.com/authors/jane"}}
        </script>
      </body></html>`,
    );
    const ctx = mockCheckContext([page]);
    ctx.fetch = async () => {
      throw new Error("Network error");
    };
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.message).toContain("https://example.com/authors/jane");
    expect(result.message).toContain("whether it resolves is unknown");
    expect(result.message).toContain(
      "failed before any HTTP response (Network error)",
    );
    expect(result.message).not.toContain("URL safety gate");
  });

  it("finds author URL in JSON-LD via @graph and passes when fetch returns 200", async () => {
    const page = mockPageContext(
      "https://example.com/blog/post",
      `<html><body>
        <script type="application/ld+json">
        {"@context":"https://schema.org","@graph":[{"@type":"Article","author":{"@type":"Person","name":"Jane","url":"https://example.com/authors/jane"}}]}
        </script>
      </body></html>`,
    );
    const ctx = mockCheckContext([page]);
    ctx.fetch = async () => mockFetchResult("bio page", 200, "text/html");
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("finds author URL when JSON-LD is a top-level array", async () => {
    const page = mockPageContext(
      "https://example.com/blog/post",
      `<html><body>
        <script type="application/ld+json">
        [{"@context":"https://schema.org","@type":"Article","author":{"@type":"Person","name":"Jane","url":"https://example.com/authors/jane"}}]
        </script>
      </body></html>`,
    );
    const ctx = mockCheckContext([page]);
    ctx.fetch = async () => mockFetchResult("bio page", 200, "text/html");
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("finds author URL when author is an array of person objects", async () => {
    const page = mockPageContext(
      "https://example.com/blog/post",
      `<html><body>
        <script type="application/ld+json">
        {"@context":"https://schema.org","@type":"Article","author":[{"@type":"Person","name":"Jane","url":"https://example.com/authors/jane"},{"@type":"Person","name":"John"}]}
        </script>
      </body></html>`,
    );
    const ctx = mockCheckContext([page]);
    ctx.fetch = async () => mockFetchResult("bio page", 200, "text/html");
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("handles @type as array with non-string element (covers lines 25-27 Array.isArray + typeof false)", async () => {
    const page = mockPageContext(
      "https://example.com/blog/post",
      `<html><body>
        <script type="application/ld+json">
        {"@context":"https://schema.org","@type":[null,"Article"],"author":{"@type":"Person","name":"Jane","url":"https://example.com/authors/jane"}}
        </script>
      </body></html>`,
    );
    const ctx = mockCheckContext([page]);
    ctx.fetch = async () => mockFetchResult("bio page", 200, "text/html");
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("handles null in @graph (covers line 14 walk null check)", async () => {
    const page = mockPageContext(
      "https://example.com/blog/post",
      `<html><body>
        <script type="application/ld+json">
        {"@context":"https://schema.org","@graph":[null,{"@type":"Article","author":{"@type":"Person","name":"Jane","url":"https://example.com/authors/jane"}}]}
        </script>
      </body></html>`,
    );
    const ctx = mockCheckContext([page]);
    ctx.fetch = async () => mockFetchResult("bio page", 200, "text/html");
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("skips Article with no author property (covers line 97 continue)", async () => {
    const page = mockPageContext(
      "https://example.com/blog/post",
      `<html><body>
        <script type="application/ld+json">
        {"@context":"https://schema.org","@type":"Article","name":"Article Without Author"}
        </script>
        <p>No author info here.</p>
      </body></html>`,
    );
    const result = await audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("No author page links found");
  });

  it("handles null in author array (covers line 100 false branch)", async () => {
    const page = mockPageContext(
      "https://example.com/blog/post",
      `<html><body>
        <script type="application/ld+json">
        {"@context":"https://schema.org","@type":"Article","author":[null,{"@type":"Person","name":"Jane","url":"https://example.com/authors/jane"}]}
        </script>
      </body></html>`,
    );
    const ctx = mockCheckContext([page]);
    ctx.fetch = async () => mockFetchResult("bio page", 200, "text/html");
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("ignores HTML author anchor with no href attribute (covers line 113 if(href) false branch)", async () => {
    const page = mockPageContext(
      "https://example.com/blog/post",
      `<html><body>
        <a rel="author">Author With No Link</a>
        <p>No JSON-LD or valid author URL here.</p>
      </body></html>`,
    );
    const result = await audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("No author page links found");
  });

  it("covers catch block when page URL is invalid making relative href resolution throw", async () => {
    const page = mockPageContext(
      "https://example.com/blog/post",
      `<html><body>
        <a rel="author" href="/authors/jane">Jane Smith</a>
      </body></html>`,
    );
    page.url = ":::not-a-valid-url:::";
    const result = await audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("No author page links found");
  });
  it("ignores a relative JSON-LD author url and an unparseable href", async () => {
    const page = mockPageContext(
      "https://example.com/blog/post",
      `<html><body>
        <script type="application/ld+json">
        {"@type":"Article","author":{"@type":"Person","name":"Jane","url":"/authors/jane"}}
        </script>
        <a rel="author" href="http://[::1">Jane</a>
      </body></html>`,
    );
    const result = await audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.found).toBe("No author URLs found");
  });

  it("resolves a relative rel=author href against the page URL", async () => {
    const page = mockPageContext(
      "https://example.com/blog/post",
      `<html><body><a rel="author" href="../people/jane">Jane</a></body></html>`,
    );
    const ctx = mockCheckContext([page]);
    const seen: string[] = [];
    ctx.fetch = async ({ url }: { url: string }) => {
      seen.push(url);
      return mockFetchResult("bio", 200, "text/html");
    };
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(seen).toEqual(["https://example.com/people/jane"]);
  });

  it("probes the JSON-LD author url before an HTML byline link", async () => {
    const page = mockPageContext(
      "https://example.com/blog/post",
      `<html><body>
        <script type="application/ld+json">
        {"@type":"Article","author":{"@type":"Person","name":"Jane","url":"https://example.com/a/jane"}}
        </script>
        <a rel="author" href="/b/jane">Jane</a>
      </body></html>`,
    );
    const ctx = mockCheckContext([page]);
    ctx.fetch = async ({ url }: { url: string }) =>
      mockFetchResult("", url.endsWith("/a/jane") ? 500 : 200, "text/html");
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("returned HTTP 500");
    expect(result.found).toContain("https://example.com/a/jane");
  });

  it("is notApplicable when the probe returns no result at all", async () => {
    const page = mockPageContext(
      "https://example.com/blog/post",
      `<html><body><a rel="author" href="/authors/jane">Jane</a></body></html>`,
    );
    const ctx = mockCheckContext([page]);
    ctx.fetch = async () => undefined as never;
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.message).toContain("URL safety gate");
  });

  it("does not throw on malformed JSON-LD", async () => {
    const page = mockPageContext(
      "https://example.com/blog/post",
      `<html><body><script type="application/ld+json">{"@type":"Article",</script></body></html>`,
    );
    const result = await audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Fail);
  });
});

describe("AuthorPageAudit — redirects", () => {
  it("follows a redirect to a working author page", async () => {
    const page = mockPageContext(
      "https://example.com/blog/post",
      `<html><body><a rel="author" href="/authors/jane">Jane Smith</a></body></html>`,
    );
    const ctx = mockCheckContext([page]);
    // The author URL answers 301 unless the redirect is followed, as a
    // canonicalising server would.
    ctx.fetch = async (request) =>
      request.followRedirects
        ? {
            ...mockFetchResult("bio", 200, "text/html"),
            url: "https://example.com/authors/jane",
            finalUrl: "https://example.com/team/jane/",
          }
        : mockFetchResult("", 301);
    const result = await new AuthorPageAudit().audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found ?? "").toContain("HTTP 200");
  });

  // WordPress sends a disabled author archive to the homepage; other CMSs
  // send it to a sign-in page. Neither is a bio page.
  it.each([
    "https://example.com/",
    "https://example.com/wp-login.php?redirect_to=x",
  ])("fails an author link that redirects to %s", async (finalUrl) => {
    const page = mockPageContext(
      "https://example.com/blog/post",
      `<html><body><a rel="author" href="/authors/jane">Jane Smith</a></body></html>`,
    );
    const ctx = mockCheckContext([page]);
    ctx.fetch = async (request) =>
      request.followRedirects
        ? {
            ...mockFetchResult("home", 200, "text/html"),
            url: "https://example.com/authors/jane",
            finalUrl,
          }
        : mockFetchResult("", 301);
    const result = await new AuthorPageAudit().audit(ctx);
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message ?? "").toContain("not an author page");
  });
});
