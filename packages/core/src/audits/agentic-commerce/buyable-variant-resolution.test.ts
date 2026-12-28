import { describe, it, expect } from "vitest";
import {
  BuyableVariantResolutionAudit,
  detectVariants,
} from "./buyable-variant-resolution";
import { mockCheckContext, mockPageContext } from "#core/__tests__/test-utils";
import { expectNotApplicableOnEmpty } from "#core/tests/na-contract";
import type { AuditResult } from "#core/types";
import type { PageContext } from "#core/check-context";
import { CheckStatus } from "#core/types";
import { AuditResultSchema } from "#core/schemas";

const strings = (result: AuditResult, key: string): string[] =>
  (result.details?.[key] ?? []) as string[];

/** A size selector a shopper can see, with two real options. */
const SIZE_SELECT = `
  <select name="size">
    <option value="">Choose a size</option>
    <option value="m">M</option>
    <option value="l">L</option>
  </select>`;

/** JSON-LD block, wrapped the way a page carries it. */
const ld = (data: unknown) =>
  `<script type="application/ld+json">${JSON.stringify(data)}</script>`;

/** A product page at a /product/ URL, so detectPageType calls it one. */
function product(body: string): PageContext {
  return mockPageContext(
    "https://example.com/products/merino-crew",
    `<html><head><title>Merino Crew</title></head><body>${body}</body></html>`,
    1,
  );
}

function run(body: string) {
  return new BuyableVariantResolutionAudit().audit(
    mockCheckContext([product(body)]),
  );
}

const variant = (sku: string, price: string) => ({
  "@type": "Product",
  sku,
  offers: {
    "@type": "Offer",
    price,
    priceCurrency: "GBP",
    availability: "https://schema.org/InStock",
  },
});

const GROUP = (variants: unknown[]) => ({
  "@context": "https://schema.org",
  "@type": "ProductGroup",
  name: "Merino Crew",
  productGroupID: "MC-100",
  variesBy: ["https://schema.org/size"],
  hasVariant: variants,
});

