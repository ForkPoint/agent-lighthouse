import { describe, it, expect } from "vitest";
import { AuthorSameAsAudit } from "./author-same-as";
import { mockCheckContext, mockPageContext } from "#core/__tests__/test-utils";
import { CheckStatus } from "#core/types";

describe("AuthorSameAsAudit", () => {
  const audit = new AuthorSameAsAudit();

  it("passes when author has a sameAs array of external profile URLs", () => {
    const page = mockPageContext(
      "https://example.com/blog/post",
      `<html><body>
        <script type="application/ld+json">
        {"@context":"https://schema.org","@type":"Article","author":{"@type":"Person","name":"Jane","sameAs":["https://linkedin.com/in/jane","https://twitter.com/jane"]}}
        </script>
      </body></html>`,
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("2 external profile URL(s)");
  });

  it("passes when author has a single string sameAs URL", () => {
    const page = mockPageContext(
      "https://example.com/blog/post",
      `<html><body>
        <script type="application/ld+json">
        {"@context":"https://schema.org","@type":"Person","name":"Jane","sameAs":"https://github.com/jane"}
        </script>
      </body></html>`,
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("external profile URL");
  });

  it("fails when author has no sameAs", () => {
    const page = mockPageContext(
      "https://example.com/blog/post",
      `<html><body>
        <script type="application/ld+json">
        {"@context":"https://schema.org","@type":"Article","author":{"@type":"Person","name":"Jane"}}
        </script>
      </body></html>`,
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("No author sameAs");
  });

  it("fails when no pages scanned", () => {
    const result = audit.audit(mockCheckContext([]));
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("No pages scanned");
  });

  it("passes when JSON-LD uses a top-level array containing Person with sameAs", () => {
    const page = mockPageContext(
      "https://example.com/blog/post",
      `<html><body>
        <script type="application/ld+json">
        [{"@context":"https://schema.org","@type":"Person","name":"Jane","sameAs":["https://linkedin.com/in/jane"]}]
        </script>
      </body></html>`,
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("passes when author sameAs is inside a @graph block", () => {
    const page = mockPageContext(
      "https://example.com/blog/post",
      `<html><body>
        <script type="application/ld+json">
        {"@context":"https://schema.org","@graph":[{"@type":"Article","author":{"@type":"Person","name":"Jane","sameAs":["https://twitter.com/jane"]}}]}
        </script>
      </body></html>`,
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("fails when sameAs array contains no http/https URLs", () => {
    const page = mockPageContext(
      "https://example.com/blog/post",
      `<html><body>
        <script type="application/ld+json">
        {"@context":"https://schema.org","@type":"Article","author":{"@type":"Person","name":"Jane","sameAs":["not-a-url","ftp://example.com"]}}
        </script>
      </body></html>`,
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Fail);
  });

  it("fails when author is an array but none has sameAs", () => {
    const page = mockPageContext(
      "https://example.com/blog/post",
      `<html><body>
        <script type="application/ld+json">
        {"@context":"https://schema.org","@type":"Article","author":[{"@type":"Person","name":"Jane"},{"@type":"Person","name":"John"}]}
        </script>
      </body></html>`,
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Fail);
  });

  it("handles null item in @graph gracefully (covers line 14 walk null check)", () => {
    const page = mockPageContext(
      "https://example.com/blog/post",
      `<html><body>
        <script type="application/ld+json">
        {"@context":"https://schema.org","@graph":[null,{"@type":"Article","author":{"@type":"Person","name":"Jane","sameAs":"https://github.com/jane"}}]}
        </script>
      </body></html>`,
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("handles @type as array with non-string element (covers lines 25-27 Array.isArray + typeof false)", () => {
    const page = mockPageContext(
      "https://example.com/blog/post",
      `<html><body>
        <script type="application/ld+json">
        {"@context":"https://schema.org","@type":[null,"Article"],"author":{"@type":"Person","name":"Jane","sameAs":["https://twitter.com/jane"]}}
        </script>
      </body></html>`,
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("skips Article with no author property (covers line 99 continue)", () => {
    const page = mockPageContext(
      "https://example.com/blog/post",
      `<html><body>
        <script type="application/ld+json">
        {"@context":"https://schema.org","@type":"Article","name":"Article Without Author"}
        </script>
        <p>No author here.</p>
      </body></html>`,
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("No author sameAs");
  });

  it("handles null in author array (covers line 103 null check)", () => {
    const page = mockPageContext(
      "https://example.com/blog/post",
      `<html><body>
        <script type="application/ld+json">
        {"@context":"https://schema.org","@type":"Article","author":[null,{"@type":"Person","name":"Jane","sameAs":["https://linkedin.com/in/jane"]}]}
        </script>
      </body></html>`,
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Pass);
  });
  const ld = (json: string) =>
    mockPageContext(
      "https://example.com/blog/post",
      `<html><body><script type="application/ld+json">${json}</script></body></html>`,
    );

  it("lists at most three sameAs URLs in found", () => {
    const page = ld(
      JSON.stringify({
        "@type": "Article",
        author: {
          "@type": "Person",
          name: "Jane",
          sameAs: [
            "https://a.example.test/1",
            42,
            "https://b.example.test/2",
            "https://c.example.test/3",
            "https://d.example.test/4",
          ],
        },
      }),
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("4 external profile URL(s)");
    expect(result.found).not.toContain("d.example.test");
  });

  it("fails when author is a plain string", () => {
    const page = ld('{"@type":"Article","author":"Jane Smith"}');
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.found).toBe("Not found");
  });

  it("fails on a non-http sameAs string", () => {
    const page = ld(
      '{"@type":"Article","author":{"@type":"Person","name":"J","sameAs":"javascript:alert(1)"}}',
    );
    expect(audit.audit(mockCheckContext([page])).status).toBe(CheckStatus.Fail);
  });

  it("fails on an empty sameAs array", () => {
    const page = ld(
      '{"@type":"Article","author":{"@type":"Person","name":"J","sameAs":[]}}',
    );
    expect(audit.audit(mockCheckContext([page])).status).toBe(CheckStatus.Fail);
  });

  it("passes on a standalone Person node with sameAs", () => {
    const page = ld(
      '{"@type":"Person","name":"Jane","sameAs":["https://profiles.example.test/jane"]}',
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toBe("https://profiles.example.test/jane");
  });

  it("does not throw on malformed JSON-LD or a page without JSON-LD", () => {
    const bad = ld('{"@type":"Article","author":');
    const none = mockPageContext("https://example.com/x", "");
    expect(audit.audit(mockCheckContext([bad, none])).status).toBe(
      CheckStatus.Fail,
    );
  });
});
