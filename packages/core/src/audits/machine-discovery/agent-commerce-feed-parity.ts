import { declaredTypes } from "#core/schema-fields";
import { firstObject, isObject } from "#core/json-utils";
import type { CheerioAPI } from "cheerio";
import type { AuditMeta, AuditResult } from "#core/types";
import { Audit } from "#core/audit";
import { weightForGrade } from "#core/scorer";
import type { CheckContext, DomPageContext } from "#core/check-context";
import { DomWorkLimitError } from "#core/dom-work";
import { parsePageContext } from "#core/page-context";
import { readerText } from "#core/dom-visibility";
import {
  CURRENCY_SYMBOLS,
  parseRenderedAmount,
  productRegion,
} from "#core/gatherers/commerce";

import { fetchSampledPageResult } from "#core/gatherers/sampled-pages";
import {
  classifyFetch,
  ExpectedKind,
  FetchClass,
} from "#core/gatherers/fetch-classify";
import { hasHttpResponse, missingResponseCause } from "#core/probe-evidence";
import { flattenJsonLd } from "#core/parser";
import { siteSitemapTree, sampleEntries } from "#core/gatherers/sitemap";
import { gtinCheckDigit } from "#core/audits/agentic-commerce/checkout-offer-field-mapping";
import { ISO_4217 } from "#core/gatherers/currency";
import {
  AuditTier,
  CheckPriority,
  EvidenceGrade,
  EvidenceKey,
  FixEffort,
  ScoreDisplayMode,
} from "#core/types";

/** How many sitemap URLs to open looking for product pages. */
const MAX_SAMPLE = 6;

const CAPS = { item_id: 100, brand: 70, description: 5_000 } as const;

const PRODUCT_TYPES = [
  "Product",
  "ProductGroup",
  "IndividualProduct",
  "ProductModel",
];

/** schema.org availability values that map onto the feed enum. */
const AVAILABILITY_MAP: Record<string, string> = {
  InStock: "in_stock",
  OutOfStock: "out_of_stock",
  PreOrder: "pre_order",
  BackOrder: "backorder",
};

/** The only three condition values Google maps to a feed condition. */
const CONDITIONS = new Set([
  "https://schema.org/NewCondition",
  "https://schema.org/RefurbishedCondition",
  "https://schema.org/UsedCondition",
]);

/** Currency-formatted numerals in the page copy. */
const PRICE_SYMBOLS = [...new Set(Object.values(CURRENCY_SYMBOLS).flat())]
  .sort((a, b) => b.length - a.length)
  .map((symbol) => symbol.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
const PRICE_MARKER = `(?:\\b(?:${[...ISO_4217].join("|")})\\b|${PRICE_SYMBOLS.join("|")})`;
const PRICE_PATTERN = new RegExp(
  `(${PRICE_MARKER})\\s*(\\d[\\d.,]*)|(\\d[\\d.,]*)\\s*(${PRICE_MARKER})`,
  "g",
);

/** Selects that expose sibling variants of the same product. */
const VARIANT_SELECT = /variant|option|size|colou?r|style|length|width/i;

const PAGE_FIELDS = [
  "item_id",
  "gtin",
  "brand",
  "description",
  "image",
  "offer",
  "price",
  "currency",
  "availability",
  "condition",
  "seller",
  "country_signal",
  "item_group_id",
  "price_parity",
  "offer_url",
] as const;

type Field = (typeof PAGE_FIELDS)[number];

const UNVERIFIED_FEED_FIELDS = [
  "submitted_feed",
  "seller_name",
  "target_countries",
  "store_country",
  "is_eligible_search",
  "is_eligible_checkout",
];

/**
 * A text value out of any shape schema.org allows for it: a string, a number,
 * an object with a `name`, or an array of those (the first usable entry wins).
 */
function text(value: unknown): string | undefined {
  if (typeof value === "string" && value.trim()) return value.trim();
  if (typeof value === "number") return String(value);
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = text(item);
      if (found) return found;
    }
    return undefined;
  }
  if (
    isObject(value) &&
    typeof value["name"] === "string" &&
    value["name"].trim()
  )
    return value["name"].trim();
  return undefined;
}

