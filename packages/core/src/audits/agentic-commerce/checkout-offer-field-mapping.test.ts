import { describe, it, expect } from "vitest";
import { CheckoutOfferFieldMappingAudit } from "./checkout-offer-field-mapping";
import { mockPageContext, mockCheckContext } from "#core/__tests__/test-utils";
import { expectNotApplicableOnEmpty } from "#core/tests/na-contract";
import { CheckStatus } from "#core/types";

const ld = (obj: unknown) =>
  `<script type="application/ld+json">${JSON.stringify(obj)}</script>`;
const PRODUCT_URL = "https://example.com/products/widget";

const FULL = {
  "@context": "https://schema.org",
  "@type": "Product",
  name: "Alpine Resole Kit",
  description:
    "A complete resoling kit for welted boots, with outsole, midsole and adhesive.",
  sku: "ARK-001",
  gtin13: "1234567890128",
  brand: { "@type": "Brand", name: "Alpine" },
  image: "https://example.com/img/ark-001.jpg",
  url: PRODUCT_URL,
  offers: {
    "@type": "Offer",
    price: 29.99,
    priceCurrency: "USD",
    availability: "https://schema.org/InStock",
  },
};

function run(
  overrides: Record<string, unknown> = {},
  offerOverrides: Record<string, unknown> = {},
) {
  const audit = new CheckoutOfferFieldMappingAudit();
  const product = {
    ...FULL,
    ...overrides,
    offers: { ...FULL.offers, ...offerOverrides },
  };
  if (overrides["offers"])
    product.offers = overrides["offers"] as typeof FULL.offers;
  const page = mockPageContext(
    PRODUCT_URL,
    `<html><head>${ld(product)}</head><body><main><p>Widget</p></main></body></html>`,
    1,
  );
  return audit.audit(mockCheckContext([page]));
}

