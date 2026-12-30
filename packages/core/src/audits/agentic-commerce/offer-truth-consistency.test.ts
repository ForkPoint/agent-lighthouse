import { describe, it, expect } from "vitest";
import {
  OfferTruthConsistencyAudit,
  duplicateConflicts,
  renderedCurrencies,
} from "./offer-truth-consistency";
import { mockCheckContext, mockPageContext } from "#core/__tests__/test-utils";
import { expectNotApplicableOnEmpty } from "#core/tests/na-contract";
import type { AuditResult } from "#core/types";
import { CheckStatus } from "#core/types";
import { AuditResultSchema } from "#core/schemas";

const strings = (result: AuditResult, key: string): string[] =>
  (result.details?.[key] ?? []) as string[];

const ld = (data: unknown) =>
  `<script type="application/ld+json">${JSON.stringify(data)}</script>`;

interface Offer {
  price?: string;
  priceCurrency?: string;
  availability?: string;
  priceValidUntil?: string;
}

const offer = (over: Offer = {}) => ({
  "@context": "https://schema.org",
  "@type": "Product",
  name: "Merino Crew",
  url: "https://example.com/products/merino-crew",
  sku: "MC-100",
  offers: {
    "@type": "Offer",
    price: "59.00",
    priceCurrency: "GBP",
    availability: "https://schema.org/InStock",
    ...over,
  },
});

/** A product page: h1, a price node, a buy button, plus whatever is passed. */
function page(body: string) {
  return mockPageContext(
    "https://example.com/products/merino-crew",
    `<html><head><title>Merino Crew</title></head><body><main>${body}</main></body></html>`,
    1,
  );
}

function run(body: string) {
  return new OfferTruthConsistencyAudit().audit(mockCheckContext([page(body)]));
}

const SOLD_OUT =
  '<h1>Merino Crew</h1><p class="price">£59.00</p><p>Sold out</p>';
const IN_STOCK =
  '<h1>Merino Crew</h1><p class="price">£59.00</p><button>Add to cart</button>';

