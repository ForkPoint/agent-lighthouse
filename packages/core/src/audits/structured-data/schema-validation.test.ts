import { describe, it, expect } from "vitest";
import { JsonLdPresentAudit } from "./json-ld-present";
import { parsePageContext } from "#core/page-context";
import { AuditResultSchema } from "#core/schemas";
import { SchemaValidationAudit } from "./schema-validation";
import { mockPageContext, mockCheckContext } from "#core/__tests__/test-utils";
import { CheckStatus } from "#core/types";

const ld = (obj: unknown) =>
  `<script type="application/ld+json">${JSON.stringify(obj)}</script>`;
const page = (head: string, url = "https://example.com/", index = 0) =>
  mockPageContext(url, `<html><head>${head}</head><body></body></html>`, index);

describe("SchemaValidationAudit", () => {
  const audit = new SchemaValidationAudit();

  it("is not applicable without JSON-LD blocks", () => {
    const ctx = mockCheckContext([page("")]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.message).toContain("No JSON-LD blocks to validate");
  });

  it("passes when a top-level block has @context and @type", () => {
    const ctx = mockCheckContext([
      page(
        ld({
          "@context": "https://schema.org",
          "@type": "WebPage",
          name: "Home",
        }),
      ),
    ]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("valid @context and @type");
  });

  it("passes when all @graph children have @context (inherited) and @type", () => {
    const ctx = mockCheckContext([
      page(
        ld({
          "@context": "https://schema.org",
          "@graph": [
            { "@type": "Organization", name: "Acme" },
            { "@type": "WebSite", url: "https://example.com" },
          ],
        }),
      ),
    ]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toBe("2/2 valid");
  });

  it("does not validate Microdata or RDFa as JSON-LD", () => {
    const page = mockPageContext(
      "https://example.com/",
      '<div itemscope itemtype="https://schema.org/Organization"><span itemprop="name">Example</span></div><div vocab="https://schema.org/" typeof="Organization"><span property="name">Example</span></div>',
    );
    expect(audit.audit(mockCheckContext([page])).status).toBe(
      CheckStatus.NotApplicable,
    );
  });

  it("fails when a block is missing @type", () => {
    const ctx = mockCheckContext([
      page(ld({ "@context": "https://schema.org", name: "No type here" })),
    ]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("missing @context or @type");
  });

  it("names the offending @type and page path in the failure message", () => {
    const ctx = mockCheckContext([
      page(
        ld({
          "@context": "https://schema.org",
          "@type": "Product",
          name: "Shoe",
        }),
      ),
      page(
        ld({ "@context": "https://schema.org", name: "No type" }),
        "https://example.com/bikes",
        1,
      ),
    ]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("missing @context or @type");
    // The reason must identify which block, by type, and where.
    expect(result.message).toContain("(untyped) on /bikes");
    expect(result.found).toBe("1/2 valid");
  });

  it("validates a top-level array-wrapped object", () => {
    const ctx = mockCheckContext([
      page(
        ld([
          {
            "@context": "https://schema.org",
            "@type": "Product",
            name: "Shoe",
          },
        ]),
      ),
    ]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("valid @context and @type");
  });
});

describe("JSON-LD syntax diagnostics from parsed pages", () => {
  const url = "https://example.com/articles/test";
  const valid = ld({ "@context": "https://schema.org", "@type": "WebPage" });
  const invalid = `<script type="application/ld+json">{"@context":"https://schema.org","@type":"Article","headline":"private fixture text",}</script>`;
  const context = (head: string) => {
    const html = `<html><head>${head}</head><body></body></html>`;
    return mockCheckContext([
      { ...page(head, url), ...parsePageContext(url, html) },
    ]);
  };

  it.each([new SchemaValidationAudit()])(
    "locates a malformed-only script before recommending new markup (%s)",
    (audit) => {
      const result = audit.audit(context(invalid));
      expect(AuditResultSchema.safeParse(result).success).toBe(true);
      expect(result.status).toBe(CheckStatus.Fail);
      expect(result.message).toContain("1 malformed JSON-LD script");
      expect(result.message).toContain("script #1");
      expect(result.pageUrl).toBe(url);
      expect(JSON.stringify(result)).not.toContain("private fixture text");
      const check = audit.toCheckResult(result);
      expect(check.pageUrl).toBe(url);
      expect(check.fix).toContain("trailing commas");
    },
  );

  it("leaves a malformed-only penalty to schema validation", () => {
    const result = new JsonLdPresentAudit().audit(context(invalid));
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.message).toContain("Schema validation");
  });

  it("fails validation while preserving valid siblings on a mixed page", () => {
    const ctx = context(`<script>const x = 1;</script>${valid}${invalid}`);
    expect(ctx.pages[0]?.jsonLd).toEqual([
      { "@context": "https://schema.org", "@type": "WebPage" },
    ]);
    const result = AuditResultSchema.parse(
      new SchemaValidationAudit().audit(ctx),
    );
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("script #2");
    expect(result.found).toContain("1/1 readable entities valid");
    expect(new JsonLdPresentAudit().audit(ctx).status).toBe(CheckStatus.Pass);
  });

  it("counts all malformed scripts and caps the displayed locations", () => {
    const result = new SchemaValidationAudit().audit(
      context(invalid.repeat(5)),
    );
    expect(result.message).toContain("5 malformed JSON-LD scripts");
    expect(result.message).toContain("script #4");
    expect(result.message).not.toContain("script #5");
    expect(result.message).toContain("+1 more");
  });

  it("retains control-character recovery", () => {
    const recoverable = `<script type="application/ld+json">{"@context":"https://schema.org","@type":"WebPage","name":"first
second"}</script>`;
    const ctx = context(recoverable);
    expect(ctx.pages[0]?.jsonLd).toEqual([
      {
        "@context": "https://schema.org",
        "@type": "WebPage",
        name: "first second",
      },
    ]);
    expect(new SchemaValidationAudit().audit(ctx).status).toBe(
      CheckStatus.Pass,
    );
  });

  it("distinguishes empty and non-document scripts from absent markup", () => {
    const empty = `<script type="application/ld+json"></script>`;
    const scalar = ld("not a document");
    const audit = new SchemaValidationAudit();
    const malformed = audit.audit(context(empty + scalar));
    expect(malformed.message).toContain("2 malformed JSON-LD scripts");
    expect(audit.audit(context("")).message).toContain(
      "No JSON-LD blocks to validate",
    );
  });
});

describe("SchemaValidationAudit — branch coverage", () => {
  const audit = new SchemaValidationAudit();
  const one = (obj: unknown, url = "https://example.test/") =>
    mockCheckContext([page(ld(obj), url)]);

  it("fails a typed top-level block with no @context", () => {
    const result = audit.audit(one({ "@type": "WebPage", name: "No context" }));
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("WebPage on /");
    expect(result.found).toBe("0/1 valid");
    expect(AuditResultSchema.parse(result).status).toBe(CheckStatus.Fail);
  });

  it("is not applicable when the only blocks are pure @id references", () => {
    const result = audit.audit(
      one([
        { "@id": "https://example.test/#org" },
        { "@context": "https://schema.org", "@id": "#x" },
      ]),
    );
    expect(result.status).toBe(CheckStatus.NotApplicable);
  });

  it("labels an array @type by its first string and a URL @type by its last segment", () => {
    const ctx = mockCheckContext([
      page(
        ld({ "@type": ["", "NewsArticle"], name: "a" }),
        "https://example.test/a",
      ),
      page(
        ld({ "@type": "https://schema.org/Recipe", name: "b" }),
        "https://example.test/b",
      ),
    ]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("NewsArticle on /a");
    expect(result.message).toContain("Recipe on /b");
  });

  it("caps the named offenders at four and counts the rest", () => {
    const pages = Array.from({ length: 6 }, (_, i) =>
      page(
        ld({ "@type": "Thing", name: `n${i}` }),
        `https://example.test/p${i}`,
        i,
      ),
    );
    const result = audit.audit(mockCheckContext(pages));
    expect(result.message).toContain("6 of 6 schema block(s)");
    expect(result.message).toContain("+2 more");
    expect(result.message).not.toContain("/p4");
  });

  it("deduplicates identical offenders on one page", () => {
    const html = ld({ "@type": "Thing" }) + ld({ "@type": "Thing" });
    const result = audit.audit(
      mockCheckContext([page(html, "https://example.test/x")]),
    );
    expect(result.message).toContain("2 of 2 schema block(s)");
    expect(result.message?.match(/Thing on \/x/g)).toHaveLength(1);
  });

  it("reports a malformed script with no readable entities", () => {
    const html =
      '<html><head><script type="application/ld+json">{"a":</script></head></html>';
    const result = audit.audit(
      mockCheckContext([mockPageContext("https://example.test/", html)]),
    );
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.found).toContain("No readable entities to validate");
  });

  it("does not throw on a huge or deeply nested block", () => {
    let deep: Record<string, unknown> = { "@type": "Thing", name: "leaf" };
    for (let i = 0; i < 200; i += 1) deep = { "@type": "Thing", hasPart: deep };
    const result = audit.audit(
      one({
        "@context": "https://schema.org",
        ...deep,
        description: "x".repeat(200_000),
      }),
    );
    expect(result.status).toBe(CheckStatus.Pass);
    // Only the top-level entity is judged; nested hasPart values are not.
    expect(result.message).toContain("All 1 schema block(s)");
  });
});

describe("SchemaValidationAudit — top-level entities only", () => {
  const audit = new SchemaValidationAudit();
  const one = (obj: unknown) =>
    mockCheckContext([page(ld(obj), "https://example.com/")]);

  it("passes a typed Product whose nested offers map carries no @type", () => {
    const result = audit.audit(
      one({
        "@context": "https://schema.org",
        "@type": "Product",
        name: "X",
        offers: { price: "1", priceCurrency: "USD" },
      }),
    );
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toBe("1/1 valid");
  });

  it("passes a typed entity whose property is a JSON-LD value object", () => {
    const result = audit.audit(
      one({
        "@context": "https://schema.org",
        "@type": "Article",
        headline: { "@value": "Hi", "@language": "en" },
      }),
    );
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("checks @graph members, not their nested property values", () => {
    const result = audit.audit(
      one({
        "@context": "https://schema.org",
        "@graph": [
          {
            "@type": "Product",
            name: "X",
            offers: { price: "1", priceCurrency: "USD" },
          },
          { name: "untyped member" },
        ],
      }),
    );
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.found).toBe("1/2 valid");
  });

  it("does not write the inherited @context into the page's parsed JSON-LD", () => {
    const ctx = one({
      "@context": "https://schema.org",
      "@graph": [{ "@type": "Product", name: "X", offers: { price: "1" } }],
    });
    const before = JSON.stringify(ctx.pages[0]?.jsonLd);
    audit.audit(ctx);
    expect(JSON.stringify(ctx.pages[0]?.jsonLd)).toBe(before);
  });
});
