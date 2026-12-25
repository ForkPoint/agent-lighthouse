import { describe, it, expect } from "vitest";
import { NamedAuthorAudit } from "./named-author";
import { mockCheckContext, mockPageContext } from "#core/__tests__/test-utils";
import { CheckStatus } from "#core/types";

describe("NamedAuthorAudit", () => {
  const audit = new NamedAuthorAudit();

  it("passes with a named author in JSON-LD", () => {
    const page = mockPageContext(
      "https://example.com/blog/post",
      `<html><body>
        <script type="application/ld+json">
        {"@context":"https://schema.org","@type":"Article","author":{"@type":"Person","name":"Jane Smith"}}
        </script>
        <p>Content</p>
      </body></html>`,
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("Named author found in JSON-LD");
    expect(result.message).toContain("Jane Smith");
  });

  it("passes with a named author in meta tag", () => {
    const page = mockPageContext(
      "https://example.com/blog/post",
      `<html><head><meta name="author" content="John Doe"></head><body><p>Content</p></body></html>`,
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("meta tag");
    expect(result.message).toContain("John Doe");
  });

  it("passes with a visible byline", () => {
    const page = mockPageContext(
      "https://example.com/blog/post",
      `<html><body><span class="author">Alice Brown</span><p>Content</p></body></html>`,
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("visible byline");
  });

  it("fails when only a generic author name is present", () => {
    const page = mockPageContext(
      "https://example.com/blog/post",
      `<html><body><span class="author">Staff</span><p>Content</p></body></html>`,
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("No named author attribution found");
  });

  it("fails when no author info is present", () => {
    const page = mockPageContext(
      "https://example.com/blog/post",
      `<html><body><article><p>Just content with no author.</p></article></body></html>`,
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("No named author attribution found");
  });

  it("fails when no pages scanned", () => {
    const result = audit.audit(mockCheckContext([]));
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("No pages scanned");
  });

  it("passes when author is a plain string name in JSON-LD (not an object)", () => {
    const page = mockPageContext(
      "https://example.com/blog/post",
      `<html><body>
        <script type="application/ld+json">
        {"@context":"https://schema.org","@type":"Article","author":"Jane Smith"}
        </script>
        <p>Content</p>
      </body></html>`,
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("Jane Smith");
  });

  it("finds author via @graph in JSON-LD", () => {
    const page = mockPageContext(
      "https://example.com/blog/post",
      `<html><body>
        <script type="application/ld+json">
        {"@context":"https://schema.org","@graph":[{"@type":"Article","author":{"@type":"Person","name":"Alice Johnson"}}]}
        </script>
        <p>Content</p>
      </body></html>`,
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("Alice Johnson");
  });

  it("handles null item in @graph (covers line 14 walk null check)", () => {
    const page = mockPageContext(
      "https://example.com/blog/post",
      `<html><body>
        <script type="application/ld+json">
        {"@context":"https://schema.org","@graph":[null,{"@type":"Article","author":{"@type":"Person","name":"Dana White"}}]}
        </script>
        <p>Content</p>
      </body></html>`,
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("Dana White");
  });

  it("finds author when JSON-LD is a top-level array", () => {
    const page = mockPageContext(
      "https://example.com/blog/post",
      `<html><body>
        <script type="application/ld+json">
        [{"@context":"https://schema.org","@type":"BlogPosting","author":{"@type":"Person","name":"Bob Martin"}}]
        </script>
        <p>Content</p>
      </body></html>`,
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("Bob Martin");
  });

  it("handles @type as array with non-string element (covers lines 25-27 Array.isArray + typeof false)", () => {
    const page = mockPageContext(
      "https://example.com/blog/post",
      `<html><body>
        <script type="application/ld+json">
        {"@context":"https://schema.org","@type":[null,"Article"],"author":{"@type":"Person","name":"Grace Lee"}}
        </script>
        <p>Content</p>
      </body></html>`,
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("Grace Lee");
  });

  it("handles author object without name property (covers line 118 ?? empty-string fallback)", () => {
    const page = mockPageContext(
      "https://example.com/blog/post",
      `<html><body>
        <script type="application/ld+json">
        {"@context":"https://schema.org","@type":"Article","author":{"@type":"Person"}}
        </script>
        <span class="author">Hank Evans</span>
      </body></html>`,
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("visible byline");
    expect(result.message).toContain("Hank Evans");
  });

  it("skips generic author string names in JSON-LD and falls through to other checks", () => {
    const page = mockPageContext(
      "https://example.com/blog/post",
      `<html><body>
        <script type="application/ld+json">
        {"@context":"https://schema.org","@type":"Article","author":"Admin"}
        </script>
        <span class="author">Alice Brown</span>
      </body></html>`,
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("visible byline");
  });

  it('passes with a visible byline via rel="author"', () => {
    const page = mockPageContext(
      "https://example.com/blog/post",
      `<html><body><a rel="author">Carol White</a><p>Content</p></body></html>`,
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("visible byline");
  });

  it("skips Article JSON-LD with no author property (covers line 110 continue)", () => {
    const page = mockPageContext(
      "https://example.com/blog/post",
      `<html><body>
        <script type="application/ld+json">
        {"@context":"https://schema.org","@type":"Article","name":"Article Without Author"}
        </script>
        <p>Content here with no byline.</p>
      </body></html>`,
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("No named author attribution found");
  });

  it("handles null and valid object in author array (covers lines 112 array branch and 117-118 null fallback)", () => {
    const page = mockPageContext(
      "https://example.com/blog/post",
      `<html><body>
        <script type="application/ld+json">
        {"@context":"https://schema.org","@type":"Article","author":[null,{"@type":"Person","name":"Valid Author"}]}
        </script>
      </body></html>`,
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("Valid Author");
  });
  const art = (head: string, body = "") =>
    mockPageContext(
      "https://example.com/blog/post",
      `<html><head>${head}</head><body>${body}</body></html>`,
    );

  it("treats generic names case-insensitively in every source", () => {
    const page = art(
      '<meta name="author" content="ADMIN"><script type="application/ld+json">{"@type":"Article","author":" Webmaster "}</script>',
      '<span class="byline">  Editor </span>',
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.found).toBe("Not found");
  });

  it("falls back to the meta tag when JSON-LD names only a generic author", () => {
    const page = art(
      '<meta name="author" content="Jane Smith"><script type="application/ld+json">{"@type":"Article","author":{"@type":"Person","name":"Staff"}}</script>',
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("meta tag");
  });

  it("passes on the second name in a JSON-LD author array of strings", () => {
    const page = art(
      '<script type="application/ld+json">{"@type":"Article","author":["Team","Ana Lima"]}</script>',
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toBe("Ana Lima");
  });

  it("prefers a byline class over rel=author", () => {
    const page = art(
      "",
      '<p class="post-byline">Ana Lima</p><a rel="author" href="/x">Other Name</a>',
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.found).toBe("Ana Lima");
  });

  it("does not throw on malformed JSON-LD", () => {
    const page = art('<script type="application/ld+json">{"author":</script>');
    expect(audit.audit(mockCheckContext([page])).status).toBe(CheckStatus.Fail);
  });
});