describe("OfferTruthConsistencyAudit", () => {
  it("is notApplicable on an empty site", async () => {
    await expectNotApplicableOnEmpty(new OfferTruthConsistencyAudit());
  });

  it("is notApplicable when no scanned page is a product page", () => {
    const ctx = mockCheckContext([]);
    expect(new OfferTruthConsistencyAudit().audit(ctx).status).toBe(
      CheckStatus.NotApplicable,
    );
  });

  it("passes a page whose markup matches what it renders", () => {
    const r = run(IN_STOCK + ld(offer({ priceValidUntil: "2099-12-31" })));
    expect(r.status).toBe(CheckStatus.Pass);
    expect(r.details?.["contradictions"]).toBe(0);
  });

  it("fails InStock markup on a page that says sold out", () => {
    const r = run(SOLD_OUT + ld(offer()));
    expect(r.status).toBe(CheckStatus.Fail);
    expect(strings(r, "failures")[0]).toContain("sold out");
  });

  it("fails InStock markup when the add-to-cart control is disabled", () => {
    const body =
      '<h1>Merino Crew</h1><p class="price">£59.00</p><button disabled>Add to cart</button>';
    expect(strings(run(body + ld(offer())), "failures")[0]).toContain(
      "disabled",
    );
  });

  it("fails an offer whose priceValidUntil has passed", () => {
    const r = run(IN_STOCK + ld(offer({ priceValidUntil: "2020-01-31" })));
    expect(r.status).toBe(CheckStatus.Fail);
    expect(strings(r, "failures")[0]).toContain("priceValidUntil 2020-01-31");
  });

  it("fails when no rendered price is within 1% of the declared one", () => {
    const body =
      '<h1>Merino Crew</h1><p class="price">£49.00</p><button>Add to cart</button>';
    const r = run(body + ld(offer({ priceValidUntil: "2099-12-31" })));
    expect(r.status).toBe(CheckStatus.Fail);
    expect(strings(r, "failures")[0]).toContain("declares 59");
  });

  // A "was £79, now £59" page is correct, not divergent.
  it("accepts a struck-through price as a non-match", () => {
    const body =
      '<h1>Merino Crew</h1><p class="price"><del>£79.00</del> <span>£59.00</span></p><button>Add to cart</button>';
    expect(
      run(body + ld(offer({ priceValidUntil: "2099-12-31" }))).status,
    ).toBe(CheckStatus.Pass);
  });

  it("fails a rendered currency that cannot be the declared one", () => {
    const body =
      '<h1>Merino Crew</h1><p class="price">$59.00</p><button>Add to cart</button>';
    const r = run(body + ld(offer({ priceValidUntil: "2099-12-31" })));
    expect(r.status).toBe(CheckStatus.Fail);
    expect(strings(r, "failures").join(" ")).toContain("declares GBP");
  });

  it("fails a sale price at or above the struck-through price", () => {
    const body =
      '<h1>Merino Crew</h1><p class="price"><del>£59.00</del> <span>£59.00</span></p><button>Add to cart</button>';
    const r = run(body + ld(offer({ priceValidUntil: "2099-12-31" })));
    expect(strings(r, "failures").join(" ")).toContain("at or above");
  });

  it("fails two Product nodes for one URL that disagree", () => {
    const r = run(
      IN_STOCK +
        ld([
          offer({ priceValidUntil: "2099-12-31" }),
          offer({ price: "69.00", priceValidUntil: "2099-12-31" }),
        ]),
    );
    expect(r.status).toBe(CheckStatus.Fail);
    expect(strings(r, "failures").join(" ")).toContain("described twice");
  });

  it("fails a rendered price with no offers.price in the markup", () => {
    const body =
      '<h1>Merino Crew</h1><p class="price">£59.00</p><button>Add to cart</button>';
    const r = run(
      body + ld({ "@type": "Product", name: "Merino Crew", sku: "MC-100" }),
    );
    expect(r.status).toBe(CheckStatus.Fail);
    expect(strings(r, "failures")[0]).toContain("declares no offers.price");
  });

  it("warns, never fails, when neither the HTML nor the markup carries a price", () => {
    const r = run('<h1>Merino Crew</h1><div id="price-root"></div>');
    expect(r.status).toBe(CheckStatus.Warn);
    expect(strings(r, "warnings")[0]).toContain("injected client-side");
  });

  // A carousel of other products must not supply the price under comparison.
  it("ignores prices outside the product region", () => {
    const body = `<h1>Merino Crew</h1><p class="price">£59.00</p><button>Add to cart</button>`;
    const carousel = `<aside><h2>You may also like</h2><p>£12.00</p><p>£15.00</p></aside>`;
    expect(
      run(body + carousel + ld(offer({ priceValidUntil: "2099-12-31" })))
        .status,
    ).toBe(CheckStatus.Pass);
  });

  it("reads currency tokens rendered next to a number", () => {
    expect(renderedCurrencies("Now £59.00, was £79.00")).toEqual(["£"]);
    expect(renderedCurrencies("59,00 €")).toEqual(["€"]);
    expect(renderedCurrencies("Price: 59.00 USD")).toEqual(["USD"]);
    expect(renderedCurrencies("Ships in 3 days")).toEqual([]);
  });

  it("finds a duplicate conflict only when the offers disagree", () => {
    const same = [offer(), offer()].map(
      (node) => node as Record<string, unknown>,
    );
    expect(duplicateConflicts(same)).toEqual([]);
    const different = [
      offer(),
      offer({ availability: "https://schema.org/OutOfStock" }),
    ].map((node) => node as Record<string, unknown>);
    expect(duplicateConflicts(different)).toHaveLength(1);
  });

  describe("offers that are variants, not contradictions", () => {
    const url = "https://example.com/p/crew";
    const inStock = { price: "59", availability: "https://schema.org/InStock" };
    const soldOut = {
      price: "59",
      availability: "https://schema.org/OutOfStock",
    };
    const node = (offers: unknown, sku?: string): Record<string, unknown> => ({
      "@type": "Product",
      url,
      offers,
      ...(sku !== undefined && { sku }),
    });

    it("accepts one product whose sizes differ in stock", () => {
      expect(duplicateConflicts([node([inStock, soldOut])])).toEqual([]);
    });

    it("accepts a second node that repeats one of the first node's offers", () => {
      expect(
        duplicateConflicts([node([inStock, soldOut]), node(soldOut)]),
      ).toEqual([]);
    });

    it("accepts nodes with different SKUs on one URL", () => {
      expect(
        duplicateConflicts([node(inStock, "S"), node(soldOut, "M")]),
      ).toEqual([]);
    });

    it.each([
      ["colours", { color: "Red" }, { color: "Blue" }],
      ["sizes", { size: "S" }, { size: "M" }],
      ["gtins", { gtin13: "4006381333931" }, { gtin13: "4006381333948" }],
      ["names", { name: "Crew - Red" }, { name: "Crew - Blue" }],
    ])("accepts nodes without SKUs that name different %s", (_name, a, b) => {
      expect(
        duplicateConflicts([
          { ...node(inStock), ...a },
          { ...node(soldOut), ...b },
        ]),
      ).toEqual([]);
    });

    it.each([
      ["nothing else", {}, {}],
      ["the same colour", { color: "Red" }, { color: "red" }],
      ["a brand suffix", { name: "Crew" }, { name: "Crew | Example" }],
      [
        "one SKU under two names",
        { name: "Crew", sku: "1" },
        { name: "Pullover", sku: "1" },
      ],
    ])("still reports nodes that share a URL and %s", (_name, a, b) => {
      expect(
        duplicateConflicts([
          { ...node(inStock), ...a },
          { ...node(soldOut), ...b },
        ]),
      ).toHaveLength(1);
    });

    it("accepts nodes whose offers name different SKUs", () => {
      expect(
        duplicateConflicts([
          node({ ...inStock, sku: "S" }),
          node({ ...soldOut, sku: "M" }),
        ]),
      ).toEqual([]);
    });

    it("accepts two spellings of one price and availability", () => {
      expect(
        duplicateConflicts([
          node(inStock),
          node({ price: "59.00", availability: "http://schema.org/InStock" }),
        ]),
      ).toEqual([]);
    });

    it("does not compare a price range with one offer", () => {
      expect(
        duplicateConflicts([
          node({ "@type": "AggregateOffer", lowPrice: "49", highPrice: "79" }),
          node(inStock),
        ]),
      ).toEqual([]);
    });

    it("still reports one SKU offered at two prices in one node", () => {
      expect(
        duplicateConflicts([
          node([
            { ...inStock, sku: "S" },
            { ...inStock, sku: "S", price: "79" },
          ]),
        ]),
      ).toHaveLength(1);
    });

    it("still reports two nodes for one item that share no offer", () => {
      expect(
        duplicateConflicts([node(inStock, "S"), node(soldOut, "S")]),
      ).toHaveLength(1);
      expect(
        duplicateConflicts([node(inStock, "S"), node(soldOut)]),
      ).toHaveLength(1);
    });
  });
  // Branch coverage added by the evidence and test pass.
  describe("verdict branches", () => {
    const priced = (rendered: string, declared = "100.00") =>
      run(
        `${ld(offer({ price: declared }))}<h1>Merino Crew</h1><p class="price">£${rendered}</p><button>Add to cart</button>`,
      );

    it("passes a rendered price exactly 1% above the declared one", () => {
      expect(priced("101.00").status).toBe(CheckStatus.Pass);
    });

    it("passes a rendered price exactly 1% below the declared one", () => {
      expect(priced("99.00").status).toBe(CheckStatus.Pass);
    });

    it("fails a rendered price just over 1% away", () => {
      const result = priced("101.50");
      expect(result.status).toBe(CheckStatus.Fail);
      expect(result.message).toContain(
        "declares 100 but the product region renders",
      );
    });

    it("fails OutOfStock markup on a page that says in stock", () => {
      const result = run(
        `${ld(offer({ availability: "https://schema.org/OutOfStock" }))}<h1>Merino Crew</h1><p class="price">£59.00</p><p>In stock</p>`,
      );
      expect(result.status).toBe(CheckStatus.Fail);
      expect(result.message).toContain("says it is in stock");
    });

    it("passes OutOfStock markup beside a disabled buy button", () => {
      const result = run(
        `${ld(offer({ availability: "https://schema.org/OutOfStock" }))}<h1>Merino Crew</h1><p class="price">£59.00</p><button disabled>Add to cart</button>`,
      );
      expect(result.status).toBe(CheckStatus.Pass);
    });

    it("passes a priceValidUntil in the future", () => {
      const result = run(
        `${ld(offer({ priceValidUntil: "2999-12-31" }))}${IN_STOCK}`,
      );
      expect(result.status).toBe(CheckStatus.Pass);
    });

    it("ignores a priceValidUntil that is not a date", () => {
      const result = run(
        `${ld(offer({ priceValidUntil: "soon" }))}${IN_STOCK}`,
      );
      expect(result.status).toBe(CheckStatus.Pass);
    });

    it("parses a failing result with details through AuditResultSchema", () => {
      const result = run(`${ld(offer())}${SOLD_OUT}`);
      expect(result.status).toBe(CheckStatus.Fail);
      expect(AuditResultSchema.safeParse(result).success).toBe(true);
      expect(result.details?.["contradictions"]).toBeGreaterThan(0);
    });

    it("parses a JS-only warning through AuditResultSchema", () => {
      const result = run('<h1>Merino Crew</h1><div id="price"></div>');
      expect(result.status).toBe(CheckStatus.Warn);
      expect(AuditResultSchema.safeParse(result).success).toBe(true);
    });

    it("examines at most three product pages", () => {
      const clean = (n: number) =>
        mockPageContext(
          `https://example.com/products/p${n}`,
          `<html><body><main>${ld(offer())}${IN_STOCK}</main></body></html>`,
          1,
        );
      const lying = mockPageContext(
        "https://example.com/products/p4",
        `<html><body><main>${ld(offer())}${SOLD_OUT}</main></body></html>`,
        1,
      );
      const result = new OfferTruthConsistencyAudit().audit(
        mockCheckContext([clean(1), clean(2), clean(3), lying]),
      );
      expect(result.status).toBe(CheckStatus.Pass);
    });

    it("does not throw on malformed JSON-LD", () => {
      const result = run(
        `<script type="application/ld+json">{"@type":"Product",</script>${IN_STOCK}`,
      );
      expect(result.status).toBe(CheckStatus.Fail);
      expect(result.message).toContain("declares no offers.price");
    });
  });
});

