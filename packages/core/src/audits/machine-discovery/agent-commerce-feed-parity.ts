import { declaredTypes } from "#core/schema-fields";
import { firstObject, isObject } from "#core/json-utils";
// Graduated from proposal 2026-08-22 (Plan 5, Task 22).
// Evidence dossier: docs/evidence/audits/machine-discovery/agent-commerce-feed-parity.md
//
// Deliberately overlaps agentic-commerce/checkout-offer-field-mapping: that
// audit judges the offer graph of one scanned product page, this one samples up
// to 6 product pages out of the sitemap and reports a per-field pass rate plus
// a separate agent-commerce gap for the fields Google's rich-result validator
// never asks for. Both dossiers state the split.
import type { CheerioAPI } from "cheerio";
import type { AuditMeta, AuditResult } from "#core/types";
import { Audit } from "#core/audit";
import { weightForGrade } from "#core/scorer";
import type { CheckContext, PageContext } from "#core/check-context";
import { readerText } from "#core/dom-visibility";
import { parseAmount, productRegion } from "#core/gatherers/commerce";

import { fetchSampledPageResult } from "#core/gatherers/sampled-pages";
import { hasHttpResponse, missingResponseCause } from "#core/probe-evidence";
import {
  parseHtml,
  extractJsonLd,
  extractMetaTags,
  flattenJsonLd,
} from "#core/parser";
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
const PRICE_PATTERN =
  /(?:[$€£¥₹]|\b(?:USD|EUR|GBP|JPY|CAD|AUD|CHF|SEK|PLN|BGN)\b)\s*(\d[\d.,]*)|(\d[\d.,]*)\s*(?:[$€£¥₹]|\b(?:USD|EUR|GBP|JPY|CAD|AUD|CHF|SEK|PLN|BGN)\b)/g;

/** Selects that expose sibling variants of the same product. */
const VARIANT_SELECT = /variant|option|size|colou?r|style|length|width/i;

const FEED_FIELDS = [
  "item_id",
  "brand",
  "description",
  "image",
  "price",
  "currency",
  "availability",
  "condition",
  "seller",
  "target_country",
  "item_group_id",
  "price_parity",
  "offer_url",
] as const;

type Field = (typeof FEED_FIELDS)[number];

