import { isObject, trimmedString } from "#core/json-utils";
import { declaredTypes } from "#core/schema-fields";
import {
  INLINE_TAGS,
  hiddenFromReaders,
  isElement,
  readerHidingMarker,
  readerText,
} from "#core/dom-visibility";
import { OVERLAY_SELECTOR } from "#core/page-chrome";
import type { Cheerio, CheerioAPI } from "cheerio";
import { isText, type Element } from "domhandler";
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
  ARS: ["$", "AR$"],
  CLP: ["$", "CLP$"],
  COP: ["$", "COL$"],
  UYU: ["$", "$U"],
  SGD: ["$", "S$"],
  HKD: ["$", "HK$"],
  NZD: ["$", "NZ$"],
  TWD: ["$", "NT$"],
};

/** Elements whose text is a former price rather than the price being charged. */
const STRUCK_SELECTOR =
  'del, s, strike, .was-price, .compare-at, [class*="strikethrough"], [class*="compare-at"]';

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

/** Elements a storefront marks as a price. */
const PRICE_ELEMENT = '[itemprop="price"], [data-price], [class*="price" i]';

/** Currencies written with three decimals, where "1.250" is not 1250. */
const THREE_DECIMALS = new Set([
  "BHD",
  "IQD",
  "JOD",
  "KWD",
  "LYD",
  "OMR",
  "TND",
]);

/** Items that carry offers of their own on a page about another product. */
const NOT_THE_PRODUCT = new Set([
  "SoftwareApplication",
  "MobileApplication",
  "WebApplication",
  "MemberProgram",
]);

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
 * Parse an amount as a shopper reads it. A price has no third decimal in most
 * currencies, so a lone separator before three digits groups thousands:
 * "€ 1.299" is 1299. Markup is different, there "." is always the decimal
 * point, so `parseAmount` keeps reading "49.990" as 49.99.
 */
