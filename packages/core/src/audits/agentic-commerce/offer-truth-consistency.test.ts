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
