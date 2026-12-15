import type { DomPageContext } from "./check-context";
import { discoverRepresentativePages } from "./discover-pages";
import type { FetchResult } from "./fetcher";
import { parseHtml } from "./parser";
import { PageType } from "./types";

const origin = "https://example.test";
const homepage = `${origin}/`;
const firstProduct = "/oak-dining-chair.html";
const secondProduct = "/ash-dining-stool.html";

function file(url: string, body: string, contentType: string): FetchResult {
  return {
    url,
    finalUrl: url,
    status: 200,
    headers: { "content-type": contentType },
    body,
    ttfbMs: 1,
    totalMs: 2,
    contentType,
    contentLength: body.length,
  };
}

function sitemap(...paths: string[]): FetchResult {
  const rows = paths.map((path) => `<url><loc>${origin}${path}</loc></url>`);
  return file(
    `${origin}/sitemap.xml`,
    `<urlset>${rows.join("")}</urlset>`,
    "application/xml",
  );
}

function card(path: string, name: string, rel = ""): string {
  return `<article class="product-card" itemscope itemtype="https://schema.org/Product">
    <a href="${path}" rel="${rel}" itemprop="url">
      <img src="/chair.jpg" alt="${name}"><span itemprop="name">${name}</span>
    </a>
    <span itemprop="price">49.00</span><button>Add to cart</button>
  </article>`;
}

function discover(
  body: string,
  {
    url = homepage,
    robots = "User-agent: *\nAllow: /",
    roots = {},
    seen = [],
  }: {
    url?: string;
    robots?: string;
    roots?: Record<string, FetchResult>;
    seen?: string[];
  } = {},
): string[] {
  const page: DomPageContext = {
    url,
    pageType: PageType.Homepage,
    $: parseHtml(`<html><body>${body}</body></html>`),
    jsonLd: [],
    meta: {},
    headLinks: [],
  };
  return discoverRepresentativePages(
    page,
    url,
    {
      "/robots.txt": file(`${origin}/robots.txt`, robots, "text/plain"),
      ...roots,
    },
    new Set(seen),
  );
}

