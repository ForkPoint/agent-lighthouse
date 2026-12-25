import { describe, it, expect, vi } from "vitest";
import { AgentCommerceFeedParityAudit } from "./agent-commerce-feed-parity";
import {
  mockPageContext,
  mockCheckContext,
  mockFetchResult,
} from "#core/__tests__/test-utils";
import { expectNotApplicableOnEmpty } from "#core/tests/na-contract";
import type { FetchOptions, FetchResult } from "#core/fetcher";
import { AuditTier, CheckStatus, HttpMethod } from "#core/types";
import { AuditResultSchema } from "#core/schemas";

vi.mock("#core/fetcher", async (importOriginal) => {
  const actual = await importOriginal<typeof import("#core/fetcher")>();
  return {
    ...actual,
    isSafeUrl: async (url: string) => {
      try {
        const { protocol, hostname } = new URL(url);
        if (protocol !== "http:" && protocol !== "https:") return false;
        return !/^(localhost$|127\.|\[?::1\]?$|10\.|192\.168\.)/.test(hostname);
      } catch {
        return false;
      }
    },
  };
});

const URL_0 = "https://example.com/products/p-0";

/** A product whose every audited field is correct. */
function product(): Record<string, unknown> {
  return {
    "@context": "https://schema.org",
    "@type": "Product",
    name: "Alpine Resole Kit",
    sku: "ARK-001",
    description:
      "A plain-text description of the resole kit, with no markup at all.",
    brand: { "@type": "Brand", name: "Alpine" },
    image: "https://example.com/img/ark-001.jpg",
    url: URL_0,
    itemCondition: "https://schema.org/NewCondition",
    offers: {
      "@type": "Offer",
      price: 29.99,
      priceCurrency: "USD",
      availability: "https://schema.org/InStock",
      seller: { "@type": "Organization", name: "Alpine Store" },
      eligibleRegion: "US",
      url: URL_0,
    },
  };
}

interface PageOptions {
  /** Price rendered in the page copy. Defaults to the JSON-LD price. */
  visiblePrice?: string;
  /** Extra body markup, e.g. a variant selector. */
  body?: string;
  /** Canonical href. Defaults to the page URL. */
  canonical?: string;
}

function pageHtml(
  node: Record<string, unknown>,
  opts: PageOptions = {},
): string {
  const price = opts.visiblePrice ?? "$29.99";
  return `<html><head>
    <link rel="canonical" href="${opts.canonical ?? URL_0}">
    <script type="application/ld+json">${JSON.stringify(node)}</script>
  </head><body><main>
    <h1>Alpine Resole Kit</h1><p class="price">${price}</p>${opts.body ?? ""}
  </main></body></html>`;
}

function run(html: string | undefined) {
  const audit = new AgentCommerceFeedParityAudit();
  const ctx = mockCheckContext([
    mockPageContext(
      "https://example.com/",
      "<html><body><main><p>Home.</p></main></body></html>",
    ),
  ]);
  const xml = `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>${URL_0}</loc></url></urlset>`;

  ctx.fetch = async (o: FetchOptions): Promise<FetchResult> => {
    const path = new URL(o.url).pathname;
    if (path === "/sitemap.xml")
      return mockFetchResult(xml, 200, "application/xml");
    if (o.url === URL_0 && html) return mockFetchResult(html, 200, "text/html");
    return mockFetchResult("", 404);
  };
  return audit.audit(ctx);
}

/**
 * Several sitemap URLs at once. `scanned` pages are already in the scan, so the
 * audit must read them from context; the rest are served over GET.
 */