describe("OfferTruthConsistencyAudit against real storefront templates", () => {
  const H1 = "<h1>Merino Crew</h1>";
  const PRICE = '<p class="price">£59.00</p>';
  const BUY = "<button>Add to cart</button>";
  const OUT = offer({ availability: "https://schema.org/OutOfStock" });
  const failures = (body: string) => strings(run(body), "failures");

  it.each([
    ["a size label", "<p>Size sold out?</p>"],
    ["a restock form", "<p>Notify me when back in stock</p>"],
    ["an option label", "<label>Blue Variant sold out or unavailable</label>"],
    [
      "an unavailable selection",
      "<p>Your selection is no longer available. Choose another size.</p>",
    ],
    ["a script", '<script>var label = "Sold out";</script>'],
    ["a hidden element", "<p hidden>Sold out</p>"],
    ["a bag dialog", '<div role="dialog">Item(s) sold out</div>'],
  ])("does not read %s as sold out", (_name, extra) => {
    expect(failures(H1 + PRICE + extra + ld(offer()))).toEqual([]);
  });

  it("makes no stock claim when the page shows both states", () => {
    expect(
      failures(H1 + PRICE + BUY + "<p>Out of stock</p>" + ld(offer())),
    ).toEqual([]);
    expect(
      failures(H1 + PRICE + "<p>In stock</p><p>Out of stock</p>" + ld(offer())),
    ).toEqual([]);
  });

  it("still fails a disabled sold-out button on InStock markup", () => {
    expect(
      failures(
        H1 + PRICE + "<button disabled>Sold out</button>" + ld(offer()),
      )[0],
    ).toContain("sold out");
  });

  it("does not count a buy button that waits for a size", () => {
    const button = "<button disabled>Add to cart</button>";
    expect(
      failures(
        H1 +
          PRICE +
          '<button disabled data-testid="add-to-cart-size-button">Add to cart</button>' +
          ld(offer()),
      ),
    ).toEqual([]);
    expect(
      failures(
        H1 +
          PRICE +
          "<select><option>S</option></select>" +
          button +
          ld(offer()),
      ),
    ).toEqual([]);
    expect(
      failures(
        H1 +
          PRICE +
          '<button disabled title="Please make all selections">Add to cart</button>' +
          ld(offer()),
      ),
    ).toEqual([]);
  });

  it.each(["0 left in stock", "Size not in stock", "Notify me when in stock"])(
    "does not read %s as in stock",
    (text) => {
      expect(failures(`${H1}${PRICE}<p>${text}</p>${ld(OUT)}`)).toEqual([]);
    },
  );

  it("reads a dot before three digits as thousands", () => {
    const eur = (price: string) => ld(offer({ price, priceCurrency: "EUR" }));
    expect(failures(`${H1}<p class="price">€ 1.299</p>${eur("1299")}`)).toEqual(
      [],
    );
    expect(
      failures(`${H1}<p class="price">€ 1.299</p>${eur("999")}`)[0],
    ).toContain("renders 1299");
  });

  it("finds a price split over elements", () => {
    const split =
      '<p class="price"><span>£</span><span>49</span><sup>99</sup></p><p>Free gift over £5</p>';
    expect(failures(H1 + split + ld(offer({ price: "49.99" })))).toEqual([]);
  });

  it("does not take a shipping threshold for the price", () => {
    const body = `${H1}<div class="price"></div><p>Free delivery over £100</p>`;
    expect(failures(body + ld(offer()))).toEqual([]);
    const undeclared = run(body);
    expect(undeclared.status).toBe(CheckStatus.Warn);
    expect(strings(undeclared, "warnings")[0]).toContain("marks none");
  });

  it("reads a price from priceSpecification or a range", () => {
    const product = (offers: object) =>
      ld({ "@type": "Product", name: "Merino Crew", offers });
    const spec = {
      "@type": "Offer",
      priceSpecification: { price: "59.00", priceCurrency: "GBP" },
    };
    const range = {
      "@type": "AggregateOffer",
      lowPrice: 50,
      highPrice: 70,
      priceCurrency: "GBP",
    };
    expect(failures(H1 + PRICE + product(spec))).toEqual([]);
    expect(failures(H1 + PRICE + product(range))).toEqual([]);
  });

  it("ignores the price of an app the page also describes", () => {
    const app = ld({
      "@type": "SoftwareApplication",
      offers: { "@type": "Offer", price: "0", priceCurrency: "GBP" },
    });
    expect(failures(H1 + PRICE + BUY + app + ld(offer()))).toEqual([]);
  });

  it("accepts $ for a peso or dollar currency and does not judge unknown codes", () => {
    const usd = '<p class="price">$59.00</p>';
    for (const priceCurrency of ["ARS", "SGD", "XCD"])
      expect(failures(H1 + usd + ld(offer({ priceCurrency })))).toEqual([]);
  });

  it("keeps an offer valid through the last day it names", () => {
    const today = new Date().toISOString().slice(0, 10);
    expect(
      failures(H1 + PRICE + ld(offer({ priceValidUntil: today }))),
    ).toEqual([]);
  });

  it("reads the offer of a product that is an app", () => {
    for (const type of [
      "SoftwareApplication",
      ["Product", "SoftwareApplication"],
    ])
      expect(
        failures(H1 + PRICE + BUY + ld({ ...offer(), "@type": type })),
      ).toEqual([]);
  });

  it("does not join a price with the number after it", () => {
    const eur = ld(offer({ price: "1299", priceCurrency: "EUR" }));
    const body =
      '<div class="price"><span>€</span><span>1.299</span> <span>24 months</span></div>';
    expect(failures(H1 + body + eur)).toEqual([]);
  });

  it("does not read an option of the size list as sold out", () => {
    const select =
      "<select><option>S - Sold out</option><option>M</option></select>";
    expect(
      failures(
        H1 +
          PRICE +
          select +
          "<button disabled>Add to cart</button>" +
          ld(offer()),
      ),
    ).toEqual([]);
  });

  it("accepts a button that carries the label of every state", () => {
    const button =
      "<button><span>Add to basket</span><span>Sold out</span></button>";
    expect(failures(H1 + PRICE + button + ld(offer()))).toEqual([]);
  });

  it("skips a former price in priceSpecification", () => {
    const specs = [
      { priceType: "https://schema.org/StrikethroughPrice", price: 79 },
      { price: 59, priceCurrency: "GBP" },
    ];
    const markup = ld({
      "@type": "Product",
      name: "Merino Crew",
      offers: { "@type": "Offer", priceSpecification: specs },
    });
    expect(failures(H1 + PRICE + markup)).toEqual([]);
  });

  it("still fails markup that declares the former price", () => {
    const body = '<del>£79.00</del> <span class="price">£59.00</span>';
    expect(failures(H1 + body + ld(offer({ price: "79.00" })))[0]).toContain(
      "declares 79",
    );
  });

  it("still fails a price a hundred times the declared one", () => {
    expect(
      failures(H1 + '<p class="price">£5900</p>' + ld(offer()))[0],
    ).toContain("renders 5900");
  });

  it("still fails a price outside the declared range", () => {
    const range = {
      "@type": "AggregateOffer",
      lowPrice: 50,
      highPrice: 70,
      priceCurrency: "GBP",
    };
    const markup = ld({
      "@type": "Product",
      name: "Merino Crew",
      offers: range,
    });
    expect(failures(H1 + '<p class="price">£200.00</p>' + markup)[0]).toContain(
      "declares 50 to 70",
    );
  });

  it("still fails a euro price on markup in another currency", () => {
    const body =
      H1 + '<p class="price">€59.00</p>' + ld(offer({ priceCurrency: "CZK" }));
    expect(failures(body).join(" ")).toContain("declares CZK");
  });

  it.each([
    ["an icon class", '<svg class="size-6"></svg>'],
    [
      "a quantity picker",
      '<select name="quantity"><option>1</option></select>',
    ],
  ])("does not take %s for a choice the button waits for", (_name, extra) => {
    expect(
      failures(
        H1 +
          PRICE +
          extra +
          "<button disabled>Add to cart</button>" +
          ld(offer()),
      )[0],
    ).toContain("disabled");
  });

  it("still fails a sold-out page whose button is aria-disabled", () => {
    const button =
      '<p>Sold out</p><button aria-disabled="true">Add to cart</button>';
    expect(failures(H1 + PRICE + button + ld(offer()))[0]).toContain(
      "sold out",
    );
  });

  it("does not take the buy button of a recommended product for this one", () => {
    const rail =
      "<section><h2>You may also like</h2><button>Add to cart</button></section>";
    expect(
      failures(
        H1 + PRICE + "<button disabled>Sold out</button>" + rail + ld(offer()),
      )[0],
    ).toContain("sold out");
  });

  it("reads a plain in-stock sentence", () => {
    expect(
      failures(H1 + PRICE + "<p>This item is in stock.</p>" + ld(OUT))[0],
    ).toContain("in stock");
  });

  it.each([
    [
      "cents after a line break",
      "<span>$</span>\n<span>49</span>\n<sup>99</sup>",
      "49.99",
      "USD",
    ],
    [
      "cents after grouped thousands",
      "<span>$</span><span>1,299</span><sup>00</sup>",
      "1299",
      "USD",
    ],
    [
      "a discount in the next element",
      "<span>€</span><span>1.299</span><span>30% off</span>",
      "1299",
      "EUR",
    ],
    [
      "a payment count in the next element",
      "<span>£</span><span>59.00</span><span>4 payments</span>",
      "59",
      "GBP",
    ],
    ["a space for thousands and a dot for cents", "1 299.00 €", "1299", "EUR"],
    ["an apostrophe for thousands", "CHF 1'299.00", "1299", "CHF"],
    ["a price below one", "$0.125", "0.125", "USD"],
  ])("reads %s", (_name, html, price, priceCurrency) => {
    expect(
      failures(
        `${H1}<div class="price">${html}</div>${ld(offer({ price, priceCurrency }))}`,
      ),
    ).toEqual([]);
  });

  it.each([
    ["a country picker", '<select name="country"><option>UK</option></select>'],
    [
      "a labelled quantity picker",
      '<select aria-label="Quantity"><option>1</option></select>',
    ],
    ["a size guide", '<a class="size-guide">Size guide</a>'],
  ])("does not take %s for a choice", (_name, extra) => {
    expect(
      failures(
        H1 +
          PRICE +
          extra +
          "<button disabled>Add to cart</button>" +
          ld(offer()),
      )[0],
    ).toContain("disabled");
  });

  it("does not take the buy button's own style for a choice", () => {
    const button =
      '<button disabled class="btn btn-variant-primary">Add to cart</button>';
    expect(failures(H1 + PRICE + button + ld(offer()))[0]).toContain(
      "disabled",
    );
  });

  it.each([
    "<button>Notify me</button>",
    "<p>Free returns if you change your mind</p>",
  ])("reads in-stock text after %s as its own statement", (before) => {
    expect(
      failures(H1 + PRICE + before + "<p>In stock</p>" + ld(OUT))[0],
    ).toContain("in stock");
  });

  it.each(["Not currently in stock", "This item isn't in stock"])(
    "does not read %s as in stock",
    (text) => {
      expect(failures(`${H1}${PRICE}<p>${text}</p>${ld(OUT)}`)).toEqual([]);
    },
  );

  it.each([
    [
      "one size button",
      '<ul><li><button class="size-btn">S <span>Sold out</span></button></li><li><button class="size-btn">M</button></li></ul>',
    ],
    [
      "a pickup service",
      '<select name="size"><option>M</option></select><p>Pickup currently unavailable</p>',
    ],
  ])("does not read %s as the item being sold out", (_name, extra) => {
    expect(
      failures(
        H1 +
          PRICE +
          extra +
          "<button disabled>Add to cart</button>" +
          ld(offer()),
      ),
    ).toEqual([]);
  });

  it("accepts a buy box in an aside", () => {
    const box =
      '<aside class="buy-box"><button>Add to cart</button></aside><p>Blue ribbon out of stock</p>';
    expect(failures(H1 + PRICE + box + ld(offer()))).toEqual([]);
  });

  it("skips a member price in priceSpecification", () => {
    const priceSpecification = [
      { price: 49, validForMemberTier: { "@type": "MemberProgramTier" } },
      { price: 59, priceCurrency: "GBP" },
    ];
    const markup = ld({
      "@type": "Product",
      name: "Merino Crew",
      offers: { "@type": "Offer", priceSpecification },
    });
    expect(failures(H1 + PRICE + markup)).toEqual([]);
  });

  it.each([
    [
      "a colour button",
      '<button class="color-attribute selectable">Ecru</button>',
    ],
    [
      "a message to pick a size",
      '<div class="variant-not-selected">Välj en storlek</div>',
    ],
  ])("takes %s for a choice the button waits for", (_name, extra) => {
    expect(
      failures(
        H1 +
          PRICE +
          extra +
          "<button disabled>Add to cart</button>" +
          ld(offer()),
      ),
    ).toEqual([]);
  });
});