describe("discoverRepresentativePages", () => {
  it("fills the missing product slot with one plausible product-card link", () => {
    expect(
      discover(`<main>
        ${card(`${firstProduct}#details`, "Oak Dining Chair")}
        ${card(secondProduct, "Ash Dining Stool")}
        <a href="/collections/seating">Seating</a>
        <a href="/news/workshop">Workshop news</a>
      </main>`),
    ).toEqual([
      `${origin}/collections/seating`,
      `${origin}/news/workshop`,
      `${origin}${firstProduct}`,
    ]);
  });

  it("can use a named product card with purchase cues and no structured data", () => {
    expect(
      discover(`<main><article class="product-card">
        <a href="${firstProduct}"><img src="/chair.jpg" alt="Oak Dining Chair"></a>
        <span class="price">$49.00</span><button>Add to cart</button>
      </article></main>`),
    ).toEqual([`${origin}${firstProduct}`]);
  });

  it("finds a product hero from an aligned destination and image label", () => {
    expect(
      discover(`<main><section class="hero">
        <a href="/cedar-lamp-lm40.html"><img src="/lamp.jpg" alt="Cedar Lamp LM40"></a>
      </section></main>`),
    ).toEqual([`${origin}/cedar-lamp-lm40.html`]);
  });

  it("can use a model-specific shopping link with a matched destination", () => {
    expect(
      discover(
        `<main><a href="/cedar-lamp-lm40.html">Shop Cedar Lamp LM40</a></main>`,
      ),
    ).toEqual([`${origin}/cedar-lamp-lm40.html`]);
  });

  it("prefers stronger product-card evidence over an earlier hero link", () => {
    expect(
      discover(`<main>
        <section class="hero">
          <a href="/cedar-lamp-lm40.html"><img src="/lamp.jpg" alt="Cedar Lamp LM40"></a>
        </section>
        ${card(firstProduct, "Oak Dining Chair")}
      </main>`),
    ).toEqual([`${origin}${firstProduct}`]);
  });

  it("preserves the first known homepage path and prefers known sitemap paths to fallback", () => {
    const contextualCard = card(firstProduct, "Oak Dining Chair");
    const roots = {
      "/sitemap.xml": sitemap(
        "/products/sitemap-chair",
        "/products/sitemap-stool",
      ),
    };
    expect(discover(`<main>${contextualCard}</main>`, { roots })).toEqual([
      `${origin}/products/sitemap-chair`,
    ]);
    expect(
      discover(
        `<main>${contextualCard}
        <a href="/products/homepage-chair">Homepage chair</a>
        <a href="/products/homepage-stool">Homepage stool</a>
      </main>`,
        { roots },
      ),
    ).toEqual([`${origin}/products/homepage-chair`]);
  });

  it("applies the existing URL and scanner rules to contextual links", () => {
    expect(
      discover(
        `<main>
        ${card(`https://outside.test/en${firstProduct}`, "Oak Dining Chair")}
        ${card(`https://user:pass@example.test/en${firstProduct}`, "Oak Dining Chair")}
        ${card(`/en${firstProduct}?view=quick`, "Oak Dining Chair")}
        ${card(firstProduct, "Oak Dining Chair")}
        ${card("/en/oak%2fdining-chair.html", "Oak Dining Chair")}
        ${card("/en/blocked-dining-chair.html", "Blocked Dining Chair")}
        ${card("/en/nofollow-dining-chair.html", "Nofollow Dining Chair", "external NOFOLLOW")}
        ${card("/en/seen-dining-chair.html#details", "Seen Dining Chair")}
        ${card(`/en${secondProduct}`, "Ash Dining Stool")}
      </main>`,
        {
          url: `${origin}/en/`,
          robots: "User-agent: *\nDisallow: /en/blocked-dining-chair.html",
          seen: [`${origin}/en/seen-dining-chair.html`],
        },
      ),
    ).toEqual([`${origin}/en${secondProduct}`]);
  });

  it("ignores flat editorial URLs, mismatched identities, and generic actions", () => {
    expect(
      discover(`<main>
          <a href="/how-to-restore-a-chair.html">How to Restore a Chair</a>
          <a href="/oak-dining-table.html">Oak Dining Table</a>
          <a href="/guides/cedar-lamp-lm40.html">Cedar Lamp LM40</a>
          <a href="/cedar-lamp-lm40.html">Cedar Lamp LM25</a>
          ${card("/cart/cedar-lamp-lm40.html", "Cedar Lamp LM40")}
          <div class="product-card">
            <a href="/view-more-options.html">Read more</a>
            <button>Add to cart</button>
          </div>
        </main>`),
    ).toEqual([]);
  });

  it("ignores an otherwise eligible product card inside a hidden section", () => {
    expect(
      discover(`<main><section hidden>
        ${card(firstProduct, "Oak Dining Chair")}
      </section></main>`),
    ).toEqual([]);
  });

  it("ignores a generic shopping link without a matching product name", () => {
    expect(
      discover(`<main><div>
        <a href="/cedar-lamp-lm40.html">Shop now</a>
      </div></main>`),
    ).toEqual([]);
  });

  it("ignores a review destination even inside a product card with metadata", () => {
    expect(
      discover(`<main>
        ${card("/cedar-lamp-lm40-review.html", "Cedar Lamp LM40")}
      </main>`),
    ).toEqual([]);
  });

  it("requires shopping context for ordinary header and footer links", () => {
    expect(
      discover(`<header><nav>
        <a href="/cedar-lamp-lm40.html">Cedar Lamp LM40</a>
      </nav></header>
      <footer><a href="/ash-desk-lm25.html">Ash Desk LM25</a></footer>`),
    ).toEqual([]);
    expect(
      discover(
        `<header><nav>${card("/cedar-lamp-lm40.html", "Cedar Lamp LM40")}</nav></header>`,
      ),
    ).toEqual([`${origin}/cedar-lamp-lm40.html`]);
  });

  it("recognizes a product menu link with a matched name and separate SKU segment", () => {
    expect(
      discover(`<header><nav>
        <a href="/handmade-amber-vase/AX-1284.html">Handmade Amber Vase</a>
      </nav></header>`),
    ).toEqual([`${origin}/handmade-amber-vase/AX-1284.html`]);
  });

  it("allows one extra slug word for a specific SKU and descriptive label", () => {
    const path = "/handmade-amber-vase-large/AX-1284.html";
    expect(discover(`<a href="${path}">Handmade Amber Vase</a>`)).toEqual([
      origin + path,
    ]);
    expect(discover(`<a href="${path}">Amber Vase</a>`)).toEqual([]);
  });

  it("excludes category ids, seasonal promotions and short model codes", () => {
    expect(
      discover(`<section class="hero">
        <a href="/c/seasonal-gifts/876543.html">Seasonal Gifts</a>
        <a href="/our-partners/AB10.html">Our partners</a>
        <a href="/ss26-clothing/ss26-clothing.html">SS26 Clothing</a>
        <a href="/smart-light-35-off">Shop Smart Light 35% off</a>
      </section>`),
    ).toEqual([]);
  });

  it.each([
    "size-chart",
    "delivery-information",
    "store-locator",
    "care-instructions",
  ])("does not give %s a product identity from a shared wrapper", (slug) => {
    const auxiliary = `<a href="/${slug}.html">${slug.replaceAll("-", " ")}</a>`;
    const wrap = (links: string) => `<div data-product-id="4">${links}</div>`;
    expect(discover(wrap(auxiliary))).toEqual([]);
    expect(
      discover(
        wrap(
          auxiliary +
            `<a href="${firstProduct}" itemprop="url">Oak dining chair</a>`,
        ),
      ),
    ).toEqual([origin + firstProduct]);
  });

  it("prefers an explicitly marked product URL to other plausible links in a card", () => {
    expect(
      discover(`<div data-sku="54321">
      <a href="/other-dining-table.html">Other dining table</a>
      <a href="${firstProduct}" itemprop="url">Oak dining chair</a>
      <span class="price">$95</span>
      </div>`),
    ).toEqual([origin + firstProduct]);
  });

  it.each([
    "<span hidden>Oak dining chair</span>",
    '<span aria-hidden="true"><img alt="Oak dining chair"></span>',
    '<span style="display:none">Oak dining chair</span>',
    '<script type="application/json">"Oak dining chair"</script>',
    "<template>Oak dining chair</template>",
  ])("ignores hidden label evidence in %s", (source) => {
    expect(
      discover(`<a href="/oak-dining-chair/AX1234.html">${source}More</a>`),
    ).toEqual([]);
  });

  it("does not mistake savings amounts for product identifiers", () => {
    expect(
      discover(`<section class="hero">
      <a href="/save-100-with-membership">Save 100 With Membership</a>
      <a href="/summer-savings-200">Summer savings 200</a>
    </section>`),
    ).toEqual([]);
  });

  it("does not give an ordinary link the price and button from a nested product card", () => {
    expect(
      discover(`<li><a href="/find-local-events">Find local events</a>
      <div class="product-card"><span class="price">$10</span><button>Add to cart</button></div>
    </li>`),
    ).toEqual([]);
  });

  it("does not give every link in a card the identity of its named product", () => {
    expect(
      discover(`<article class="product-card" data-sku="12345">
      <a href="/designer-biography.html">Designer biography</a>
      <a href="${firstProduct}"><span itemprop="name">Oak Dining Chair</span></a>
      <span class="price">$95</span>
      </article>`),
    ).toEqual([origin + firstProduct]);
  });

  it("keeps contextual links within the homepage link limit", () => {
    const link = '<a href="/about">About</a>';
    const links = link.repeat(1_999);
    const product = card(firstProduct, "Oak Dining Chair");
    expect(discover(`<main>${links}${product}</main>`)).toEqual([
      `${origin}${firstProduct}`,
    ]);
    expect(discover(`<main>${links}${link}${product}</main>`)).toEqual([]);
  });
});