/**
 * The primary image URL: a string, an ImageObject's `url` or `contentUrl`, or
 * the first usable entry of an array of either. An ImageObject's `name` is a
 * caption, never the URL, so `text()` cannot be used here.
 */
function imageUrl(value: unknown): string | undefined {
  if (typeof value === "string") return value.trim() || undefined;
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = imageUrl(item);
      if (found) return found;
    }
    return undefined;
  }
  if (isObject(value))
    return imageUrl(value["url"]) ?? imageUrl(value["contentUrl"]);
  return undefined;
}

/** A JSON-LD price as a number: a number, or a plain decimal string. */
function decimal(raw: unknown): number | undefined {
  if (typeof raw === "number") return raw;
  if (typeof raw === "string" && /^\d+(\.\d+)?$/.test(raw.trim()))
    return Number(raw);
  return undefined;
}

/**
 * The price a feed row would carry. An AggregateOffer states a range
 * (`lowPrice`/`highPrice`) and no `price`, and a ProductGroup keeps the price
 * itself on each variant's Offer, so the read falls back in that order.
 */
function offerPrice(
  product: Record<string, unknown>,
  offer: Record<string, unknown>,
): unknown {
  if (offer["price"] !== undefined) return offer["price"];
  if (offer["lowPrice"] !== undefined) return offer["lowPrice"];
  const variants = product["hasVariant"];
  if (!Array.isArray(variants)) return undefined;
  for (const variant of variants) {
    if (!isObject(variant)) continue;
    const variantOffer = firstObject(variant["offers"] ?? variant["offer"]);
    if (variantOffer?.["price"] !== undefined) return variantOffer["price"];
  }
  return undefined;
}

/**
 * Every node on the page that defines an `@id`, keyed by it. A bare
 * `{ "@id": … }` is a reference, not a definition, so it never shadows the
 * node it points at.
 */
function idIndex(jsonLd: object[]): Map<string, Record<string, unknown>> {
  const out = new Map<string, Record<string, unknown>>();
  for (const node of flattenJsonLd(jsonLd)) {
    if (!isObject(node)) continue;
    const id = node["@id"];
    if (typeof id !== "string" || out.has(id)) continue;
    const defines = Object.keys(node).some(
      (key) => key !== "@id" && key !== "@context",
    );
    if (defines) out.set(id, node);
  }
  return out;
}