async function runSite(
  served: Record<string, string | FetchResult>,
  opts: { scanned?: Record<string, string> } = {},
) {
  const audit = new AgentCommerceFeedParityAudit();
  const pages = [
    mockPageContext(
      "https://example.com/",
      "<html><body><main><p>Home.</p></main></body></html>",
    ),
    ...Object.entries(opts.scanned ?? {}).map(([url, html]) =>
      mockPageContext(url, html),
    ),
  ];
  const ctx = mockCheckContext(pages);
  const locs = [...Object.keys(opts.scanned ?? {}), ...Object.keys(served)];
  const xml = `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${locs.map((loc) => `<url><loc>${loc}</loc></url>`).join("")}</urlset>`;
  const gets: string[] = [];
  const heads: string[] = [];
  ctx.fetch = async (o: FetchOptions): Promise<FetchResult> => {
    const path = new URL(o.url).pathname;
    if (path === "/sitemap.xml")
      return mockFetchResult(xml, 200, "application/xml");
    if (o.method === HttpMethod.Head) {
      heads.push(o.url);
      return mockFetchResult("", 200, "image/webp");
    }
    gets.push(o.url);
    const html = served[o.url];
    if (typeof html === "string")
      return mockFetchResult(html, 200, "text/html");
    return html ?? mockFetchResult("", 404);
  };
  const result = await audit.audit(ctx);
  return { result, gets, heads };
}