/** The fields OpenAI's feed requires that Google's rich-result test never asks for. */
const AGENT_COMMERCE_ONLY: Field[] = [
  "brand",
  "seller",
  "target_country",
  "description",
  "image",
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

/** Currency-formatted numbers from readable copy around the product. */
function renderedPrices($: CheerioAPI): number[] {
  const region = productRegion($);
  const main = $("main").first();
  const root = (region.is("html, body") && main.length > 0 ? main : region)[0];
  if (!root) return [];
  const copy = readerText($, root);
  const out: number[] = [];
  for (const match of copy.matchAll(PRICE_PATTERN)) {
    const parsed = parseAmount(match[1] ?? match[2] ?? "");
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
  defects: string[];
  fields: Map<Field, boolean>;
}

const EXPECTED =
  "Sampled product landing pages expose the audited product fields and use matching structured and visible prices when both can be read.";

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
    failureTitle: "Product landing-page feed field defects",
    description:
      "Checks selected page-side product fields against the Google Merchant Center and OpenAI feed specifications and compares structured and readable product prices when both are available.",
    scoreDisplayMode: ScoreDisplayMode.Ternary,
    weight: weightForGrade(EvidenceGrade.A, AuditTier.Scored),
    evidenceGrade: EvidenceGrade.A,
    tier: AuditTier.Scored,
    dossier:
      "docs/evidence/audits/machine-discovery/agent-commerce-feed-parity.md",
    requires: [
      EvidenceKey.OriginReachable,
      EvidenceKey.UnblockedFetches,
      EvidenceKey.RenderedBody,
      EvidenceKey.SampleAdequate,
    ],
    defaultPriority: CheckPriority.High,
    guidance: {
      impact:
        "Google Merchant Center can use landing-page markup for automatic item updates. OpenAI and Google publish separate requirements for submitted feed rows.",
      fix: "Correct the flagged product data on the landing page. Keep visible and structured prices consistent and verify eligibility and submitted feed fields in the relevant merchant platform.",
      code: SAMPLE,
      effort: FixEffort.Moderate,
      docsUrl:
        "https://forkpoint.github.io/agent-lighthouse/audits/machine-discovery/agent-commerce-feed-parity/",
      tags: ["commerce", "product-feed", "structured-data", "sitemap"],
    },
  };

  async audit(ctx: CheckContext): Promise<AuditResult> {
    const { candidates, unread } = await this.collect(ctx);

    // Sample pages that were never read may be the product pages.
    if (candidates.length === 0 && unread.length > 0) {
      return this.notApplicable(
        `No product page among the sitemap sample pages that were read; ${unread.length} were not read: ${unread.slice(0, 3).join("; ")}${unread.length > 3 ? ` (${unread.length - 3} more)` : ""}.`,
        EXPECTED,
        `${unread.length} sampled sitemap URL(s) not read`,
      );
    }

    if (candidates.length === 0) {
      return this.notApplicable(
        "No product page in the sitemap sample: nothing here maps onto a product feed row.",
        EXPECTED,
        "No Product structured data on the sampled sitemap URLs",
      );
    }

    const defects: string[] = [];
    const tally = new Map<Field, { pass: number; total: number }>();
    const brokenPages = new Set<string>();

    for (const candidate of candidates) {
      const assessment = this.assess(candidate);

      // The media type is the authority; the extension is only a hint.
      for (const [field, ok] of assessment.fields) {
        const entry = tally.get(field) ?? { pass: 0, total: 0 };
        entry.total += 1;
        if (ok) entry.pass += 1;
        tally.set(field, entry);
      }
      for (const defect of assessment.defects)
        defects.push(`${candidate.url}: ${defect}`);
      if (assessment.defects.length > 0) brokenPages.add(candidate.url);
    }

    const rate = (fields: Field[]) => {
      let pass = 0;
      let total = 0;
      for (const field of fields) {
        const entry = tally.get(field);
        if (!entry) continue;
        pass += entry.pass;
        total += entry.total;
      }
      return { pass, total, share: total === 0 ? 1 : pass / total };
    };

    const overall = rate([...tally.keys()]);
    const gap = rate(AGENT_COMMERCE_ONLY);
    const found = `${candidates.length} product page(s) sampled; field pass rate ${overall.pass}/${overall.total} (${Math.round(overall.share * 100)}%); agent-commerce gap ${gap.pass}/${gap.total} (${Math.round(gap.share * 100)}%); ${defects.length} defect(s)`;

    if (defects.length > 0) {
      const shown = defects.slice(0, 5).join("; ");
      const more = defects.length > 5 ? ` (${defects.length - 5} more)` : "";
      return this.fail(
        `${brokenPages.size} of ${candidates.length} sampled product page(s) had defects in the audited landing-page signals: ${shown}${more}.`,
        EXPECTED,
        found,
        CheckPriority.High,
      );
    }

    return this.pass(
      `All ${candidates.length} sampled product page(s) passed the landing-page checks that could be evaluated.`,
      EXPECTED,
      found,
    );
  }

  /** Up to 20 sitemap URLs, opened, keeping the ones that are product pages. */
  private async collect(
    ctx: CheckContext,
  ): Promise<{ candidates: Candidate[]; unread: string[] }> {
    const tree = await siteSitemapTree(ctx);
    const scanned = new Map<string, PageContext>();
    for (const page of ctx.pages) scanned.set(page.url, page);

    const out: Candidate[] = [];
    const unread: string[] = [];
    for (const entry of sampleEntries(tree.entries, MAX_SAMPLE)) {
      const page = scanned.get(entry.loc);
      if (page) {
        const blocks = page.structuredData ?? page.jsonLd;
        const product = productNode(blocks, page.meta);
        if (product)
          out.push({ url: page.url, $: page.$, product, ids: idIndex(blocks) });
        continue;
      }
      const result = await fetchSampledPageResult(ctx, entry.loc);
      if (!hasHttpResponse(result)) {
        unread.push(`${entry.loc} ${missingResponseCause(result)}`);
        continue;
      }
      if (result.status !== 200) continue;
      const $ = parseHtml(result.body);
      const blocks = extractJsonLd($);
      const product = productNode(blocks, extractMetaTags($));
      if (product)
        out.push({ url: entry.loc, $, product, ids: idIndex(blocks) });
    }
    return { candidates: out, unread };
  }

  private assess({ url, $, product, ids }: Candidate): Assessment {
    const defects: string[] = [];
    const fields = new Map<Field, boolean>();
    const mark = (field: Field, ok: boolean, defect?: string) => {
      fields.set(field, ok);
      if (!ok && defect) defects.push(defect);
    };

    // ── identity ────────────────────────────────────────────────
    const itemId =
      text(product["sku"]) ??
      text(product["mpn"]) ??
      text(product["productID"]);
    mark(
      "item_id",
      Boolean(itemId) && itemId!.length <= CAPS.item_id,
      itemId
        ? `item_id source is ${itemId.length} characters, over the ${CAPS.item_id}-character cap`
        : "no sku, mpn or productID to use as a stable item_id",
    );

    const gtinKey = ["gtin", "gtin8", "gtin12", "gtin13", "gtin14"].find(
      (key) => text(product[key]),
    );
    if (gtinKey) {
      const gtin = text(product[gtinKey])!.replace(/[\s-]/g, "");
      if (!/^\d{8}$|^\d{12,14}$/.test(gtin)) {
        defects.push(
          `${gtinKey} "${gtin}" is not 8, 12, 13 or 14 digits with no separators`,
        );
      } else if (Number(gtin[gtin.length - 1]) !== gtinCheckDigit(gtin)) {
        defects.push(`${gtinKey} "${gtin}" has the wrong check digit`);
      }
    }

    // ── copy ────────────────────────────────────────────────────
    const brand = text(product["brand"]);
    mark(
      "brand",
      Boolean(brand) && brand!.length <= CAPS.brand,
      brand
        ? `brand is over the ${CAPS.brand}-character cap`
        : "no brand name, which the OpenAI feed requires",
    );

    const description = text(product["description"]);
    const plain = description ? unescapeHtml(description) : "";
    const markup = /<\/?[a-z][^>]*>/i.test(plain);
    mark(
      "description",
      Boolean(description) && !markup && plain.length <= CAPS.description,
      !description
        ? "no description"
        : markup
          ? "the description carries HTML tags after unescaping; the OpenAI feed takes plain text only"
          : `the description is ${plain.length} characters, over the ${CAPS.description}-character cap`,
    );

    // ── image ───────────────────────────────────────────────────
    const image = imageUrl(product["image"]);
    mark(
      "image",
      image !== undefined && /^https:\/\//i.test(image) && URL.canParse(image),
      image ? `image ${image} is not an absolute HTTPS URL` : "no image",
    );

    // ── offer ───────────────────────────────────────────────────
    const offer = firstObject(product["offers"] ?? product["offer"]);
    if (!offer) {
      defects.push(
        "no Offer on the Product, so there is no price, availability or seller to send",
      );
      mark("price", false);
      mark("availability", false);
    } else {
      const rawPrice = offerPrice(product, offer);
      const price = decimal(rawPrice);
      mark(
        "price",
        price !== undefined && price > 0,
        rawPrice === undefined
          ? "the Offer carries no price, no lowPrice and no variant Offer price"
          : `price ${JSON.stringify(rawPrice)} is not a positive decimal`,
      );

      const currency = text(offer["priceCurrency"])?.toUpperCase() ?? "";
      mark(
        "currency",
        ISO_4217.has(currency),
        `priceCurrency "${currency}" is not an active ISO 4217 code`,
      );

      const availability = text(offer["availability"]);
      const enumName = availability?.split("/").pop() ?? "";
      const mapped = AVAILABILITY_MAP[enumName];
      const availabilityOk =
        Boolean(availability) &&
        /^https?:\/\/schema\.org\//i.test(availability!) &&
        Boolean(mapped);
      mark(
        "availability",
        availabilityOk,
        !availability
          ? "the Offer carries no availability"
          : !/^https?:\/\/schema\.org\//i.test(availability)
            ? `availability "${availability}" is a bare token, not the https://schema.org/${enumName || "InStock"} URL that extractors read`
            : `availability "${availability}" maps to no feed enum value`,
      );

      // A seller written as `{ "@id": … }` names the store elsewhere in the
      // graph. Resolve it; a reference to a node the page never defines is
      // still no seller_name, and the message says which reference dangles.
      const sellerRef = firstObject(offer["seller"]);
      const rawSellerId = sellerRef?.["@id"];
      const sellerId =
        typeof rawSellerId === "string" ? rawSellerId : undefined;
      const sellerNode =
        sellerId && !text(sellerRef!["name"]) ? ids.get(sellerId) : sellerRef;
      const seller = text(sellerNode?.["name"] ?? offer["seller"]);
      mark(
        "seller",
        Boolean(seller),
        sellerId && !sellerNode
          ? `offers.seller points at @id ${sellerId}, which no node on the page defines, so there is no seller_name to send`
          : "no offers.seller.name to send as seller_name",
      );

      const country = countrySignal(product, offer);
      mark(
        "target_country",
        Boolean(country),
        "no target country signal: none of offers.eligibleRegion, areaServed, availableAtOrFrom.address.addressCountry or shippingDetails.shippingDestination.addressCountry resolves to an ISO 3166-1 alpha-2 code",
      );

      // ── price parity ──────────────────────────────────────────
      const rendered = renderedPrices($);
      if (price !== undefined && rendered.length > 0) {
        const match = rendered.some((value) => Math.abs(value - price) < 0.005);
        mark(
          "price_parity",
          match,
          `the JSON-LD price ${price} does not match the readable product-region prices (${rendered.slice(0, 3).join(", ")})`,
        );
      }

      // ── offer url vs canonical ────────────────────────────────
      const offerUrl = text(offer["url"]) ?? text(product["url"]);
      const canonicalHref = $('link[rel="canonical"]').attr("href");
      if (offerUrl && canonicalHref) {
        let same = false;
        try {
          same =
            new URL(canonicalHref, url).toString() ===
            new URL(offerUrl, url).toString();
        } catch {
          same = false;
        }
        mark(
          "offer_url",
          same,
          `the offer url ${offerUrl} is not the page canonical ${canonicalHref}, so the feed row and the indexed page are two different URLs`,
        );
      }
    }

    // ── condition ───────────────────────────────────────────────
    const condition =
      text(product["itemCondition"]) ??
      text(firstObject(product["offers"])?.["itemCondition"]);
    mark(
      "condition",
      Boolean(condition) &&
        CONDITIONS.has(condition!.replace(/^http:/, "https:")),
      condition
        ? `itemCondition "${condition}" is not one of the three schema.org condition URLs Google maps to a feed condition`
        : "no itemCondition, so the feed condition cannot be determined",
    );

    // ── variants ────────────────────────────────────────────────
    if (hasSiblingVariants($, product)) {
      const group =
        text(product["inProductGroupWithID"]) ??
        text(product["productGroupID"]) ??
        text(product["isVariantOf"]);
      mark(
        "item_group_id",
        Boolean(group),
        "the page exposes sibling variants but carries none of inProductGroupWithID, productGroupID or isVariantOf, so the feed has no item_group_id",
      );
    }

    return { defects, fields };
  }
}
