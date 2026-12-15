import { describe, it, expect } from "vitest";
import { JsonLdPresentAudit } from "./json-ld-present";
import { mockPageContext, mockCheckContext } from "#core/__tests__/test-utils";
import { parsePageContext } from "#core/page-context";
import { CheckStatus } from "#core/types";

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
});