describe("AgentCommerceFeedParityAudit", () => {
  const audit = new AgentCommerceFeedParityAudit();

  it("is notApplicable on an empty site", async () => {
    await expectNotApplicableOnEmpty(audit);
  });

  it("is notApplicable when the sitemap sample holds no product page", async () => {
    const result = await run(
      "<html><head></head><body><main><p>An article.</p></main></body></html>",
    );
    expect(result.status).toBe(CheckStatus.NotApplicable);
  });

  it("passes a product page that supplies the audited feed fields", async () => {
    const result = await run(pageHtml(product()));
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.details).toMatchObject({
      comparablePricePages: 1,
      uncomparablePricePages: 0,
      mismatchedPageFields: [],
    });
  });

  it("does not compare hidden and footer prices when the product has no readable price", async () => {
    const html = pageHtml(product(), {
      visiblePrice: "<span hidden>$39.99</span>",
    }).replace("</main>", "</main><footer>Gift cards from $50.00</footer>");
    const result = await run(html);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toContain("price comparison unavailable on 1");
    expect(result.details).toMatchObject({
      comparablePricePages: 0,
      uncomparablePricePages: 1,
      mismatchedPageFields: [],
    });
  });

  it("counts a different visible currency as an unavailable comparison", async () => {
    const result = await run(
      pageHtml(product(), { visiblePrice: "29.99 EUR" }),
    );
    expect(result.details).toMatchObject({
      comparablePricePages: 0,
      uncomparablePricePages: 1,
      mismatchedPageFields: [],
    });
  });

  it.each([
    ["SKU 234, NOW 29.99, VAT 20", 0],
    ["NOW 29.99 USD", 1],
  ])("recognizes only true currency markers in %s", async (copy, compared) => {
    const result = await run(pageHtml(product(), { visiblePrice: copy }));
    expect(result.details).toMatchObject({
      comparablePricePages: compared,
      uncomparablePricePages: 1 - compared,
      mismatchedPageFields: [],
    });
  });

  it("does not let a footer price mask a mismatched product price", async () => {
    const html = pageHtml(product(), { visiblePrice: "$39.99" }).replace(
      "</main>",
      "</main><footer>Gift cards from $29.99</footer>",
    );
    const result = await run(html);
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("39.99");
  });

  // The single most common defect in the wild: the enum name without its URL.
  it("warns on a bare availability token instead of the schema.org URL", async () => {
    const node = product();
    (node["offers"] as Record<string, unknown>)["availability"] = "InStock";
    const result = await run(pageHtml(node));
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("availability");
  });

  it("warns on a description that still carries HTML tags", async () => {
    const node = product();
    node["description"] =
      "A resole kit with <strong>every</strong> tool included.";
    const result = await run(pageHtml(node));
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("description");
  });

  it("warns on an itemCondition outside the three schema.org condition URLs", async () => {
    const node = product();
    node["itemCondition"] = "https://schema.org/DamagedCondition";
    const result = await run(pageHtml(node));
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("itemCondition");
  });

  it("warns when no field carries a target-country signal", async () => {
    const node = product();
    delete (node["offers"] as Record<string, unknown>)["eligibleRegion"];
    const result = await run(pageHtml(node));
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("country");
  });

  it("accepts shippingDetails.shippingDestination.addressCountry as the country signal", async () => {
    const node = product();
    const offers = node["offers"] as Record<string, unknown>;
    delete offers["eligibleRegion"];
    offers["shippingDetails"] = {
      "@type": "OfferShippingDetails",
      shippingDestination: { "@type": "DefinedRegion", addressCountry: "US" },
    };
    expect((await run(pageHtml(node))).status).toBe(CheckStatus.Pass);
  });

  it("warns when the page exposes sibling variants but no item_group_id source", async () => {
    const body =
      '<select name="variant"><option value="s">Small</option><option value="m">Medium</option></select>';
    const result = await run(pageHtml(product(), { body }));
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("item_group_id");
  });

  it("accepts inProductGroupWithID as the item_group_id source", async () => {
    const node = product();
    node["inProductGroupWithID"] = "ARK";
    const body =
      '<select name="variant"><option value="s">Small</option><option value="m">Medium</option></select>';
    expect((await run(pageHtml(node, { body }))).status).toBe(CheckStatus.Pass);
  });

  it("warns when the JSON-LD price is absent from the prices rendered on the page", async () => {
    const result = await run(pageHtml(product(), { visiblePrice: "$39.99" }));
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("29.99");
    expect(result.message).toContain("39.99");
    expect(result.details).toMatchObject({
      comparablePricePages: 1,
      uncomparablePricePages: 0,
      mismatchedPageFields: ["price_parity"],
    });
  });

  it("warns when offers.url disagrees with rel=canonical", async () => {
    const result = await run(
      pageHtml(product(), {
        canonical: "https://example.com/products/p-0-canonical",
      }),
    );
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("canonical");
  });

  it("does not warn about a valid WebP image URL", async () => {
    const node = product();
    node["image"] = "https://example.com/img/ark-001.webp";
    const { result, heads } = await runSite({ [URL_0]: pageHtml(node) });
    expect(result.status).toBe(CheckStatus.Pass);
    expect(heads).toEqual([]);
  });

  it.each([undefined, "https://"])(
    "reports a missing or invalid image URL: %s",
    async (image) => {
      const result = await run(pageHtml({ ...product(), image }));
      expect(result.status).toBe(CheckStatus.Warn);
      expect(result.message).toMatch(/no image|not an absolute HTTPS URL/);
    },
  );

  it("records missing seller and readable price without judging the submitted feed", async () => {
    const node = product();
    delete (node["offers"] as Record<string, unknown>)["seller"];
    const audit = new AgentCommerceFeedParityAudit();
    const result = audit.toCheckResult(
      await run(pageHtml(node, { visiblePrice: "" })),
    );
    expect(result.tier).toBe(AuditTier.Informative);
    expect(result.weight).toBe(0);
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.details?.found).toContain(
      "Submitted feed rows, targeting and eligibility remain unverified",
    );
    expect(result.details).toMatchObject({
      missingPageFields: ["seller"],
      invalidPageFields: [],
      mismatchedPageFields: [],
      unverifiedFeedFields: [
        "submitted_feed",
        "seller_name",
        "target_countries",
        "store_country",
        "is_eligible_search",
        "is_eligible_checkout",
      ],
      comparablePricePages: 0,
      uncomparablePricePages: 1,
    });
  });

  // ── JSON-LD shapes schema.org allows (feed parity read only one of each) ──

  const STORE_ID = "https://example.com/#store";

  /** A ProductGroup whose price lives on its variants, as storefronts emit it. */
  function productGroup(): Record<string, unknown> {
    const variant = (sku: string) => ({
      "@type": "Product",
      sku,
      inProductGroupWithID: "ARK",
      offers: {
        "@type": "Offer",
        price: 29.99,
        priceCurrency: "USD",
        availability: "https://schema.org/InStock",
      },
    });
    const group = product();
    group["@type"] = "ProductGroup";
    group["productGroupID"] = "ARK";
    group["offers"] = {
      "@type": "AggregateOffer",
      priceCurrency: "USD",
      offerCount: 2,
      availability: "https://schema.org/InStock",
      seller: { "@type": "Organization", name: "Alpine Store" },
      eligibleRegion: "US",
      url: URL_0,
    };
    group["hasVariant"] = [variant("ARK-001-S"), variant("ARK-001-M")];
    return group;
  }

  it("reads the first URL of an image array", async () => {
    const node = product();
    node["image"] = [
      "https://example.com/img/ark-001.jpg",
      "https://example.com/img/ark-001-back.jpg",
    ];
    expect((await run(pageHtml(node))).status).toBe(CheckStatus.Pass);
  });

  it("reads an ImageObject's url", async () => {
    const node = product();
    node["image"] = {
      "@type": "ImageObject",
      url: "https://example.com/img/ark-001.jpg",
    };
    expect((await run(pageHtml(node))).status).toBe(CheckStatus.Pass);
  });

  it("takes the price from an AggregateOffer's lowPrice", async () => {
    const node = product();
    const offers = node["offers"] as Record<string, unknown>;
    offers["@type"] = "AggregateOffer";
    delete offers["price"];
    offers["lowPrice"] = 29.99;
    offers["highPrice"] = 29.99;
    expect((await run(pageHtml(node))).status).toBe(CheckStatus.Pass);
  });

  it("takes the price from a variant Offer and the group id from productGroupID", async () => {
    const result = await run(pageHtml(productGroup()));
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("resolves offers.seller by @id against a node the page defines", async () => {
    const group = productGroup();
    (group["offers"] as Record<string, unknown>)["seller"] = {
      "@id": STORE_ID,
    };
    const graph = {
      "@context": "https://schema.org",
      "@graph": [
        group,
        { "@type": "OnlineStore", "@id": STORE_ID, name: "Alpine Store" },
      ],
    };
    expect((await run(pageHtml(graph))).status).toBe(CheckStatus.Pass);
  });

  // True positive: a reference to a node nobody defines carries no name.
  it("still warns on an offers.seller @id that no node on the page defines", async () => {
    const group = productGroup();
    (group["offers"] as Record<string, unknown>)["seller"] = {
      "@id": STORE_ID,
    };
    const result = await run(pageHtml(group));
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain(STORE_ID);
    expect(result.message).toContain("no node on the page defines");
  });

  // True positive: the array is read, and what it holds is still judged.
  it("still warns on an image array whose first URL is not HTTPS", async () => {
    const node = product();
    node["image"] = ["http://example.com/img/ark-001.jpg"];
    const result = await run(pageHtml(node));
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("is not an absolute HTTPS URL");
  });

  it("reads a contentUrl ImageObject, a typed @type array and an offers array", async () => {
    const node = product();
    node["@type"] = ["Product", "Thing"];
    node["image"] = [
      { "@type": "ImageObject", name: "Front view" },
      {
        "@type": "ImageObject",
        contentUrl: "https://example.com/img/ark-001.jpg",
      },
    ];
    node["offers"] = [node["offers"]];
    expect((await run(pageHtml(node))).status).toBe(CheckStatus.Pass);
  });

  it("reads a numeric sku, a brand array and a plain decimal price string", async () => {
    const node = product();
    node["sku"] = 1001;
    node["brand"] = ["", { "@type": "Brand", name: "Alpine" }];
    (node["offers"] as Record<string, unknown>)["price"] = "29.99";
    expect((await run(pageHtml(node))).status).toBe(CheckStatus.Pass);
  });

  // ── identity ──

  it("passes a GTIN with a correct check digit", async () => {
    const node = product();
    node["gtin13"] = "4006381333931";
    expect((await run(pageHtml(node))).status).toBe(CheckStatus.Pass);
  });

  it("warns on a GTIN with the wrong check digit", async () => {
    const node = product();
    node["gtin13"] = "4006381333932";
    const result = await run(pageHtml(node));
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("gtin13");
    expect(result.message).toContain("wrong check digit");
  });

  it("warns on a GTIN that is not 8, 12, 13 or 14 digits", async () => {
    const node = product();
    node["gtin"] = "ABC-12345";
    const result = await run(pageHtml(node));
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("not 8, 12, 13 or 14 digits");
  });

  it("warns on an item_id over the 100-character cap", async () => {
    const node = product();
    node["sku"] = "S".repeat(101);
    const result = await run(pageHtml(node));
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("over the 100-character cap");
  });

  it("warns on a brand over the 70-character cap", async () => {
    const node = product();
    node["brand"] = { "@type": "Brand", name: "B".repeat(71) };
    const result = await run(pageHtml(node));
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("brand is over the 70-character cap");
  });

  it("warns on a description over the 5000-character cap", async () => {
    const node = product();
    node["description"] = "d".repeat(5001);
    const result = await run(pageHtml(node));
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("over the 5000-character cap");
  });

  it("warns on a product with no image", async () => {
    const node = product();
    delete node["image"];
    const result = await run(pageHtml(node));
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("no image");
  });

  // ── offer ──

  it("warns on a Product with no Offer", async () => {
    const node = product();
    delete node["offers"];
    const result = await run(pageHtml(node));
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("no Offer on the Product");
  });

  it("warns on an Offer whose price is not a positive decimal", async () => {
    const node = product();
    (node["offers"] as Record<string, unknown>)["price"] = "29,99 USD";
    const result = await run(pageHtml(node));
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("is not a positive decimal");
    const zero = product();
    (zero["offers"] as Record<string, unknown>)["price"] = 0;
    expect((await run(pageHtml(zero))).status).toBe(CheckStatus.Warn);
  });

  it("warns when neither the Offer nor any variant carries a price", async () => {
    const node = product();
    delete (node["offers"] as Record<string, unknown>)["price"];
    node["hasVariant"] = ["not a node", { "@type": "Product", offers: {} }];
    node["inProductGroupWithID"] = "ARK";
    const result = await run(pageHtml(node));
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain(
      "carries no price, no lowPrice and no variant Offer price",
    );
    const single = product();
    delete (single["offers"] as Record<string, unknown>)["price"];
    const plain = await run(pageHtml(single));
    expect(plain.status).toBe(CheckStatus.Warn);
    expect(plain.message).toContain("carries no price");
  });

  it("warns on a priceCurrency that is not an active ISO 4217 code", async () => {
    const node = product();
    (node["offers"] as Record<string, unknown>)["priceCurrency"] = "XYZ";
    const result = await run(pageHtml(node));
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain('priceCurrency "XYZ"');
  });

  it("warns on a schema.org availability URL that maps to no feed enum value", async () => {
    const node = product();
    (node["offers"] as Record<string, unknown>)["availability"] =
      "https://schema.org/Discontinued";
    const result = await run(pageHtml(node));
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("maps to no feed enum value");
  });

  it("warns on an Offer with no availability and no seller", async () => {
    const node = product();
    const offers = node["offers"] as Record<string, unknown>;
    delete offers["availability"];
    delete offers["seller"];
    const result = await run(pageHtml(node));
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("carries no availability");
    expect(result.message).toContain("no offers.seller.name");
  });

  it("accepts a seller given as a plain name", async () => {
    const node = product();
    (node["offers"] as Record<string, unknown>)["seller"] = "Alpine Store";
    expect((await run(pageHtml(node))).status).toBe(CheckStatus.Pass);
  });

  it("accepts availableAtOrFrom.address.addressCountry as the country signal", async () => {
    const node = product();
    const offers = node["offers"] as Record<string, unknown>;
    delete offers["eligibleRegion"];
    offers["availableAtOrFrom"] = {
      "@type": "Place",
      address: { "@type": "PostalAddress", addressCountry: "de" },
    };
    expect((await run(pageHtml(node))).status).toBe(CheckStatus.Pass);
  });

  // The dossier defers name mapping: only alpha-2 shapes resolve.
  it("does not read a country name as a country signal", async () => {
    const node = product();
    (node["offers"] as Record<string, unknown>)["eligibleRegion"] =
      "United States";
    const result = await run(pageHtml(node));
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("no target country signal");
  });

  it("reads a comma-decimal rendered price", async () => {
    const node = product();
    (node["offers"] as Record<string, unknown>)["priceCurrency"] = "EUR";
    expect(
      (await run(pageHtml(node, { visiblePrice: "29,99 EUR" }))).status,
    ).toBe(CheckStatus.Pass);
  });

  it("warns on an offer url against a canonical that cannot be parsed", async () => {
    const result = await run(pageHtml(product(), { canonical: "http://[" }));
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("could not be parsed");
  });

  // ── sampling ──

  it("treats og:type=product with no Product node as a PDP missing its data", async () => {
    const html = `<html><head><meta property="og:type" content="product"></head>
      <body><main><h1>Kit</h1></main></body></html>`;
    const result = await run(html);
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("no sku, mpn or productID");
    expect(result.message).toContain("no Offer on the Product");
    // Seven page observations, five shown.
    expect(result.message).toContain("(2 more)");
  });

  it("is notApplicable when the sampled URL cannot be fetched", async () => {
    expect((await run(undefined)).status).toBe(CheckStatus.NotApplicable);
  });

  it("discloses unread samples alongside the product pages that were read", async () => {
    const { result } = await runSite({
      [URL_0]: pageHtml(product()),
      "https://example.com/products/unavailable": mockFetchResult("", 503),
    });
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toContain("1 sampled sitemap URL(s) not read");
    expect(result.message).toContain("HTTP 503");
    expect(result.details?.["unreadSamplePages"]).toBe(1);
  });

  it("discloses a server error when no sampled product page was read", async () => {
    const { result } = await runSite({
      [URL_0]: mockFetchResult("", 500),
    });
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.message).toContain("HTTP 500");
  });

  it.each([
    'itemscope itemtype="https://schema.org/Product"',
    'typeof="schema:Product"',
  ])(
    "finds freshly fetched Product markup declared using %s",
    async (markup) => {
      const result = await run(
        `<html><body><main ${markup}><h1>Kit</h1></main></body></html>`,
      );
      expect(result.status).toBe(CheckStatus.Warn);
      expect(result.details?.["missingPageFields"]).toContain("offer");
    },
  );

  it("reads a sitemap URL already in the scan from context, not the network", async () => {
    const { result, gets } = await runSite(
      {},
      { scanned: { [URL_0]: pageHtml(product()) } },
    );
    expect(result.status).toBe(CheckStatus.Pass);
    expect(gets).not.toContain(URL_0);
  });

  it("skips a scanned sitemap page that is not a product page", async () => {
    const { result } = await runSite(
      {},
      { scanned: { [URL_0]: "<html><body><p>Article.</p></body></html>" } },
    );
    expect(result.status).toBe(CheckStatus.NotApplicable);
  });

  it("reads multiple product pages without probing product images", async () => {
    const served: Record<string, string> = {};
    for (let i = 0; i < 3; i += 1) {
      const url = `https://example.com/products/q-${i}`;
      const node = product();
      node["url"] = url;
      node["image"] = `https://example.com/img/q-${i}.jpg`;
      (node["offers"] as Record<string, unknown>)["url"] = url;
      served[url] = pageHtml(node, { canonical: url });
    }
    const { result, heads } = await runSite(served);
    expect(heads).toHaveLength(0);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toContain("3 product page(s) sampled");
  });
});

