import { trimmedString } from "#core/json-utils";
import type { Cheerio, CheerioAPI } from "cheerio";
import type { Element } from "domhandler";
import { allJsonLdNodes } from "#core/parser";
import type { PageContext } from "#core/check-context";

/**
 * The commerce reading the agentic-commerce audits share.
 *
 * Three audits ask the same page the same questions — where is the product
 * region, what prices does the raw HTML actually show, what does the JSON-LD
 * claim, and what platform is this. Written once so a price found by one audit
 * is the same price another audit compares against.
 */

/** Symbols that stand for a currency in rendered text. */
/** Symbols each ISO 4217 code is rendered with. Shared: the offer-truth audit
 * reads it to tell a rendered symbol that cannot be the declared currency. */
export const CURRENCY_SYMBOLS: Record<string, string[]> = {
  USD: ["$", "US$"],
  EUR: ["€"],
  GBP: ["£"],
  JPY: ["¥"],
  CNY: ["¥", "CN¥"],
  CHF: ["CHF"],
  CAD: ["$", "CA$", "C$"],
  AUD: ["$", "A$"],
  SEK: ["kr"],
  NOK: ["kr"],
  DKK: ["kr"],
  PLN: ["zł"],
  BGN: ["лв"],
  INR: ["₹"],
  BRL: ["R$"],
  MXN: ["$", "MX$"],
};

/** Elements whose text is a former price rather than the price being charged. */
const STRUCK_SELECTOR =
  'del, s, strike, .was-price, .compare-at, [class*="strikethrough"], [class*="compare-at"]';

/** Phrases that say a product cannot be bought right now. */
export const OUT_OF_STOCK_PHRASES =
  /(sold\s*out|out of stock|notify me when|back in stock|currently unavailable|no longer available)/i;

export interface PriceCandidate {
  /** The parsed amount. */
  value: number;
  /** The text the amount was read from, trimmed. */
  text: string;
  /** True when the amount sits inside a strikethrough or compare-at element. */
  struck: boolean;
}

export interface OfferInfo {
  price?: number;
  priceCurrency?: string;
  availability?: string;
  priceValidUntil?: string;
  sku?: string;
  gtin?: string;
  url?: string;
  id?: string;
  /** `AggregateOffer` carrying only a range rather than a price. */
  aggregateRange?: { low?: number; high?: number };
}

export const CommercePlatform = {
  Shopify: "shopify",
  Woocommerce: "woocommerce",
  Bigcommerce: "bigcommerce",
  Magento: "magento",
} as const;

export type CommercePlatform =
  (typeof CommercePlatform)[keyof typeof CommercePlatform];

/** Collapse whitespace, including the non-breaking space a price often carries. */
function flatten(text: string): string {
  return text.replace(/[  \s]+/g, " ").trim();
}

/**
 * Parse a rendered amount into a number.
 *
 * Handles both separator conventions: when a string carries both `.` and `,`,
 * whichever comes last is the decimal separator. When it carries only one, a
 * group of exactly three digits after it means it is a thousands separator.
 */
export function parseAmount(raw: string): number | undefined {
  const text = raw.replace(/[  \s]/g, "");
  const digits = /[\d.,]+/.exec(text);
  if (!digits) return undefined;
  let body = digits[0];

  const lastDot = body.lastIndexOf(".");
  const lastComma = body.lastIndexOf(",");
  if (lastDot !== -1 && lastComma !== -1) {
    const decimal = lastDot > lastComma ? "." : ",";
    const thousands = decimal === "." ? "," : ".";
    body = body.split(thousands).join("");
    if (decimal === ",") body = body.replace(",", ".");
  } else if (lastComma !== -1) {
    body = /,\d{3}(\D|$)/.test(`${body} `)
      ? body.split(",").join("")
      : body.replace(",", ".");
  } else if (lastDot !== -1) {
    const after = body.length - lastDot - 1;
    if (after === 3 && body.split(".").length > 2)
      body = body.split(".").join("");
  }

  const value = Number.parseFloat(body);
  return Number.isFinite(value) ? value : undefined;
}

/**
 * The region of the page that is about the product being sold.
 *
 * The nearest ancestor holding both the `<h1>` and the first price-bearing
 * node, so a related-products carousel further down the page cannot supply a
 * price the audit then compares against. Falls back to `<main>`, then `<body>`.
 */
export function productRegion($: CheerioAPI): Cheerio<Element> {
  const heading = $("h1").first();
  const priced = $(
    '[itemprop="price"], [data-price], [class*="price" i]',
  ).first();

  if (heading.length > 0 && priced.length > 0) {
    const ancestors = new Set(heading.parents().toArray());
    for (const node of [priced[0]!, ...priced.parents().toArray()]) {
      if (ancestors.has(node)) return $(node);
    }
  }

  const main = $("main").first();
  if (main.length > 0) return main;
  return $("body");
}

/**
 * Every amount in `region` that reads as a price in `currency`.
 *
 * Anchored on the currency: a bare number is a quantity, a weight or a review
 * count far more often than it is a price, and matching those would make the
 * comparison meaningless.
 */
