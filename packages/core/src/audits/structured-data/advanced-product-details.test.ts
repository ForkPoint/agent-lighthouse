import { describe, it, expect } from "vitest";
import { ProductDetailsAudit } from "./advanced-product-details";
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

describe("ProductDetailsAudit", () => {
  const audit = new ProductDetailsAudit();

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

  it("passes with brand, category, and availability (availability via offers)", () => {
    const ctx = mockCheckContext([
      productPage(
        ld({
          "@context": "https://schema.org",
          "@type": "Product",
          name: "Widget",
          brand: { "@type": "Brand", name: "Acme" },
          category: "Electronics",
          offers: {
            "@type": "Offer",
            availability: "https://schema.org/InStock",
          },
        }),
      ),
    ]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("Found brand, category, and availability");
  });

  it("detects a Product in a top-level `[{...}]` array (Shopify-style)", () => {
    const ctx = mockCheckContext([
      productPage(
        ld([
          {
            "@context": "https://schema.org",
            "@type": "Product",
            name: "Widget",
            brand: { "@type": "Brand", name: "Acme" },
            category: "Electronics",
            offers: {
              "@type": "Offer",
              availability: "https://schema.org/InStock",
            },
          },
        ]),
      ),
    ]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("warns when some details are missing (only brand present)", () => {
    const ctx = mockCheckContext([
      productPage(
        ld({
          "@context": "https://schema.org",
          "@type": "Product",
          name: "Widget",
          brand: { "@type": "Brand", name: "Acme" },
        }),
      ),
    ]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("category, availability");
  });

  it("fails when brand, category, and availability are all missing", () => {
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
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("Missing critical product details");
  });

  it("detects a Product with array @type (Array.isArray branch in matchesAnyType)", () => {
    const ctx = mockCheckContext([
      productPage(
        ld({
          "@context": "https://schema.org",
          "@type": ["Product", "IndividualProduct"],
          name: "Widget",
          brand: { "@type": "Brand", name: "Acme" },
          category: "Electronics",
          availability: "https://schema.org/InStock",
        }),
      ),
    ]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("handles a typeless schema alongside a Product (return false branch)", () => {
    // A schema without @type forces matchesAnyType to reach `return false`.
    // The valid Product schema still drives the result.
    const ctx = mockCheckContext([
      productPage(
        ld([
          { name: "Untyped metadata" },
          {
            "@context": "https://schema.org",
            "@type": "Product",
            name: "Widget",
            brand: { "@type": "Brand", name: "Acme" },
            category: "Tools",
            availability: "https://schema.org/InStock",
          },
        ]),
      ),
    ]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
  });

  // Ported from 3.8 (service-product-schema) in the 2026-08-22 split: the
  // Product-shape half of that audit checked `name`, which Google's
  // merchant-listing table lists as *required* (unlike brand/category, which
  // are only recommended). A nameless Product is not eligible at all, so it
  // fails regardless of how complete the recommended properties are.
  describe("ported Product-shape checks (from 3.8)", () => {
    it("fails a Product with no name even when brand, category and availability are all present", () => {
      const ctx = mockCheckContext([
        productPage(
          ld({
            "@context": "https://schema.org",
            "@type": "Product",
            brand: { "@type": "Brand", name: "Acme" },
            category: "Electronics",
            offers: {
              "@type": "Offer",
              availability: "https://schema.org/InStock",
            },
          }),
        ),
      ]);
      const result = audit.audit(ctx);
      expect(result.status).toBe(CheckStatus.Fail);
      expect(result.message).toContain("name");
    });

    it("names `name` alongside the recommended properties it is missing", () => {
      const ctx = mockCheckContext([
        productPage(
          ld({
            "@context": "https://schema.org",
            "@type": "Product",
            brand: { "@type": "Brand", name: "Acme" },
          }),
        ),
      ]);
      const result = audit.audit(ctx);
      expect(result.status).toBe(CheckStatus.Fail);
      expect(result.message).toContain("name");
      expect(result.found).toContain("name");
    });

    it("keeps `name` a requirement for the wider ported type list (ProductModel)", () => {
      const ctx = mockCheckContext([
        productPage(
          ld({
            "@context": "https://schema.org",
            "@type": "ProductModel",
            brand: { "@type": "Brand", name: "Acme" },
            category: "Electronics",
            offers: {
              "@type": "Offer",
              availability: "https://schema.org/InStock",
            },
          }),
        ),
      ]);
      expect(audit.audit(ctx).status).toBe(CheckStatus.Fail);
    });

    // 3.8 required `description` too. Its own review recorded that as an
    // invented requirement (schema.org does not require it, and Google's
    // Product guidance does not either), so it is deliberately NOT ported.
    it("does not port 3.8’s invented `description` requirement", () => {
      const ctx = mockCheckContext([
        productPage(
          ld({
            "@context": "https://schema.org",
            "@type": "Product",
            name: "Widget",
            brand: { "@type": "Brand", name: "Acme" },
            category: "Electronics",
            offers: {
              "@type": "Offer",
              availability: "https://schema.org/InStock",
            },
          }),
        ),
      ]);
      const result = audit.audit(ctx);
      expect(result.status).toBe(CheckStatus.Pass);
      expect(result.message).not.toContain("description");
    });

    // 3.8 accepted `provider` or `offers` in place of a brand. Not ported:
    // brand is the property Google's table names, and an Offer is not a brand.
    it("does not accept `offers` as a substitute for brand", () => {
      const ctx = mockCheckContext([
        productPage(
          ld({
            "@context": "https://schema.org",
            "@type": "Product",
            name: "Widget",
            category: "Electronics",
            offers: {
              "@type": "Offer",
              availability: "https://schema.org/InStock",
            },
          }),
        ),
      ]);
      const result = audit.audit(ctx);
      expect(result.status).toBe(CheckStatus.Warn);
      expect(result.message).toContain("brand");
    });
  });

  it("detects availability from an array of offers (Array.isArray offers branch)", () => {
    // `offers` as an array triggers Array.isArray(first['offers']) true branch
    const ctx = mockCheckContext([
      productPage(
        ld({
          "@context": "https://schema.org",
          "@type": "Product",
          name: "Widget",
          brand: { "@type": "Brand", name: "Acme" },
          category: "Electronics",
          offers: [
            { "@type": "Offer", availability: "https://schema.org/InStock" },
            { "@type": "Offer", availability: "https://schema.org/PreOrder" },
          ],
        }),
      ),
    ]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("finds brand and category declared once on the ProductGroup", () => {
    const result = audit.audit(
      mockCheckContext([productPage(ld(productGroup()))]),
    );
    expect(result.status).toBe(CheckStatus.Pass);
  });
});