describe("OfferTruthConsistencyAudit stock text the shop does not show", () => {
  const status = (extra: string) =>
    new OfferTruthConsistencyAudit().audit(
      mockCheckContext([
        mockPageContext(
          "https://example.com/products/merino-crew",
          `<html><body><main><h1>Merino Crew</h1><p class="price">£59.00</p><select name="size"><option>S</option></select><button disabled>Add to cart</button>${extra}</main>${ld(offer())}</body></html>`,
          1,
        ),
      ]),
    ).status;

  it.each([
    '<div class="row hide"><span>Sold out online.</span></div>',
    '<div class="d-none"><span>Sold out</span></div>',
    '<div class="hidden"><p>Out of stock</p></div>',
    '<div class="bvseo-review"><span>They told me it was sold out</span></div>',
    '<div itemprop="review"><p>Always sold out</p></div>',
  ])("does not fail InStock markup on %s", (extra) => {
    expect(status(extra)).toBe(CheckStatus.Pass);
  });

  it.each([
    "<p>Sold out</p>",
    '<div class="d-none d-md-block"><span>Sold out</span></div>',
    '<div class="hidden lg:block"><span>Sold out</span></div>',
    '<div class="hide show"><span>Sold out</span></div>',
  ])("still fails InStock markup on %s", (extra) => {
    expect(status(extra)).toBe(CheckStatus.Fail);
  });
});