describe("CheckoutOfferFieldMappingAudit", () => {
  const audit = new CheckoutOfferFieldMappingAudit();

  it("is notApplicable on an empty site", async () => {
    await expectNotApplicableOnEmpty(audit);
  });

  it("is notApplicable when no product page was scanned", () => {
    const home = mockPageContext(
      "https://example.com/",
      "<html><head></head><body><p>Home</p></body></html>",
      0,
    );
    expect(audit.audit(mockCheckContext([home])).status).toBe(
      CheckStatus.NotApplicable,
    );
  });

  it("reports mapped page fields and unverified feed inputs", () => {
    const result = run();
    expect(result.status).toBe(CheckStatus.Pass);
    expect(audit.toCheckResult(result).weight).toBe(0);
    expect(result.message).toContain(
      "Submitted feed rows, targeting and eligibility were not checked",
    );
    expect(result.found).toContain("item_id=ARK-001");
    expect(result.found).toContain("availability=in_stock");
    expect(result.found).toContain(
      "Seller name and market configuration are unknown",
    );
  });

  it("fails when no sku, mpn or productID supplies an item_id", () => {
    const { sku: _sku, ...noId } = FULL;
    const audit = new CheckoutOfferFieldMappingAudit();
    const page = mockPageContext(
      PRODUCT_URL,
      `<html><head>${ld(noId)}</head><body><main><p>Widget</p></main></body></html>`,
      1,
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("item_id");
  });

  // The current spec sets no item_id or brand length limit.
  it("passes an item_id over 100 characters", () => {
    expect(run({ sku: "A".repeat(101) }).status).toBe(CheckStatus.Pass);
  });

  it("advises on a name over 150 characters", () => {
    const result = run({ name: "N".repeat(151) });
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("150");
  });

  it("passes a brand name over 70 characters", () => {
    const result = run({ brand: { "@type": "Brand", name: "B".repeat(71) } });
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("advises on a description over 5,000 characters", () => {
    const result = run({ description: "D".repeat(5_001) });
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("5000");
  });

  // gtin and mpn are optional in the OpenAI format.
  it("passes a product with neither gtin nor mpn", () => {
    const { gtin13: _gtin, ...noIdentifiers } = FULL;
    const page = mockPageContext(
      PRODUCT_URL,
      `<html><head>${ld(noIdentifiers)}</head><body><main><p>Widget</p></main></body></html>`,
      1,
    );
    const result = new CheckoutOfferFieldMappingAudit().audit(
      mockCheckContext([page]),
    );
    expect(result.status).toBe(CheckStatus.Pass);
  });

  // The spec accepts absolute HTTP or HTTPS URLs and only prefers HTTPS.
  it("maps an image URL without inferring file type from its extension", () => {
    const result = run({ image: "https://example.com/images/widget" });
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toContain(
      "image_url=https://example.com/images/widget",
    );
  });

  it("passes an absolute HTTP image URL", () => {
    expect(run({ image: "http://example.com/img/ark-001.jpg" }).status).toBe(
      CheckStatus.Pass,
    );
  });

  // The spec asks for the product page "with the variant selected when
  // possible" and states no canonical rule.
  it("passes a variant URL whose canonical names the parent product", () => {
    const variantUrl = `${PRODUCT_URL}?variant=123`;
    const page = mockPageContext(
      variantUrl,
      `<html><head><link rel="canonical" href="${PRODUCT_URL}">${ld({ ...FULL, url: variantUrl })}</head><body><main><p>Widget</p></main></body></html>`,
      1,
    );
    const result = new CheckoutOfferFieldMappingAudit().audit(
      mockCheckContext([page]),
    );
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toContain(`url=${variantUrl}`);
  });

  it("fails a relative Product url", () => {
    const result = run({ url: "/products/widget?variant=123" });
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain(
      "url is not an absolute HTTP or HTTPS URL",
    );
  });

  it("falls back to the page address when the Product carries no url", () => {
    const { url: _url, ...product } = FULL;
    const page = mockPageContext(
      PRODUCT_URL,
      `<html><head>${ld(product)}</head><body><main><p>Widget</p></main></body></html>`,
      1,
    );
    const bare = new CheckoutOfferFieldMappingAudit().audit(
      mockCheckContext([page]),
    );
    expect(bare.status).toBe(CheckStatus.Pass);
    expect(bare.found).toContain(`url=${PRODUCT_URL}`);
  });

  it("fails a relative image URL", () => {
    const result = run({ image: "/img/ark-001.jpg" });
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("image_url");
  });

  it("fails an Offer with no availability", () => {
    const { availability: _availability, ...offer } = FULL.offers;
    const result = run({ offers: offer });
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("availability");
  });

  it("fails an AggregateOffer, which carries no single resolvable price", () => {
    const result = run({
      offers: {
        "@type": "AggregateOffer",
        lowPrice: 19.99,
        highPrice: 39.99,
        priceCurrency: "USD",
      },
    });
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("single resolvable number");
  });

  it("fails a price written as a string with a currency symbol", () => {
    const result = run({}, { price: "$29.99" });
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("79.99 USD");
  });

  it("fails a priceCurrency that is not an ISO 4217 code", () => {
    const result = run({}, { priceCurrency: "US" });
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("4217");
  });

  it("warns on an availability value that maps to no feed enum", () => {
    const result = run(
      {},
      { availability: "https://schema.org/LimitedAvailability" },
    );
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("LimitedAvailability");
  });

  it("accepts a GTIN-13 whose check digit is correct", () => {
    expect(run({ gtin13: "1234567890128" }).status).toBe(CheckStatus.Pass);
  });

  it("fails a GTIN-13 whose check digit is wrong and names the digit", () => {
    const result = run({ gtin13: "1234567890123" });
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("check digit");
  });

  // availability_date is required only by the Google-compatible profile.
  it("passes a pre-order offer with no availabilityStarts date", () => {
    const result = run({}, { availability: "https://schema.org/PreOrder" });
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toContain("availability=pre_order");
  });

  it("passes a pre-order offer that carries availabilityStarts", () => {
    const result = run(
      {},
      {
        availability: "https://schema.org/PreOrder",
        availabilityStarts: "2026-11-01",
      },
    );
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("fails when the sale price is higher than the list price", () => {
    const result = run(
      {},
      {
        price: 49.99,
        priceSpecification: {
          "@type": "UnitPriceSpecification",
          priceType: "https://schema.org/ListPrice",
          price: 29.99,
          priceCurrency: "USD",
        },
      },
    );
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("list price");
  });

  it("reports the product page the offer is on", () => {
    expect(run().pageUrl).toBe(PRODUCT_URL);
  });

  it("reads the first entry of an image list", () => {
    const result = run({
      image: [
        "https://example.com/img/ark-001.jpg",
        "https://example.com/img/ark-002.jpg",
      ],
    });
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("reads a ProductGroup variant with the group's brand", () => {
    const { brand, ...variant } = FULL;
    const group = {
      "@context": "https://schema.org",
      "@type": "ProductGroup",
      productGroupID: "ARK",
      brand,
      hasVariant: [variant],
    };
    const page = mockPageContext(
      PRODUCT_URL,
      `<html><head>${ld(group)}</head><body><main><p>Widget</p></main></body></html>`,
      1,
    );
    const result = new CheckoutOfferFieldMappingAudit().audit(
      mockCheckContext([page]),
    );
    expect(result.status).toBe(CheckStatus.Pass);
  });
});
