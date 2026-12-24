import { describe, it, expect } from "vitest";
import { LastModifiedSchemaAudit } from "./last-modified-schema";
import { mockCheckContext, mockPageContext } from "#core/__tests__/test-utils";
import { CheckStatus } from "#core/types";

describe("LastModifiedSchemaAudit", () => {
  const audit = new LastModifiedSchemaAudit();

  it("passes when dateModified differs from datePublished", () => {
    const page = mockPageContext(
      "https://example.com/blog/post",
      `<html><body>
        <script type="application/ld+json">
        {"@context":"https://schema.org","@type":"Article","datePublished":"2025-01-01T10:00:00Z","dateModified":"2025-01-20T10:00:00Z"}
        </script>
      </body></html>`,
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("differs from datePublished");
  });

  it("reports when dateModified equals datePublished", () => {
    const page = mockPageContext(
      "https://example.com/blog/post",
      `<html><body>
        <script type="application/ld+json">
        {"@context":"https://schema.org","@type":"Article","datePublished":"2025-01-01T10:00:00Z","dateModified":"2025-01-01T10:00:00Z"}
        </script>
      </body></html>`,
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("equals datePublished");
  });

  it("is not applicable when no dateModified is present", () => {
    const page = mockPageContext(
      "https://example.com/blog/post",
      `<html><body>
        <script type="application/ld+json">
        {"@context":"https://schema.org","@type":"Article","datePublished":"2025-01-01T10:00:00Z"}
        </script>
      </body></html>`,
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.message).toContain("No dateModified found");
  });

  it("is not applicable when no pages were scanned", () => {
    const result = audit.audit(mockCheckContext([]));
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.message).toContain("No pages scanned");
  });

  it("reports when dateModified is set but datePublished is absent", () => {
    const page = mockPageContext(
      "https://example.com/blog/post",
      `<html><body>
        <script type="application/ld+json">
        {"@context":"https://schema.org","@type":"Article","dateModified":"2025-01-20T10:00:00Z"}
        </script>
      </body></html>`,
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("no datePublished");
    expect(audit.toCheckResult(result).weight).toBe(0);
  });

  it("finds dateModified via @graph and passes when it differs from datePublished", () => {
    const page = mockPageContext(
      "https://example.com/blog/post",
      `<html><body>
        <script type="application/ld+json">
        {"@context":"https://schema.org","@graph":[{"@type":"Article","datePublished":"2025-01-01T10:00:00Z","dateModified":"2025-02-01T10:00:00Z"}]}
        </script>
      </body></html>`,
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("finds dateModified in a top-level JSON-LD array", () => {
    const page = mockPageContext(
      "https://example.com/blog/post",
      `<html><body>
        <script type="application/ld+json">
        [{"@context":"https://schema.org","@type":"BlogPosting","datePublished":"2025-01-01","dateModified":"2025-03-01"}]
        </script>
      </body></html>`,
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("handles null item in @graph gracefully (covers line 14 walk null check)", () => {
    const page = mockPageContext(
      "https://example.com/blog/post",
      `<html><body>
        <script type="application/ld+json">
        {"@context":"https://schema.org","@graph":[null,{"@type":"Article","datePublished":"2025-01-01T10:00:00Z","dateModified":"2025-02-01T10:00:00Z"}]}
        </script>
      </body></html>`,
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("differs from datePublished");
  });

  it("handles @type as array with non-string element (covers lines 25-27 Array.isArray + typeof false)", () => {
    const page = mockPageContext(
      "https://example.com/blog/post",
      `<html><body>
        <script type="application/ld+json">
        {"@context":"https://schema.org","@type":[null,"Article"],"datePublished":"2025-01-01T10:00:00Z","dateModified":"2025-03-01T10:00:00Z"}
        </script>
      </body></html>`,
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("differs from datePublished");
  });

  it("reports when dateModified is a string but datePublished is a non-string value", () => {
    const page = mockPageContext(
      "https://example.com/blog/post",
      `<html><body>
        <script type="application/ld+json">
        {"@context":"https://schema.org","@type":"Article","datePublished":1735725600,"dateModified":"2025-01-20T10:00:00Z"}
        </script>
      </body></html>`,
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("no datePublished for comparison");
    expect(result.found).toBe("dateModified: 2025-01-20T10:00:00Z");
  });
  const ld = (json: object, url = "https://example.com/blog/post", i = 0) =>
    mockPageContext(
      url,
      `<html><head><script type="application/ld+json">${JSON.stringify(json)}</script></head><body></body></html>`,
      i,
    );

  it.each(["2025-02-30", "2025-13-01", "2025-01-01T25:00:00Z", "", "   "])(
    "ignores an invalid dateModified %j",
    (value) => {
      const result = audit.audit(
        mockCheckContext([ld({ "@type": "Article", dateModified: value })]),
      );
      expect(result.status).toBe(CheckStatus.NotApplicable);
    },
  );

  it("finds dateModified on a later page", () => {
    const result = audit.audit(
      mockCheckContext([
        ld({ "@type": "Article", datePublished: "2025-01-01" }),
        ld(
          { "@type": "BlogPosting", dateModified: "2025-03-01" },
          "https://example.com/blog/two",
          1,
        ),
      ]),
    );
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.pageUrl).toBe("https://example.com/blog/two");
  });

  it("does not read dateModified from a non-article node", () => {
    const result = audit.audit(
      mockCheckContext([
        ld({ "@type": "Product", dateModified: "2025-03-01" }),
      ]),
    );
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.message).toContain("No dateModified");
  });

  it("does not throw on malformed JSON-LD", () => {
    const page = mockPageContext(
      "https://example.com/blog/post",
      '<script type="application/ld+json">{"@type":"Article","dateModified":</script>',
    );
    expect(audit.audit(mockCheckContext([page])).status).toBe(
      CheckStatus.NotApplicable,
    );
  });
});
