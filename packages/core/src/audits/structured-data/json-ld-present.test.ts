import { describe, it, expect } from "vitest";
import { JsonLdPresentAudit } from "./json-ld-present";
import { mockPageContext, mockCheckContext } from "#core/__tests__/test-utils";
import { parsePageContext } from "#core/page-context";
import { CheckStatus } from "#core/types";
import { AuditResultSchema } from "#core/schemas";

const ld = (obj: unknown) =>
  `<script type="application/ld+json">${JSON.stringify(obj)}</script>`;

describe("JsonLdPresentAudit", () => {
  const audit = new JsonLdPresentAudit();

  it("passes when a JSON-LD block is present", () => {
    const html = `<html><head>${ld({
      "@context": "https://schema.org",
      "@type": "Organization",
      name: "Acme",
    })}</head><body></body></html>`;
    const ctx = mockCheckContext([
      mockPageContext("https://example.com/", html, 0),
    ]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("Found 1 JSON-LD block(s)");
  });

  it("passes when JSON-LD is a top-level array (counts as one block)", () => {
    const html = `<html><head>${ld([
      { "@context": "https://schema.org", "@type": "Product", name: "Shoe" },
    ])}</head><body></body></html>`;
    const ctx = mockCheckContext([
      mockPageContext("https://example.com/products/shoe", html, 1),
    ]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it.each([
    '<div itemscope itemtype="https://schema.org/Organization"><span itemprop="name">Example</span></div>',
    '<div vocab="https://schema.org/" typeof="Organization"><span property="name">Example</span></div>',
  ])("accepts equivalent structured data: %s", (html) => {
    const url = "https://example.com/";
    const page = {
      ...mockPageContext(url, html),
      ...parsePageContext(url, html),
    };
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("Microdata or RDFa");
  });

  it("fails when no supported markup is found", () => {
    const html = "<html><head></head><body><h1>Hello</h1></body></html>";
    const ctx = mockCheckContext([
      mockPageContext("https://example.com/", html, 0),
    ]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("No readable JSON-LD, Microdata or RDFa");
  });

  it("counts JSON-LD blocks across every sampled page", () => {
    const block = ld({ "@context": "https://schema.org", "@type": "Thing" });
    const ctx = mockCheckContext([
      mockPageContext(
        "https://example.test/",
        `<html><head>${block}${block}</head></html>`,
        0,
      ),
      mockPageContext(
        "https://example.test/a",
        `<html><head>${block}</head></html>`,
        1,
      ),
    ]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain(
      "Found 3 JSON-LD block(s) across 2 page(s)",
    );
    expect(AuditResultSchema.parse(result).status).toBe(CheckStatus.Pass);
  });

  it("is not applicable when JSON-LD is declared but unreadable", () => {
    const html =
      '<html><head><script type="application/ld+json">{"@type": "Organization",</script></head><body></body></html>';
    const result = audit.audit(
      mockCheckContext([mockPageContext("https://example.test/", html, 0)]),
    );
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.message).toContain("declared but unreadable");
  });

  it("prefers a readable block over a malformed one on another page", () => {
    const ctx = mockCheckContext([
      mockPageContext(
        "https://example.test/",
        '<html><head><script type="application/ld+json">{broken</script></head></html>',
        0,
      ),
      mockPageContext(
        "https://example.test/a",
        `<html><head>${ld({ "@type": "Thing" })}</head></html>`,
        1,
      ),
    ]);
    expect(audit.audit(ctx).status).toBe(CheckStatus.Pass);
  });

  it("does not count untyped Microdata as structured data", () => {
    const url = "https://example.test/";
    const html =
      '<html><body><div itemscope><span itemprop="name">Example</span></div></body></html>';
    const page = {
      ...mockPageContext(url, html),
      ...parsePageContext(url, html),
    };
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.found).toBe("None");
  });

  it("fails without throwing on an empty sample or empty bodies", () => {
    expect(audit.audit(mockCheckContext([])).status).toBe(CheckStatus.Fail);
    const result = audit.audit(
      mockCheckContext([mockPageContext("https://example.test/", "", 0)]),
    );
    expect(result.status).toBe(CheckStatus.Fail);
  });

  it("does not throw on an empty script or a huge payload", () => {
    const big = ld({ "@type": "Thing", name: "x".repeat(500_000) });
    const html = `<html><head><script type="application/ld+json"></script>${big}</head></html>`;
    const result = audit.audit(
      mockCheckContext([mockPageContext("https://example.test/", html, 0)]),
    );
    expect(result.status).toBe(CheckStatus.Pass);
  });
});