describe("BuyableVariantResolutionAudit", () => {
  it("is notApplicable on an empty site", async () => {
    await expectNotApplicableOnEmpty(new BuyableVariantResolutionAudit());
  });

  it("is notApplicable when no scanned page is a product page", () => {
    const ctx = mockCheckContext([
      mockPageContext("https://example.com/", "<html></html>"),
    ]);
    expect(new BuyableVariantResolutionAudit().audit(ctx).status).toBe(
      CheckStatus.NotApplicable,
    );
  });

  it("is notApplicable when the product page offers no variant choice", () => {
    const r = run(
      ld({
        "@type": "Product",
        sku: "MC-100",
        offers: { "@type": "Offer", price: "79" },
      }),
    );
    expect(r.status).toBe(CheckStatus.NotApplicable);
  });

  it("counts the variants of a Shopify theme that kept an old Demandware asset URL", () => {
    const page = product(
      '<script>Shopify.theme = {}; var p = {"variants":[{"id":1},{"id":2},{"id":3}]}</script><img src="/on/demandware.static/-/Sites/a.jpg">',
    );
    expect(detectVariants(page)?.count).toBe(3);
  });

  const select = (attributes: string, options = ["A", "B", "C"]) =>
    `<select ${attributes}>${options.map((o) => `<option value="${o}">${o}</option>`).join("")}</select>`;

  it.each([
    ["a country picker", 'id="country" class="form-control selectOption"'],
    ["a country option", 'name="preHome_countryOption" id="countryOption"'],
    ["a delivery area", 'id="commune" class="custom-select font-size-14"'],
    ["a full-width zone picker", 'name="zone" class="required full-width"'],
    ["a page menu", 'class="anchor-select show-mobile fullwidth"'],
    ["a quantity", 'id="quantitySelector" class="formDefaultStyles"'],
    ["a size chart unit", 'name="size-chart__select"'],
    ["a paid extra", 'id="membershipPlans" class="options-select"'],
    ["a delivery option", 'name="delivery_option"'],
    ["a results per page picker", 'id="pageSize"'],
    ["a styled control", 'class="color-secondary select--size-md resize-none"'],
    ["a gift hint", 'name="dwfrm_hint_ringSize" id="ringSize"'],
    ["a ring sizer address", 'name="ringSizer_states" id="state"'],
  ])("does not take %s for a variant choice", (_name, attributes) => {
    expect(detectVariants(product(select(attributes)))).toBeUndefined();
  });

  it.each([
    'id="size-1" class="custom-select select-size"',
    'name="sticky-option1" class="visually-hidden"',
    'id="ringSize"',
    'id="throwingHand-1" class="individual-option-select"',
    'name="dwvar_1_color" class="variation-select"',
    'class="native-size-select"',
    'name="variante"',
    'id="varianten"',
    'name="attribute_pa_colorway"',
    'id="sizeselect"',
    'id="size-1" class="select-size js-size-chart"',
    'name="options[Pack Quantity]"',
  ])("takes <select %s> for a variant choice", (attributes) => {
    expect(detectVariants(product(select(attributes)))?.count).toBe(3);
  });

  it("does not count a translated prompt or a lone default as a variant", () => {
    const options = ["Seleziona taglia", "40", "42"];
    expect(detectVariants(product(select('id="size"', options)))?.count).toBe(
      2,
    );
    expect(
      detectVariants(
        product(select('id="option-1"', ["Available", "Default Title"])),
      ),
    ).toBeUndefined();
  });

  it("ignores the options of other products and of the cart", () => {
    let post = 0;
    const card = () =>
      `<div class="product-card post-${++post}">${select('id="size-9"')}<i data-variant-id="${post}"></i></div>`;
    for (const block of [
      card() + card(),
      `<div class="recommendations">${select('id="size-9"')}</div>`,
      '<div class="cart-drawer"><i data-variant-id="1"></i><i data-variant-id="2"></i></div>',
    ])
      expect(detectVariants(product(block))).toBeUndefined();
  });

  it("reads the sizes of this product shown in the card of a dialog", () => {
    expect(
      detectVariants(
        product(`<div class="fis-product-card">${select('id="size"')}</div>`),
      )?.count,
    ).toBe(3);
  });

  it("reads option rows and size advice inside the main product", () => {
    const row = `<div class="product-item__option">${select('id="size"')}</div>`;
    const swatch = (id: number) =>
      `<button class="product-item__swatch" data-variant-id="${id}"></button>`;
    expect(detectVariants(product(row + row))?.count).toBe(3);
    expect(detectVariants(product(swatch(1) + swatch(2)))?.count).toBe(2);
    expect(
      detectVariants(
        product(
          `<div class="has-size-recommendation">${select('id="size"')}</div>`,
        ),
      )?.count,
    ).toBe(3);
  });

  it.each(["data-product-variant", 'data-product-variant="true"'])(
    "counts each element marked with %s",
    (mark) => {
      const button = `<button ${mark}></button>`;
      expect(detectVariants(product(button + button))?.count).toBe(2);
    },
  );

  it("does not take a colour that starts like a prompt for one", () => {
    const options = ["Kieselgrau", "Bittersweet"];
    expect(detectVariants(product(select('id="color"', options)))?.count).toBe(
      2,
    );
  });

  it("counts a data attribute value once when a label and its input share it", () => {
    const option = (id: number) =>
      `<label data-variant-id="${id}"><input data-variant-id="${id}"></label>`;
    expect(detectVariants(product(option(1) + option(2)))?.count).toBe(2);
    expect(detectVariants(product(option(1)))).toBeUndefined();
  });

  it("passes a ProductGroup that resolves every variant it shows", () => {
    const r = run(
      SIZE_SELECT +
        ld(GROUP([variant("MC-100-M", "79.00"), variant("MC-100-L", "79.00")])),
    );
    expect(r.status).toBe(CheckStatus.Pass);
    expect(strings(r, "resolved")[0]).toContain("2 variant(s) resolved");
  });

  it("passes two Product nodes each carrying a unique identifier and a complete Offer", () => {
    const r = run(
      SIZE_SELECT +
        ld([variant("MC-100-M", "79.00"), variant("MC-100-L", "89.00")]),
    );
    expect(r.status).toBe(CheckStatus.Pass);
    expect(strings(r, "resolved")[0]).toContain("per-variant Product nodes");
  });

  it("fails a variant page whose only Offer is an AggregateOffer range", () => {
    const r = run(
      SIZE_SELECT +
        ld({
          "@type": "Product",
          name: "Merino Crew",
          offers: {
            "@type": "AggregateOffer",
            lowPrice: "49",
            highPrice: "79",
            priceCurrency: "GBP",
          },
        }),
    );
    expect(r.status).toBe(CheckStatus.Fail);
    expect(strings(r, "failures")[0]).toContain("AggregateOffer");
    expect(strings(r, "failures")[0]).toContain("49–79");
  });

  it("fails a variant page that publishes exactly one Offer", () => {
    const r = run(SIZE_SELECT + ld(variant("MC-100", "79.00")));
    expect(r.status).toBe(CheckStatus.Fail);
    expect(strings(r, "failures")[0]).toContain("exactly one Offer");
  });

  it("names the exact missing per-variant field", () => {
    const incomplete = {
      "@type": "Product",
      sku: "MC-100-M",
      offers: { "@type": "Offer", price: "79.00" },
    };
    const r = run(
      SIZE_SELECT +
        ld(GROUP([incomplete, { "@type": "Product", color: "Blue" }])),
    );
    expect(r.status).toBe(CheckStatus.Fail);
    const message = strings(r, "failures")[0] ?? "";
    expect(message).toContain("offers.priceCurrency");
    expect(message).toContain("sku or gtin");
  });

  it("warns when the markup resolves fewer variants than the page shows", () => {
    const three = `
      <select name="size">
        <option value="s">S</option>
        <option value="m">M</option>
        <option value="l">L</option>
      </select>`;
    const r = run(
      three +
        ld(GROUP([variant("MC-100-M", "79.00"), variant("MC-100-L", "79.00")])),
    );
    expect(r.status).toBe(CheckStatus.Warn);
    expect(strings(r, "warnings")[0]).toContain("partially generated");
  });

  it("names the group-level fields a ProductGroup is missing", () => {
    const r = run(
      SIZE_SELECT +
        ld({ "@type": "ProductGroup", name: "Merino Crew", hasVariant: "M" }),
    );
    expect(r.status).toBe(CheckStatus.Fail);
    const message = strings(r, "failures")[0] ?? "";
    expect(message).toContain("productGroupID");
    expect(message).toContain("variesBy");
    expect(message).toContain("hasVariant");
  });

  it("caps the named missing fields and counts the rest", () => {
    const bare = (n: number) =>
      Array.from({ length: n }, () => ({
        "@type": "Product",
        offers: { "@type": "Offer" },
      }));
    const r = run(SIZE_SELECT + ld(GROUP(bare(2))));
    expect(r.status).toBe(CheckStatus.Fail);
    // Two variants, each missing an identifier and three offer fields.
    expect(strings(r, "failures")[0]).toContain("(3 more)");
  });

  it("names a missing per-variant price, reading the plain Offer beside an aggregate", () => {
    const priceless = {
      "@type": "Product",
      sku: "MC-100-M",
      offers: [
        { "@type": "AggregateOffer", lowPrice: "70", highPrice: "80" },
        {
          "@type": "Offer",
          priceCurrency: "GBP",
          availability: "https://schema.org/InStock",
        },
      ],
    };
    const r = run(
      SIZE_SELECT + ld(GROUP([priceless, variant("MC-100-L", "79.00")])),
    );
    expect(r.status).toBe(CheckStatus.Fail);
    const message = strings(r, "failures")[0] ?? "";
    expect(message).toContain("MC-100-M: offers.price");
    expect(message).not.toContain("offers.priceCurrency");
  });

  it("fails a variant page that publishes no Offer at all", () => {
    const r = run(
      SIZE_SELECT + ld({ "@type": "Product", name: "Merino Crew", sku: "MC" }),
    );
    expect(r.status).toBe(CheckStatus.Fail);
    expect(strings(r, "failures")[0]).toContain("publishes no Offer at all");
  });

  it("fails several Offers that no node ties to a unique identifier", () => {
    const offer = (price: string) => ({
      "@type": "Offer",
      price,
      priceCurrency: "GBP",
      availability: "https://schema.org/InStock",
    });
    const r = run(
      SIZE_SELECT +
        ld({
          "@type": "Product",
          name: "Merino Crew",
          offers: [offer("79.00"), offer("89.00")],
        }),
    );
    expect(r.status).toBe(CheckStatus.Fail);
    expect(strings(r, "failures")[0]).toContain(
      "publishes 2 Offer(s), but only 0 node(s)",
    );
  });

  it("accepts a numeric gtin as a per-variant identifier", () => {
    const numeric = (gtin13: number, price: string) => ({
      "@type": "Product",
      gtin13,
      offers: {
        "@type": "Offer",
        price,
        priceCurrency: "GBP",
        availability: "https://schema.org/InStock",
      },
    });
    const r = run(
      SIZE_SELECT +
        ld([numeric(4006381333931, "79.00"), numeric(4006381333948, "89.00")]),
    );
    expect(r.status).toBe(CheckStatus.Pass);
  });

  it("takes the strongest variant count across sources", () => {
    const swatches = `<div data-option-value="s">S</div><div data-option-value="m">M</div><div data-option-value="l">L</div>`;
    const evidence = detectVariants(product(SIZE_SELECT + swatches));
    expect(evidence?.count).toBe(3);
    expect(evidence?.source).toBe("data-attribute");
  });

  it("finds no variants on a storefront page whose platform JSON lists none", () => {
    const shopify = `<script src="https://cdn.shopify.com/x.js"></script><script>var meta = {"product":{"id":1}};</script>`;
    expect(detectVariants(product(shopify))).toBeUndefined();
    const woo = `<link href="/wp-content/plugins/woocommerce/x.css"><form class="cart"></form>`;
    expect(detectVariants(product(woo))).toBeUndefined();
  });

  it("reads variants off a select, ignoring the placeholder option", () => {
    const evidence = detectVariants(product(SIZE_SELECT));
    expect(evidence?.count).toBe(2);
    expect(evidence?.source).toBe("select");
  });

  it("ignores a select whose name has nothing to do with variants", () => {
    const quantity = `<select name="quantity"><option value="1">1</option><option value="2">2</option></select>`;
    expect(detectVariants(product(quantity))).toBeUndefined();
  });

  it("reads variants off repeated data attributes", () => {
    const swatches = `<div data-variant-id="1">Blue</div><div data-variant-id="2">Red</div>`;
    const evidence = detectVariants(product(swatches));
    expect(evidence?.count).toBe(2);
    expect(evidence?.source).toBe("data-attribute");
  });

  it("reads variants off the Shopify variant JSON", () => {
    const shopify = `<script src="https://cdn.shopify.com/x.js"></script>
      <script>window.ShopifyAnalytics.meta.product = {"variants":[{"id":1,"title":"M"},{"id":2,"title":"L"}]};</script>`;
    const evidence = detectVariants(product(shopify));
    expect(evidence?.count).toBe(2);
    expect(evidence?.source).toBe("platform-json");
  });

  it("reads variants off the WooCommerce variations form", () => {
    const woo = `<link href="/wp-content/plugins/woocommerce/x.css">
      <form class="variations_form" data-product_variations='[{"variation_id":11},{"variation_id":12}]'></form>`;
    const evidence = detectVariants(product(woo));
    expect(evidence?.count).toBe(2);
  });
  // Branch coverage added by the evidence and test pass.
  describe("verdict branches", () => {
    it("parses through AuditResultSchema when details are present", () => {
      const result = run(
        `${SIZE_SELECT}${ld(GROUP([variant("MC-M", "79.00"), variant("MC-L", "79.00")]))}`,
      );
      expect(result.status).toBe(CheckStatus.Pass);
      expect(AuditResultSchema.safeParse(result).success).toBe(true);
      expect(result.displayValue).toBe("1/1 variant surfaces resolved");
    });

    it("parses a fail result through AuditResultSchema", () => {
      const result = run(
        `${SIZE_SELECT}${ld({ "@context": "https://schema.org", "@type": "Product", name: "Merino Crew" })}`,
      );
      expect(result.status).toBe(CheckStatus.Fail);
      expect(AuditResultSchema.safeParse(result).success).toBe(true);
    });

    it("needs two real options before a select counts as a variant choice", () => {
      const one = `<select name="size"><option value="">Choose</option><option value="m">M</option></select>`;
      expect(detectVariants(product(one))).toBeUndefined();
      expect(run(one).status).toBe(CheckStatus.NotApplicable);
    });

    it("needs two data attributes before they count as variants", () => {
      expect(
        detectVariants(product(`<button data-variant-id="1">M</button>`)),
      ).toBeUndefined();
      expect(
        detectVariants(
          product(
            `<button data-variant-id="1">M</button><button data-variant-id="2">L</button>`,
          ),
        )?.count,
      ).toBe(2);
    });

    it("does not resolve variants from a single identified Product node", () => {
      const result = run(`${SIZE_SELECT}${ld(variant("MC-M", "79.00"))}`);
      expect(result.status).toBe(CheckStatus.Fail);
      expect(result.message).toContain("exactly one Offer");
    });

    it("examines at most three product pages", () => {
      const plain = (n: number) =>
        mockPageContext(
          `https://example.com/products/p${n}`,
          `<html><body><p>Single variant.</p></body></html>`,
          1,
        );
      const broken = mockPageContext(
        "https://example.com/products/p4",
        `<html><body>${SIZE_SELECT}</body></html>`,
        1,
      );
      const result = new BuyableVariantResolutionAudit().audit(
        mockCheckContext([plain(1), plain(2), plain(3), broken]),
      );
      expect(result.status).toBe(CheckStatus.NotApplicable);
      expect(result.found).toContain("3 product page(s)");
    });

    it("does not throw on malformed JSON-LD beside a variant selector", () => {
      const result = run(
        `${SIZE_SELECT}<script type="application/ld+json">{"@type": "Product", </script>`,
      );
      expect(result.status).toBe(CheckStatus.Fail);
      expect(result.message).toContain("publishes no Offer at all");
    });

    it("does not throw on a ProductGroup whose hasVariant is not an array", () => {
      const group = { ...GROUP([]), hasVariant: "MC-M" };
      const result = run(`${SIZE_SELECT}${ld(group)}`);
      expect(result.status).toBe(CheckStatus.Fail);
      expect(result.message).toContain("hasVariant");
    });
  });
});