function unescapeHtml(value: string): string {
  return value
    .replace(/&(?:amp|#38);/gi, "&")
    .replace(/&(?:lt|#60);/gi, "<")
    .replace(/&(?:gt|#62);/gi, ">")
    .replace(/&(?:quot|#34);/gi, '"')
    .replace(/&(?:apos|#39);/gi, "'");
}

/** Numbers with matching currency markers in readable product copy. */
function renderedPrices($: CheerioAPI, currency: string): number[] {
  const region = productRegion($);
  const main = $("main").first();
  const root = (region.is("html, body") && main.length > 0 ? main : region)[0];
  if (!root) return [];
  const copy = readerText($, root);
  const out: number[] = [];
  for (const match of copy.matchAll(PRICE_PATTERN)) {
    const marker = match[1] ?? match[4];
    if (
      !marker ||
      (marker !== currency && !CURRENCY_SYMBOLS[currency]?.includes(marker))
    )
      continue;
    const parsed = parseRenderedAmount(match[2] ?? match[3] ?? "", currency);
    if (parsed !== undefined) out.push(parsed);
  }
  return out;
}

/** An ISO 3166-1 alpha-2 code out of any of the shapes a country signal takes. */
function alpha2(value: unknown): string | undefined {
  if (typeof value === "string") {
    const trimmed = value.trim().toUpperCase();
    return /^[A-Z]{2}$/.test(trimmed) ? trimmed : undefined;
  }
  const node = firstObject(value);
  if (!node) return undefined;
  return (
    alpha2(node["addressCountry"]) ??
    alpha2(node["identifier"]) ??
    alpha2(node["name"]) ??
    alpha2(firstObject(node["address"])?.["addressCountry"]) ??
    alpha2(firstObject(node["shippingDestination"])?.["addressCountry"])
  );
}

function countrySignal(
  product: Record<string, unknown>,
  offer: Record<string, unknown> | undefined,
): string | undefined {
  const candidates = [
    offer?.["eligibleRegion"],
    offer?.["areaServed"],
    offer?.["availableAtOrFrom"],
    offer?.["shippingDetails"],
    product["areaServed"],
  ];
  for (const candidate of candidates) {
    const code = alpha2(candidate);
    if (code) return code;
  }
  return undefined;
}

/** Does the page expose more than one variant of the same product? */
function hasSiblingVariants(
  $: CheerioAPI,
  product: Record<string, unknown>,
): boolean {
  const variants = product["hasVariant"];
  if (Array.isArray(variants) && variants.length > 1) return true;
  return $("select")
    .toArray()
    .some((el) => {
      const $el = $(el);
      const label = `${$el.attr("name") ?? ""} ${$el.attr("id") ?? ""}`;
      return VARIANT_SELECT.test(label) && $el.find("option").length > 1;
    });
}

function productNode(
  jsonLd: object[],
  meta: Record<string, string>,
): Record<string, unknown> | undefined {
  for (const node of flattenJsonLd(jsonLd)) {
    if (
      isObject(node) &&
      declaredTypes(node).some((type) => PRODUCT_TYPES.includes(type))
    )
      return node;
  }
  // og:type=product with no Product node is still a PDP, and its missing
  // structured data is exactly what this audit reports.
  return meta["og:type"]?.trim().toLowerCase() === "product" ? {} : undefined;
}

interface Candidate {
  url: string;
  $: CheerioAPI;
  product: Record<string, unknown>;
  /** Nodes on the page by `@id`, for resolving references such as offers.seller. */
  ids: Map<string, Record<string, unknown>>;
}

interface Assessment {
  missing: Map<Field, string>;
  invalid: Map<Field, string>;
  mismatched: Map<Field, string>;
  priceCompared: boolean;
}

const EXPECTED =
  "Sampled product landing pages expose usable product fields and use matching structured and visible prices where comparable.";

const FEED_LIMITS =
  "Submitted feed rows, targeting and eligibility remain unverified.";

const SAMPLE = `{
  "@type": "Product",
  "sku": "ARK-001",
  "brand": { "@type": "Brand", "name": "Alpine" },
  "description": "Plain text only — no markup, under 5000 characters.",
  "image": "https://example.com/img/ark-001.jpg",
  "itemCondition": "https://schema.org/NewCondition",
  "inProductGroupWithID": "ARK",
  "offers": {
    "@type": "Offer",
    "price": 29.99,
    "priceCurrency": "USD",
    "availability": "https://schema.org/InStock",
    "seller": { "@type": "Organization", "name": "Alpine Store" },
    "shippingDetails": {
      "@type": "OfferShippingDetails",
      "shippingDestination": { "@type": "DefinedRegion", "addressCountry": "US" }
    },
    "url": "https://example.com/products/alpine-resole-kit"
  }
}`;

export class AgentCommerceFeedParityAudit extends Audit {
  static override meta: AuditMeta = {
    id: "machine-discovery/agent-commerce-feed-parity",
    category: "machine-discovery",
    title: "Product landing-page feed fields",
    failureTitle: "Product landing-page field findings",
    description:
      "Reports selected landing-page product fields and compares structured and readable prices when comparable. Submitted feed fields remain unverified.",
    scoreDisplayMode: ScoreDisplayMode.Informative,
    weight: weightForGrade(EvidenceGrade.C, AuditTier.Informative),
    evidenceGrade: EvidenceGrade.C,
    tier: AuditTier.Informative,
    dossier:
      "docs/evidence/audits/machine-discovery/agent-commerce-feed-parity.md",
    requires: [
      EvidenceKey.OriginReachable,
      EvidenceKey.UnblockedFetches,
      EvidenceKey.RenderedBody,
      EvidenceKey.SampleAdequate,
    ],
    defaultPriority: CheckPriority.Low,
    guidance: {
      impact:
        "Google Merchant Center can use landing-page markup for automatic item updates. OpenAI and Google publish separate requirements for submitted feed rows.",
      fix: "Review the observed fields, reconcile comparable prices and verify the submitted feed in the merchant platform.",
      code: SAMPLE,
      effort: FixEffort.Moderate,
      docsUrl:
        "https://forkpoint.github.io/agent-lighthouse/audits/machine-discovery/agent-commerce-feed-parity/",
      tags: ["commerce", "product-feed", "structured-data", "sitemap"],
    },
  };

  async audit(ctx: CheckContext): Promise<AuditResult> {
    const { candidates, unread } = await this.collect(ctx);
    const unreadCount = `${unread.length} sampled sitemap URL(s) not read`;
    const unreadSummary =
      unread.length > 0
        ? ` ${unreadCount}: ${unread.slice(0, 3).join("; ")}${unread.length > 3 ? ` (${unread.length - 3} more)` : ""}.`
        : "";

    // Sample pages that were never read may be the product pages.
    if (candidates.length === 0 && unread.length > 0) {
      return {
        ...this.notApplicable(
          `No product page among the sitemap sample pages that were read.${unreadSummary}`,
          EXPECTED,
          unreadCount,
        ),
        details: { unreadSamplePages: unread.length },
      };
    }

    if (candidates.length === 0) {
      return this.notApplicable(
        "No product page in the sitemap sample.",
        EXPECTED,
        "No Product structured data on the sampled sitemap URLs",
      );
    }

    const observations: string[] = [];
    const missingPageFields = new Set<Field>();
    const invalidPageFields = new Set<Field>();
    const mismatchedPageFields = new Set<Field>();
    let affectedPages = 0;
    let comparablePricePages = 0;

    for (const candidate of candidates) {
      const assessment = this.assess(candidate);
      if (assessment.priceCompared) comparablePricePages++;

      const findings = [
        [assessment.missing, missingPageFields],
        [assessment.invalid, invalidPageFields],
        [assessment.mismatched, mismatchedPageFields],
      ] as const;
      if (findings.some(([fields]) => fields.size > 0)) affectedPages++;
      for (const [fields, aggregate] of findings) {
        for (const [field, observation] of fields) {
          aggregate.add(field);
          observations.push(`${candidate.url}: ${observation}`);
        }
      }
    }

    const uncomparablePricePages = candidates.length - comparablePricePages;
    const priceSummary =
      uncomparablePricePages > 0
        ? `Readable price comparison unavailable on ${uncomparablePricePages} product page(s).`
        : "Readable prices compared on all sampled product pages.";
    const found = `${candidates.length} product page(s) sampled. ${priceSummary} ${FEED_LIMITS}${unread.length > 0 ? ` ${unreadCount}.` : ""}`;
    const details = {
      missingPageFields: PAGE_FIELDS.filter((field) =>
        missingPageFields.has(field),
      ),
      invalidPageFields: PAGE_FIELDS.filter((field) =>
        invalidPageFields.has(field),
      ),
      mismatchedPageFields: PAGE_FIELDS.filter((field) =>
        mismatchedPageFields.has(field),
      ),
      unverifiedFeedFields: UNVERIFIED_FEED_FIELDS,
      comparablePricePages,
      uncomparablePricePages,
      unreadSamplePages: unread.length,
    };

    if (observations.length > 0) {
      const shown = observations.slice(0, 5).join("; ");
      const more =
        observations.length > 5 ? ` (${observations.length - 5} more)` : "";
      return {
        ...this.warn(
          `${affectedPages} of ${candidates.length} sampled product page(s) had landing-page field findings: ${shown}${more}. ${FEED_LIMITS}${unreadSummary}`,
          EXPECTED,
          found,
          CheckPriority.Low,
        ),
        details,
      };
    }

    return {
      ...this.pass(
        `No landing-page field issues were found in the checks that could be evaluated. ${FEED_LIMITS}${unreadSummary}`,
        EXPECTED,
        found,
      ),
      details,
    };
  }

  /** Open a deterministic sitemap sample and keep the product pages. */
  private async collect(
    ctx: CheckContext,
  ): Promise<{ candidates: Candidate[]; unread: string[] }> {
    const tree = await siteSitemapTree(ctx);
    const scanned = new Map<string, DomPageContext>();
    for (const page of ctx.pages) scanned.set(page.url, page);

    const out: Candidate[] = [];
    const unread: string[] = [];
    for (const entry of sampleEntries(tree.entries, MAX_SAMPLE)) {
      let page = scanned.get(entry.loc);
      if (!page) {
        const result = await fetchSampledPageResult(ctx, entry.loc);
        if (!hasHttpResponse(result)) {
          unread.push(`${entry.loc} ${missingResponseCause(result)}`);
          continue;
        }
        const outcome = classifyFetch(result, ExpectedKind.Html);
        if (outcome === FetchClass.Blocked || outcome === FetchClass.Error) {
          unread.push(`${entry.loc} could not be read (HTTP ${result.status})`);
          continue;
        }
        if (outcome !== FetchClass.Ok) continue;
        try {
          page = parsePageContext(entry.loc, result.body);
        } catch (error) {
          if (!(error instanceof DomWorkLimitError)) throw error;
          unread.push(
            `${entry.loc} could not be read within the HTML parsing limits`,
          );
          continue;
        }
      }
      const blocks = page.structuredData ?? page.jsonLd;
      const product = productNode(blocks, page.meta);
      if (product)
        out.push({ url: page.url, $: page.$, product, ids: idIndex(blocks) });
    }
    return { candidates: out, unread };
  }

  private assess({ url, $, product, ids }: Candidate): Assessment {
    const missing = new Map<Field, string>();
    const invalid = new Map<Field, string>();
    const mismatched = new Map<Field, string>();
    let priceCompared = false;

    const itemId =
      text(product["sku"]) ??
      text(product["mpn"]) ??
      text(product["productID"]);
    if (!itemId) {
      missing.set("item_id", "no sku, mpn or productID in the product markup");
    } else if (itemId.length > CAPS.item_id) {
      invalid.set(
        "item_id",
        `item_id source is ${itemId.length} characters, over the ${CAPS.item_id}-character cap`,
      );
    }

    const gtinKey = ["gtin", "gtin8", "gtin12", "gtin13", "gtin14"].find(
      (key) => text(product[key]),
    );
    if (gtinKey) {
      const gtin = text(product[gtinKey])!.replace(/[\s-]/g, "");
      if (!/^\d{8}$|^\d{12,14}$/.test(gtin)) {
        invalid.set(
          "gtin",
          `${gtinKey} "${gtin}" is not 8, 12, 13 or 14 digits with no separators`,
        );
      } else if (Number(gtin[gtin.length - 1]) !== gtinCheckDigit(gtin)) {
        invalid.set("gtin", `${gtinKey} "${gtin}" has the wrong check digit`);
      }
    }

    const brand = text(product["brand"]);
    if (!brand) {
      missing.set("brand", "no brand name in the product markup");
    } else if (brand.length > CAPS.brand) {
      invalid.set("brand", `brand is over the ${CAPS.brand}-character cap`);
    }

    const description = text(product["description"]);
    if (!description) {
      missing.set("description", "no description in the product markup");
    } else {
      const plain = unescapeHtml(description);
      if (/<\/?[a-z][^>]*>/i.test(plain)) {
        invalid.set(
          "description",
          "the description carries HTML tags after unescaping",
        );
      } else if (plain.length > CAPS.description) {
        invalid.set(
          "description",
          `the description is ${plain.length} characters, over the ${CAPS.description}-character cap`,
        );
      }
    }

    const image = imageUrl(product["image"]);
    if (!image) {
      missing.set("image", "no image URL in the product markup");
    } else if (!/^https:\/\//i.test(image) || !URL.canParse(image)) {
      invalid.set("image", `image ${image} is not an absolute HTTPS URL`);
    }

    const offers = product["offers"] ?? product["offer"];
    const offer = firstObject(offers);
    const variants = hasSiblingVariants($, product);
    if (!offer) {
      missing.set("offer", "no Offer on the Product");
    } else {
      const rawPrice = offerPrice(product, offer);
      const price = decimal(rawPrice);
      if (rawPrice === undefined) {
        missing.set(
          "price",
          "the Offer carries no price, no lowPrice and no variant Offer price",
        );
      } else if (price === undefined || !Number.isFinite(price) || price <= 0) {
        invalid.set(
          "price",
          `price ${JSON.stringify(rawPrice)} is not a positive decimal`,
        );
      }

      const currency = text(offer["priceCurrency"])?.toUpperCase();
      if (!currency) {
        missing.set("currency", "the Offer carries no priceCurrency");
      } else if (!ISO_4217.has(currency)) {
        invalid.set(
          "currency",
          `priceCurrency "${currency}" is not an active ISO 4217 code`,
        );
      }

      const availability = text(offer["availability"]);
      if (!availability) {
        missing.set("availability", "the Offer carries no availability");
      } else {
        const enumName = availability.split("/").pop() ?? "";
        if (!/^https?:\/\/schema\.org\//i.test(availability)) {
          invalid.set(
            "availability",
            `availability "${availability}" is a bare token, rather than a schema.org availability URL`,
          );
        } else if (!Object.hasOwn(AVAILABILITY_MAP, enumName)) {
          invalid.set(
            "availability",
            `availability "${availability}" maps to no feed enum value checked here`,
          );
        }
      }

      const sellerRef = firstObject(offer["seller"]);
      const rawSellerId = sellerRef?.["@id"];
      const sellerId =
        typeof rawSellerId === "string" ? rawSellerId : undefined;
      const sellerNode =
        sellerId && !text(sellerRef?.["name"]) ? ids.get(sellerId) : sellerRef;
      const seller = text(sellerNode?.["name"] ?? offer["seller"]);
      if (!seller) {
        if (sellerId && !sellerNode) {
          invalid.set(
            "seller",
            `offers.seller points at @id ${sellerId}, which no node on the page defines`,
          );
        } else {
          missing.set("seller", "no offers.seller.name in the offer markup");
        }
      }

      // A fallback range or variant price cannot be aligned to one displayed offer.
      if (
        offer["price"] !== undefined &&
        (!Array.isArray(offers) || offers.length === 1) &&
        !variants &&
        price !== undefined &&
        Number.isFinite(price) &&
        price > 0 &&
        currency &&
        ISO_4217.has(currency)
      ) {
        const rendered = renderedPrices($, currency);
        priceCompared = rendered.length > 0;
        if (
          priceCompared &&
          !rendered.some((value) => Math.abs(value - price) < 0.005)
        ) {
          mismatched.set(
            "price_parity",
            `the JSON-LD price ${price} does not match the readable product-region prices (${rendered.slice(0, 3).join(", ")})`,
          );
        }
      }

      const offerUrl = text(offer["url"]) ?? text(product["url"]);
      const canonicalHref = $('link[rel="canonical"]').attr("href");
      if (offerUrl && canonicalHref) {
        try {
          if (
            new URL(canonicalHref, url).href !== new URL(offerUrl, url).href
          ) {
            mismatched.set(
              "offer_url",
              `the offer url ${offerUrl} is not the page canonical ${canonicalHref}`,
            );
          }
        } catch {
          invalid.set(
            "offer_url",
            `the offer url ${offerUrl} or the page canonical ${canonicalHref} could not be parsed`,
          );
        }
      }
    }

    if (!countrySignal(product, offer)) {
      missing.set(
        "country_signal",
        "no target country signal in the product or offer markup",
      );
    }

    const condition =
      text(product["itemCondition"]) ?? text(offer?.["itemCondition"]);
    if (!condition) {
      missing.set(
        "condition",
        "no itemCondition in the product or offer markup",
      );
    } else if (!CONDITIONS.has(condition.replace(/^http:/, "https:"))) {
      invalid.set(
        "condition",
        `itemCondition "${condition}" is outside the three schema.org condition URLs Google maps to a feed condition`,
      );
    }

    if (
      variants &&
      !text(product["inProductGroupWithID"]) &&
      !text(product["productGroupID"]) &&
      !text(product["isVariantOf"])
    ) {
      missing.set(
        "item_group_id",
        "no inProductGroupWithID, productGroupID or isVariantOf to derive an item_group_id for the sibling variants",
      );
    }

    return { missing, invalid, mismatched, priceCompared };
  }
}