describe("AgentCommerceFeedParityAudit cap boundaries", () => {
  it("passes values exactly at the item_id, brand and description caps", async () => {
    const node = product();
    node["sku"] = "S".repeat(100);
    node["brand"] = { "@type": "Brand", name: "B".repeat(70) };
    node["description"] = "d".repeat(5000);
    expect((await run(pageHtml(node))).status).toBe(CheckStatus.Pass);
  });

  it("strips spaces and hyphens from a GTIN before checking it", async () => {
    const node = product();
    node["gtin13"] = "400-6381 333931";
    expect((await run(pageHtml(node))).status).toBe(CheckStatus.Pass);
  });

  it("accepts an http: schema.org condition URL", async () => {
    const node = product();
    node["itemCondition"] = "http://schema.org/UsedCondition";
    expect((await run(pageHtml(node))).status).toBe(CheckStatus.Pass);
  });

  it("warns on a zero price and keeps details schema-valid", async () => {
    const node = product();
    (node["offers"] as Record<string, unknown>)["price"] = 0;
    const result = await run(pageHtml(node));
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("is not a positive decimal");
    expect(result.details?.["invalidPageFields"]).toEqual(["price"]);
    expect(AuditResultSchema.safeParse(result).success).toBe(true);
  });

  it("does not throw on hostile product values", async () => {
    const node = product();
    node["sku"] = { nested: [null, { name: 7 }] };
    node["brand"] = [null, "", { name: "  " }];
    node["image"] = [{ url: 5 }, "javascript:alert(1)"];
    node["offers"] = [null, "free", { price: "NaN", priceCurrency: 5 }];
    const result = await run(pageHtml(node));
    expect(result.status).toBe(CheckStatus.Warn);
    expect(AuditResultSchema.safeParse(result).success).toBe(true);
  });
});