export function parseRenderedAmount(
  raw: string,
  currency: string,
): number | undefined {
  const amount = /\d[\d.,]*\d|\d/.exec(raw.replace(/[\s'’]/g, ""))?.[0];
  if (amount === undefined) return undefined;
  if (
    /^[1-9]\d{0,2}\.\d{3}$/.test(amount) &&
    !THREE_DECIMALS.has(currency.toUpperCase())
  )
    return Number(amount.replace(".", ""));
  return parseAmount(amount);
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
  const priced = $(PRICE_ELEMENT).first();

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
 * What the region says to a reader: no scripts, no hidden elements, no
 * overlays such as a bag or restock dialog.
 */
export function regionReaderText(
  $: CheerioAPI,
  region: Cheerio<Element>,
  drop = "",
): string {
  const copy = region.clone();
  copy.find([OVERLAY_SELECTOR, drop].filter(Boolean).join(", ")).remove();
  return copy
    .toArray()
    .map((el) => flatten(readerText($, el)))
    .join(" ");
}

/** Marks a block boundary while the text is read. */
const BLOCK_MARK = "¶";

/**
 * What the region says, one sentence or block at a time, so that a word in one
 * block is not read as part of the next. `skip` leaves elements out.
 */
export function regionStatements(
  $: CheerioAPI,
  region: Cheerio<Element>,
  skip: (el: Element) => boolean,
): string[] {
  const copy = region.clone();
  copy.find("*").each((_, el) => {
    if (!isElement(el)) return;
    if (skip(el)) $(el).replaceWith(BLOCK_MARK);
    else if (!INLINE_TAGS.has(el.tagName))
      $(el).prepend(BLOCK_MARK).append(BLOCK_MARK);
  });
  return regionReaderText($, copy)
    .split(/¶|(?<=[.!?])\s+/)
    .map((statement) => statement.trim())
    .filter((statement) => statement !== "");
}

/** The region's text without former prices. */
export function livePriceText($: CheerioAPI, region: Cheerio<Element>): string {
  return regionReaderText($, region, STRUCK_SELECTOR);
}

/** An amount next to `currency`, on either side: "$49.00" and "49,00 €". */
function amountPattern(currency: string): RegExp {
  const code = currency.toUpperCase();
  const symbols = [...(CURRENCY_SYMBOLS[code] ?? []), code]
    .map((symbol) => symbol.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
    .join("|");
  // A space belongs to the amount only as a thousands separator, so that
  // "£1.299 24 months" does not read as one number.
  const amount =
    "(?:\\d{1,3}(?:[ '’]\\d{3})+(?:[.,]\\d{1,2})?(?!\\d)|\\d[\\d.,]*)";
  return new RegExp(
    `(?:${symbols})\\s*${amount}|(?<![\\d.,])${amount}\\s*(?:${symbols})`,
    "g",
  );
}

/** Every amount in a piece of text that reads as a price in `currency`. */
export function amountsInText(text: string, currency: string): number[] {
  return [...flatten(text).matchAll(amountPattern(currency))].flatMap(
    (match) => parseRenderedAmount(match[0], currency) ?? [],
  );
}

/** Two digits in an element of their own: the cents of "$49" "99". */
const CENTS = /^\d{2}$/;
/** A whole amount at the end of the text, with or without grouped thousands. */
const WHOLE_AMOUNT = /(?:^|[^\d.,])(?:\d+|\d{1,3}(?:[.,]\d{3})+)$/;

/**
 * The live text of a price element. Cents in their own element are joined to
 * the amount before them; any other two numbers in separate elements are kept
 * apart, so that a price does not run into "30% off" or "4 payments".
 */
function priceText($: CheerioAPI, price: Element): string {
  let text = "";
  const walk = (el: Element): void => {
    for (const child of el.children) {
      if (isText(child)) {
        const part = flatten(child.data);
        const before = text.trimEnd();
        if (el !== price && CENTS.test(part) && WHOLE_AMOUNT.test(before)) {
          const decimal = /\.\d{3}$/.test(before) ? "," : ".";
          text = `${before}${decimal}${part}`;
        } else if (/\d$/.test(before) && /^\d/.test(part)) {
          text = `${before} | ${child.data}`;
        } else {
          text += child.data;
        }
      } else if (
        isElement(child) &&
        !$(child).is(`${STRUCK_SELECTOR}, ${OVERLAY_SELECTOR}`) &&
        !readerHidingMarker($(child), child.tagName)
      ) {
        walk(child);
      }
    }
  };
  walk(price);
  return text;
}

/**
 * The live amounts in elements marked as a price. An amount in other text can
 * be a shipping threshold or a gift offer, so it cannot show that the page
 * charges something else. Each element is read whole, because themes put the
 * symbol and the digits in separate elements.
 */
export function markedPrices(
  $: CheerioAPI,
  region: Cheerio<Element>,
  currency: string,
): number[] {
  return $(PRICE_ELEMENT, region)
    .add(region.filter(PRICE_ELEMENT))
    .toArray()
    .filter(
      (el) =>
        $(el).closest(`${STRUCK_SELECTOR}, ${OVERLAY_SELECTOR}`).length === 0 &&
        !hiddenFromReaders($, el),
    )
    .flatMap((el) => amountsInText(priceText($, el), currency));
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
  const pattern = amountPattern(currency);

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
          const value = parseRenderedAmount(match[0], currency);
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

/** schema.org priceType values that name a former or suggested price. */
const FORMER_PRICE = /(?:ListPrice|StrikethroughPrice|RegularPrice|MSRP|SRP)$/i;

/** The price in an offer's priceSpecification, which Google reads as `price`. */
function specifiedPrice(
  offer: Record<string, unknown>,
): Record<string, unknown> | undefined {
  const specs = offer["priceSpecification"];
  return (Array.isArray(specs) ? specs : [specs])
    .filter(isObject)
    .find(
      (spec) =>
        asNumber(spec["price"]) !== undefined &&
        spec["validForMemberTier"] === undefined &&
        !FORMER_PRICE.test(trimmedString(spec["priceType"]) ?? ""),
    );
}

/**
 * Every Offer or AggregateOffer the page's JSON-LD declares, except those of
 * an app or a membership the page also describes.
 */
export function offerNodes(jsonLd: object[]): OfferInfo[] {
  const out: OfferInfo[] = [];
  const nodes = allJsonLdNodes(jsonLd);
  const isApp = (node: Record<string, unknown>): boolean =>
    declaredTypes(node).some((type) => NOT_THE_PRODUCT.has(type));
  // An app is the product when the page describes no other one.
  const otherProduct = nodes
    .filter(isObject)
    .some((node) => declaredTypes(node).includes("Product") && !isApp(node));
  const foreign = new Set<unknown>(
    otherProduct
      ? nodes
          .filter(isObject)
          .filter(isApp)
          .flatMap((node) => node["offers"])
      : [],
  );

  for (const node of nodes) {
    if (foreign.has(node)) continue;
    if (typeof node !== "object" || node === null) continue;
    const record = node as Record<string, unknown>;
    const type = record["@type"];
    const types = (Array.isArray(type) ? type : [type]).filter(
      (t): t is string => typeof t === "string",
    );
    if (!types.some((t) => t === "Offer" || t === "AggregateOffer")) continue;

    const info: OfferInfo = {};
    const spec = specifiedPrice(record);
    const price = asNumber(record["price"]) ?? asNumber(spec?.["price"]);
    if (price !== undefined) info.price = price;
    const currency =
      trimmedString(record["priceCurrency"]) ??
      trimmedString(spec?.["priceCurrency"]);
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
