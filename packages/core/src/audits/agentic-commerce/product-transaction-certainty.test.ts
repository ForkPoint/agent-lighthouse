import { describe, it, expect } from "vitest";
import { ProductTransactionCertaintyAudit } from "./product-transaction-certainty";
import { mockPageContext, mockCheckContext } from "#core/__tests__/test-utils";
import { CheckStatus } from "#core/types";
import { expectNotApplicableOnEmpty } from "#core/tests/na-contract";

const ld = (obj: unknown) =>
  `<script type="application/ld+json">${JSON.stringify(obj)}</script>`;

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

describe("ProductTransactionCertaintyAudit", () => {
  const audit = new ProductTransactionCertaintyAudit();

  it("is not applicable when no Product schema exists", () => {
    const html = `<html><head>${ld({
      "@context": "https://schema.org",
      "@type": "Organization",
      name: "Acme",
    })}</head><body></body></html>`;
    const ctx = mockCheckContext([
      mockPageContext("https://example.com/", html, 0),
    ]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.NotApplicable);
  });

  it("fails when Product relies on name and price alone", () => {
    const html = `<html><head>${ld({
      "@context": "https://schema.org",
      "@type": "Product",
      name: "Shoe",
      offers: {
        "@type": "Offer",
        price: "49.99",
        priceCurrency: "USD",
      },
    })}</head><body></body></html>`;
    const ctx = mockCheckContext([
      mockPageContext("https://example.com/products/shoe", html, 1),
    ]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.found).toContain("1/4");
    expect(result.message).toContain("offers.availability");
  });

  it("is not applicable when Product has no Offer block", () => {
    const html = `<html><head>${ld({
      "@context": "https://schema.org",
      "@type": "Product",
      name: "Shoe",
    })}</head><body></body></html>`;
    const ctx = mockCheckContext([
      mockPageContext("https://example.com/products/shoe", html, 1),
    ]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.message).toContain("no Offer block");
  });

  it("warns when 2-3 certainty signals are present", () => {
    const html = `<html><head>${ld({
      "@context": "https://schema.org",
      "@type": "Product",
      name: "Shoe",
      offers: {
        "@type": "Offer",
        price: "49.99",
        priceCurrency: "USD",
        availability: "https://schema.org/InStock",
      },
    })}</head><body></body></html>`;
    const ctx = mockCheckContext([
      mockPageContext("https://example.com/products/shoe", html, 1),
    ]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.found).toContain("2/4");
    expect(result.found).toContain("priceValidUntil");
  });

  it("passes when all 4 signals are present on the Offer", () => {
    const html = `<html><head>${ld({
      "@context": "https://schema.org",
      "@type": "Product",
      name: "Shoe",
      offers: {
        "@type": "Offer",
        price: "49.99",
        priceCurrency: "USD",
        availability: "https://schema.org/InStock",
        priceValidUntil: "2026-12-31",
        hasMerchantReturnPolicy: {
          "@type": "MerchantReturnPolicy",
          applicableCountry: "US",
          merchantReturnDays: 30,
        },
      },
    })}</head><body></body></html>`;
    const ctx = mockCheckContext([
      mockPageContext("https://example.com/products/shoe", html, 1),
    ]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toContain("4/4");
  });

  it("passes when hasMerchantReturnPolicy lives on the Product, and finds Product inside @graph", () => {
    const html = `<html><head>${ld({
      "@context": "https://schema.org",
      "@graph": [
        {
          "@type": "Product",
          name: "Shoe",
          hasMerchantReturnPolicy: {
            "@type": "MerchantReturnPolicy",
            applicableCountry: "US",
          },
          offers: {
            "@type": "Offer",
            price: "49.99",
            priceCurrency: "USD",
            availability: "https://schema.org/InStock",
            priceValidUntil: "2026-12-31",
          },
        },
      ],
    })}</head><body></body></html>`;
    const ctx = mockCheckContext([
      mockPageContext("https://example.com/products/shoe", html, 1),
    ]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("reads the offers of a ProductGroup's variants", () => {
    const ctx = mockCheckContext([
      mockPageContext(
        "https://example.com/products/shirt",
        `<html><head>${ld(productGroup())}</head><body></body></html>`,
        1,
      ),
    ]);
    const result = audit.audit(ctx);
    // availability and price + currency; no priceValidUntil, no return policy.
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.found).toContain("2/4");
  });
  // Branch coverage added by the evidence and test pass.
  describe("verdict branches", () => {
    const POLICY = {
      "@type": "MerchantReturnPolicy",
      applicableCountry: "US",
      returnPolicyCategory: "https://schema.org/MerchantReturnNotPermitted",
    };
    const judge = (...products: Record<string, unknown>[]) =>
      new ProductTransactionCertaintyAudit().audit(
        mockCheckContext([
          mockPageContext(
            "https://example.com/products/widget",
            `<html><head>${products
              .map((product) =>
                ld({
                  "@context": "https://schema.org",
                  "@type": "Product",
                  name: "Widget",
                  ...product,
                }),
              )
              .join("")}</head><body></body></html>`,
            1,
          ),
        ]),
      );
    const offer = (fields: Record<string, unknown>) => ({
      offers: { "@type": "Offer", ...fields },
    });

    it("is notApplicable on an empty site", async () => {
      await expectNotApplicableOnEmpty(new ProductTransactionCertaintyAudit());
    });

    it("warns at three of four signals", () => {
      const result = judge(
        offer({
          price: "9.00",
          priceCurrency: "USD",
          availability: "https://schema.org/InStock",
          priceValidUntil: "2999-01-01",
        }),
      );
      expect(result.status).toBe(CheckStatus.Warn);
      expect(result.found).toBe(
        "3/4 certainty signals (missing: hasMerchantReturnPolicy)",
      );
    });

    it("warns at exactly two signals", () => {
      const result = judge(
        offer({
          price: "9.00",
          priceCurrency: "USD",
          availability: "https://schema.org/InStock",
        }),
      );
      expect(result.status).toBe(CheckStatus.Warn);
      expect(result.found).toContain("2/4");
    });

    it("fails at one signal", () => {
      const result = judge(offer({ price: "9.00", priceCurrency: "USD" }));
      expect(result.status).toBe(CheckStatus.Fail);
      expect(result.found).toContain("1/4");
    });

    it("fails at zero signals on an Offer with no usable fields", () => {
      const result = judge(offer({ price: "", priceCurrency: "USD" }));
      expect(result.status).toBe(CheckStatus.Fail);
      expect(result.found).toContain("0/4");
    });

    it("does not count a null price as a price pair", () => {
      const result = judge(offer({ price: null, priceCurrency: "USD" }));
      expect(result.found).toContain("0/4");
    });

    it("counts a price of zero with a currency", () => {
      const result = judge(offer({ price: 0, priceCurrency: "USD" }));
      expect(result.found).toContain("1/4");
    });

    it("counts a return policy on the Offer", () => {
      const result = judge(
        offer({
          price: "9.00",
          priceCurrency: "USD",
          availability: "https://schema.org/InStock",
          priceValidUntil: "2999-01-01",
          hasMerchantReturnPolicy: POLICY,
        }),
      );
      expect(result.status).toBe(CheckStatus.Pass);
    });

    it("judges the product with the most signals", () => {
      const result = judge(offer({ price: "9.00", priceCurrency: "USD" }), {
        ...offer({
          price: "9.00",
          priceCurrency: "USD",
          availability: "https://schema.org/InStock",
          priceValidUntil: "2999-01-01",
        }),
        hasMerchantReturnPolicy: POLICY,
      });
      expect(result.status).toBe(CheckStatus.Pass);
    });

    it("is notApplicable for a Product that uses the singular offer key", () => {
      const result = judge({
        offer: { "@type": "Offer", price: "9.00", priceCurrency: "USD" },
      });
      expect(result.status).toBe(CheckStatus.NotApplicable);
    });

    it("ignores non-object entries in an offers array", () => {
      const result = judge({
        offers: [
          "9.00",
          null,
          { "@type": "Offer", price: 9, priceCurrency: "USD" },
        ],
      });
      expect(result.status).toBe(CheckStatus.Fail);
      expect(result.found).toContain("1/4");
    });
  });
});