describe("offer text that is no contradiction", () => {
  const H = '<h1>Merino Crew</h1><p class="price">£59.00</p>';
  const badge = '<span class="badge price__badge-sold-out">Sold out</span>';
  const variants = (...stock: string[]) => ({
    ...offer(),
    offers: stock.map((state, index) => ({
      "@type": "Offer",
      price: "59.00",
      priceCurrency: "GBP",
      sku: `MC-${index}`,
      availability: `https://schema.org/${state}`,
    })),
  });

  it("does not read an empty compare-at price of zero as a former price", () => {
    const result = run(
      `${ld(offer())}${H}<s>£0.00</s><button>Add to cart</button>`,
    );
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("still fails an inversion beside an empty compare-at price", () => {
    const result = run(
      `${ld(offer())}${H}<s>£0.00</s><s>£49.00</s><button>Add to cart</button>`,
    );
    expect(result.status).toBe(CheckStatus.Fail);
    expect(strings(result, "failures")[0]).toContain("price of 49");
  });

  it("ignores a theme's sold-out badge in a price block that is not sold out", () => {
    const result = run(
      `${ld(offer())}<h1>Merino Crew</h1><div class="price price--large"><span class="price-item">£59.00</span> ${badge}</div>`,
    );
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("reads the same badge when the price block is sold out", () => {
    const result = run(
      `${ld(offer())}<h1>Merino Crew</h1><div class="price price--sold-out"><span class="price-item">£59.00</span> ${badge}</div>`,
    );
    expect(result.status).toBe(CheckStatus.Fail);
  });

  it("does not compare one stock text with variants that differ in stock", () => {
    const inStock = run(
      `${ld(variants("OutOfStock", "InStock"))}${H}<p>In stock</p><button>Add to cart</button>`,
    );
    expect(inStock.status).toBe(CheckStatus.Pass);
    const soldOut = run(
      `${ld(variants("InStock", "OutOfStock"))}${H}<p>Sold out</p>`,
    );
    expect(soldOut.status).toBe(CheckStatus.Pass);
  });

  it("still fails when every variant contradicts the page", () => {
    expect(
      run(
        `${ld(variants("OutOfStock", "OutOfStock"))}${H}<p>In stock</p><button>Add to cart</button>`,
      ).status,
    ).toBe(CheckStatus.Fail);
    expect(
      run(`${ld(variants("InStock", "InStock"))}${H}<p>Sold out</p>`).status,
    ).toBe(CheckStatus.Fail);
  });

  it.each([
    "In the event one of the bundle products is no longer available, you may buy the rest at 50% off.",
    "If this item is sold out, we refund your order.",
  ])("does not read a condition as sold out: %s", (text) => {
    expect(run(`${ld(offer())}${H}<p>${text}</p>`).status).toBe(
      CheckStatus.Pass,
    );
  });
});
