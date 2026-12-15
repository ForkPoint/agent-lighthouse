import { describe, it, expect } from "vitest";
import { ProductIdentifiersAudit } from "./product-identifiers";
import { mockPageContext, mockCheckContext } from "#core/__tests__/test-utils";
import { CheckStatus } from "#core/types";

const ld = (obj: unknown) =>
  `<script type="application/ld+json">${JSON.stringify(obj)}</script>`;
const productPage = (head: string) =>
  mockPageContext(
    "https://example.com/products/widget",
    `<html><head>${head}</head><body></body></html>`,
    1,
  );

// Google's variant layout: shared properties on the ProductGroup, the
// varying ones and each variant's own Offer under hasVariant.
const productGroup = (offers: Record<string, unknown> = {}) => ({
  "@context": "https://schema.org",
  "@type": "ProductGroup",
  productGroupID: "SHIRT",
  name: "Shirt",
  brand: { "@type": "Brand", name: "Acme" },
  category: "Shirts",
  ...offers,
  hasVariant: ["S", "M"].map((size) => ({
    "@type": "Product",
    sku: `SHIRT-${size}`,
    size,
    offers: {
      "@type": "Offer",
      price: 45,
      priceCurrency: "EUR",
      availability: "https://schema.org/InStock",
    },
  })),
});

describe("ProductIdentifiersAudit", () => {
  const audit = new ProductIdentifiersAudit();

  it("is not applicable without Product schema", () => {
    const ctx = mockCheckContext([
      productPage(
        ld({
          "@context": "https://schema.org",
          "@type": "Organization",
          name: "Acme",
        }),
      ),
    ]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.message).toContain("No Product schema found");
  });

  it("passes when a Product has a SKU", () => {
    const ctx = mockCheckContext([
      productPage(
        ld({
          "@context": "https://schema.org",
          "@type": "Product",
          name: "Widget",
          sku: "SKU-1",
        }),
      ),
    ]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("sku");
  });

  it("detects an array-wrapped Product (top-level `[{...}]`)", () => {
    const ctx = mockCheckContext([
      productPage(
        ld([
          {
            "@context": "https://schema.org",
            "@type": "Product",
            name: "Widget",
            gtin13: "1234567890123",
          },
        ]),
      ),
    ]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("detects identifiers on a Product nested inside @graph", () => {
    const ctx = mockCheckContext([
      productPage(
        ld({
          "@context": "https://schema.org",
          "@graph": [{ "@type": "Product", name: "Widget", mpn: "MPN-1" }],
        }),
      ),
    ]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("is not applicable when no identifier is declared", () => {
    const ctx = mockCheckContext([
      productPage(
        ld({
          "@context": "https://schema.org",
          "@type": "Product",
          name: "Widget",
        }),
      ),
    ]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.message).toContain("No unique product identifiers");
  });

  it("fails for a declared identifier containing only whitespace", () => {
    const page = mockPageContext(
      "https://example.com/products/widget",
      '<script type="application/ld+json">{"@context":"https://schema.org","@type":"Product","name":"Widget","sku":" "}</script>',
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("Declared product identifiers");
  });

  it("reports an empty GTIN alongside a usable SKU", () => {
    const page = mockPageContext(
      "https://example.com/products/widget",
      '<script type="application/ld+json">{"@context":"https://schema.org","@type":"Product","name":"Widget","sku":"W-1","gtin13":""}</script>',
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.found).toContain("sku");
    expect(result.found).toContain("gtin13");
  });

  it("detects a Product with array @type and a SKU (Array.isArray branch)", () => {
    // @type as an array triggers the Array.isArray branch in matchesAnyType
    const ctx = mockCheckContext([
      productPage(
        ld({
          "@context": "https://schema.org",
          "@type": ["Product", "IndividualProduct"],
          name: "Widget",
          sku: "SKU-ARRAY",
        }),
      ),
    ]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("sku");
  });

  it("reads identifiers from a ProductGroup's variants", () => {
    const result = audit.audit(
      mockCheckContext([productPage(ld(productGroup()))]),
    );
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toBe("sku");
  });
});