export function priceCandidates(
  $: CheerioAPI,
  region: Cheerio<Element>,
  currency: string,
): PriceCandidate[] {
  const code = currency.toUpperCase();
  const symbols = [...(CURRENCY_SYMBOLS[code] ?? []), code];
  const escaped = symbols.map((symbol) =>
    symbol.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
  );
  // Either side: "$49.00" and "49,00 €" are both prices.
  const pattern = new RegExp(
    `(?:${escaped.join("|")})\\s*\\d[\\d.,\\u00a0\\u202f ]*|\\d[\\d.,\\u00a0\\u202f ]*\\s*(?:${escaped.join("|")})`,
    "g",
  );

  const struck = new Set(
    $(STRUCK_SELECTOR, region)
      .toArray()
      .flatMap((el) => [el, ...$(el).find("*").toArray()]),
  );
  const out: PriceCandidate[] = [];

  const visit = (el: Element, inStruck: boolean): void => {
    const nowStruck = inStruck || struck.has(el);
    for (const child of el.children) {
      // `type` is domelementtype's string enum, installed twice; compare its value.
      // oxlint-disable-next-line typescript/no-unsafe-enum-comparison
      if (child.type === "tag") {
        visit(child, nowStruck);
        // Same as above.
        // oxlint-disable-next-line typescript/no-unsafe-enum-comparison
      } else if (child.type === "text") {
        const text = flatten(child.data ?? "");
        for (const match of text.matchAll(pattern)) {
          const value = parseAmount(match[0]);
          if (value !== undefined)
            out.push({ value, text: match[0].trim(), struck: nowStruck });
        }
      }
    }
  };

  for (const el of region.toArray()) visit(el, false);
  return out;
}

function asNumber(value: unknown): number | undefined {
  if (typeof value === "number")
    return Number.isFinite(value) ? value : undefined;
  if (typeof value === "string") return parseAmount(value);
  return undefined;
}

/** Every Offer or AggregateOffer the page's JSON-LD declares. */
export function offerNodes(jsonLd: object[]): OfferInfo[] {
  const out: OfferInfo[] = [];

  for (const node of allJsonLdNodes(jsonLd)) {
    if (typeof node !== "object" || node === null) continue;
    const record = node as Record<string, unknown>;
    const type = record["@type"];
    const types = (Array.isArray(type) ? type : [type]).filter(
      (t): t is string => typeof t === "string",
    );
    if (!types.some((t) => t === "Offer" || t === "AggregateOffer")) continue;

    const info: OfferInfo = {};
    const price = asNumber(record["price"]);
    if (price !== undefined) info.price = price;
    const currency = trimmedString(record["priceCurrency"]);
    if (currency !== undefined) info.priceCurrency = currency;
    const availability = trimmedString(record["availability"]);
    if (availability !== undefined) info.availability = availability;
    const until = trimmedString(record["priceValidUntil"]);
    if (until !== undefined) info.priceValidUntil = until;
    const sku = trimmedString(record["sku"]);
    if (sku !== undefined) info.sku = sku;
    const gtin =
      trimmedString(record["gtin"]) ??
      trimmedString(record["gtin13"]) ??
      trimmedString(record["gtin12"]) ??
      trimmedString(record["gtin8"]) ??
      trimmedString(record["gtin14"]);
    if (gtin !== undefined) info.gtin = gtin;
    const url = trimmedString(record["url"]);
    if (url !== undefined) info.url = url;
    const id = trimmedString(record["@id"]);
    if (id !== undefined) info.id = id;

    if (types.includes("AggregateOffer")) {
      const low = asNumber(record["lowPrice"]);
      const high = asNumber(record["highPrice"]);
      if (low !== undefined || high !== undefined) {
        info.aggregateRange = {
          ...(low !== undefined ? { low } : {}),
          ...(high !== undefined ? { high } : {}),
        };
      }
    }

    out.push(info);
  }

  return out;
}

/** Which storefront platform served this page, judged by headers and markup? */
export function platformFingerprint(
  page: PageContext,
): CommercePlatform | undefined {
  const headers = page.fetchResult.headers;
  if (
    headers["x-shopid"] !== undefined ||
    headers["x-shopify-stage"] !== undefined
  )
    return CommercePlatform.Shopify;

  const html = page.fetchResult.body;
  // The scripts a Shopify theme runs settle it, also on a store that moved to
  // Shopify and kept an old Salesforce Commerce Cloud asset URL in its content.
  if (/Shopify\.theme|window\.ShopifyAnalytics/.test(html))
    return CommercePlatform.Shopify;
  // The reverse move leaves a Shopify or Magento asset URL behind. Salesforce
  // Commerce Cloud has no entry here, so that store is unfingerprinted.
  if (/\/on\/demandware\.(?:static|store)\//.test(html)) return undefined;
  if (/cdn\.shopify\.com/.test(html)) return CommercePlatform.Shopify;
  if (
    /wp-content\/plugins\/woocommerce|woocommerce-page|variations_form/.test(
      html,
    )
  )
    return CommercePlatform.Woocommerce;
  if (/cdn11\.bigcommerce\.com|bigcommerce\.com\/s-/.test(html))
    return CommercePlatform.Bigcommerce;
  if (/\/static\/version\d+\/frontend\/|Magento_|mage\/cookies/.test(html))
    return CommercePlatform.Magento;
  return undefined;
}
