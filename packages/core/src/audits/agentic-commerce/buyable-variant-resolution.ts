import type { Cheerio, CheerioAPI } from "cheerio";
import type { AnyNode } from "domhandler";
import { schemaText, declaredTypes } from "#core/schema-fields";
import { isObject } from "#core/json-utils";
import type { AuditMeta, AuditResult } from "#core/types";
import { Audit } from "#core/audit";
import { weightForGrade } from "#core/scorer";
import type { CheckContext, PageContext } from "#core/check-context";
import { allJsonLdNodes } from "#core/parser";
import {
  platformFingerprint,
  CommercePlatform,
} from "#core/gatherers/commerce";
import {
  AuditTier,
  CheckPriority,
  EvidenceGrade,
  EvidenceKey,
  FixEffort,
  PageType,
  ScoreDisplayMode,
} from "#core/types";

/**
 * A word that says a control chooses between variants: "size", "ringsize",
 * "colorway", "variante". Not "sizer" or "resize".
 */
const VARIANT_WORD =
  /colou?r|varia(?:nt|t|ci|zi)|(?<!re)size(?!r)|^(?:options?|styles?|widths?|lengths?)$/;
/** The same for a class, where "style", "width" and "length" are layout. */
const VARIANT_CLASS_WORD =
  /colou?r|varia(?:nt|t|ci|zi)|(?<!re)size(?!r)|^options?$/;
/** The name Shopify gives to a product option, whatever the option is. */
const PRODUCT_OPTION_NAME = /^options\[/i;
/**
 * Class tokens that only look like a variant: text and box styling, a mark for
 * the chosen option, and `options-select`, which Salesforce storefronts give to
 * paid extras such as gift boxes, engraving and care plans. Those are not
 * variants and have no identifier of their own.
 */
const STYLING_CLASS =
  /^(?:(?:[a-z]+:)*(?:font|text|bg|border)-(?:size|colou?r).*|colou?r-(?:primary|secondary|inherit|white|black|gr[ae]y).*|(?:[a-z]+:)*(?:[a-z]+--)?size-(?:\[.*|\d+|full|auto|xxs|xs|sm|md|lg|xl|xxl|small|medium|large)|Mui.*|options-select|select-?option|has-.*)$/i;
/** Words of controls that choose something other than a variant. */
const OTHER_CHOICE_WORD =
  /^(?:quantity|qty|country|currency|language|locale|zone|chart|guide|conversion|wishlist|sort|rating|filter|reviews?|autoship|delivery|shipping|wrap|hint)$/;
/** A picker of how many results a page lists. */
const PAGE_SIZE = /page[-_]?size/i;
/** Option text that stands for "nothing chosen yet", or for no choice at all. */
const PLACEHOLDER =
  /^(?:choose|select|pick|please|sele[cz]ion|selecc?ion|choisi|sélectionne|wähle|(?:scegli|elige|escoge|bitte|kies)\b|default title$|--|—|\s*$)/i;
/** Blocks about other products, the cart or samples, not this product. */
const OTHER_PRODUCT_BLOCK =
  '[class*="related" i], [class*="recommend" i]:not([class*="size-recommend" i]), [class*="cart-drawer" i], [class*="cart-item" i], [class*="cart-line" i], [class*="minicart" i], [class*="sample-picker" i]';
/** A class token for a whole product card, not for a part of one. */
const PRODUCT_CARD_TOKEN = /(?:^|[-_])product-(?:card|item|tile)$/i;
/** Attributes a storefront puts on each selectable variant. */
const VARIANT_ATTRIBUTES = [
  "data-variant-id",
  "data-option-value",
  "data-product-variant",
];
/** How many product pages are examined. */
const MAX_PAGES = 3;
/** How many missing-field findings a message names. */
const MAX_SHOWN = 5;

export const VariantSource = {
  Select: "select",
  DataAttribute: "data-attribute",
  PlatformJson: "platform-json",
} as const;

export type VariantSource = (typeof VariantSource)[keyof typeof VariantSource];

/** How the variants on a page were established, and how many there are. */
export interface VariantEvidence {
  count: number;
  source: VariantSource;
  detail: string;
}

/** The variant identifier schema.org accepts: sku, or any gtin flavour. */
function identifierOf(node: Record<string, unknown>): string | undefined {
  return (
    schemaText(node["sku"]) ??
    schemaText(node["gtin"]) ??
    schemaText(node["gtin13"]) ??
    schemaText(node["gtin12"]) ??
    schemaText(node["gtin8"]) ??
    schemaText(node["gtin14"]) ??
    schemaText(node["mpn"])
  );
}

/** The Offer nodes hanging directly off one product node. */
function offersOf(node: Record<string, unknown>): Record<string, unknown>[] {
  const raw = node["offers"];
  const list = Array.isArray(raw) ? raw : [raw];
  return list.filter(isObject);
}

/** Which of price, priceCurrency and availability this offer set is missing. */
function missingOfferFields(offers: Record<string, unknown>[]): string[] {
  if (offers.length === 0) return ["offers"];
  const plain =
    offers.find((offer) => !declaredTypes(offer).includes("AggregateOffer")) ??
    offers[0]!;
  const missing: string[] = [];
  if (schemaText(plain["price"]) === undefined) missing.push("offers.price");
  if (schemaText(plain["priceCurrency"]) === undefined)
    missing.push("offers.priceCurrency");
  if (schemaText(plain["availability"]) === undefined)
    missing.push("offers.availability");
  return missing;
}

/** The words of an attribute: "ringSize-1" gives "ring" and "size". */
function wordsOf(value: string): string[] {
  return value
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .replace(/\d+/g, " ")
    .split(/[^\p{L}]+/u);
}

/** Whether a `<select>` is named as a choice between variants. */
function choosesVariant(el: Cheerio<AnyNode>): boolean {
  const name = `${el.attr("name") ?? ""} ${el.attr("id") ?? ""}`;
  if (PRODUCT_OPTION_NAME.test(name)) return true;
  if (PAGE_SIZE.test(name)) return false;
  const names = wordsOf(name);
  if (names.some((word) => OTHER_CHOICE_WORD.test(word))) return false;
  if (names.some((word) => VARIANT_WORD.test(word))) return true;
  const classes = wordsOf(
    (el.attr("class") ?? "")
      .split(/\s+/)
      .filter((token) => !STYLING_CLASS.test(token))
      .join(" "),
  );
  // The name decides first: a size select can carry a "size-chart" class.
  return (
    !classes.some((word) => OTHER_CHOICE_WORD.test(word)) &&
    classes.some((word) => VARIANT_CLASS_WORD.test(word))
  );
}

/**
 * Whether a control belongs to another product, the cart or a sample. A single
 * card is not another product: a find-in-store dialog shows this one in a card.
 */
function isAboutAnotherProduct($: CheerioAPI, el: Cheerio<AnyNode>): boolean {
  if (/search-tile/i.test(el.attr("class") ?? "")) return true;
  const holdsNoTitle = (_: number, block: AnyNode) =>
    $(block).find("h1").length === 0;
  if (el.parents(OTHER_PRODUCT_BLOCK).filter(holdsNoTitle).length > 0)
    return true;
  return el
    .parents()
    .filter(holdsNoTitle)
    .toArray()
    .some((block) =>
      ($(block).attr("class") ?? "")
        .split(/\s+/)
        .some(
          (token) =>
            PRODUCT_CARD_TOKEN.test(token) &&
            $(`[class~="${token}"]`).length > 1,
        ),
    );
}

/**
 * Establish that this page presents variants at all, from the raw HTML.
 *
 * Three independent sources, strongest count wins: a variant `<select>` with at
 * least two real options, two or more values of a variant data attribute, or the storefront's
 * own variant JSON. Markup is never the source — the whole point is to compare
 * what a human is shown against what the markup resolves.
 */
export function detectVariants(page: PageContext): VariantEvidence | undefined {
  const $ = page.$;
  const found: VariantEvidence[] = [];

  $("select").each((_i, element) => {
    const el = $(element);
    if (!choosesVariant(el) || isAboutAnotherProduct($, el)) return;
    const name = `${el.attr("name") ?? ""} ${el.attr("id") ?? ""} ${el.attr("class") ?? ""}`;
    const options = el
      .find("option")
      .toArray()
      .filter((option) => {
        const value = $(option).attr("value") ?? "";
        const text = $(option).text().trim();
        return value !== "" && !PLACEHOLDER.test(text);
      });
    if (options.length >= 2) {
      found.push({
        count: options.length,
        source: VariantSource.Select,
        detail: `<select ${name.trim()}>`,
      });
    }
  });

  for (const attribute of VARIANT_ATTRIBUTES) {
    const values = $(`[${attribute}]`)
      .toArray()
      .filter((element) => !isAboutAnotherProduct($, $(element)))
      .map((element) => $(element).attr(attribute)?.trim() ?? "");
    // A label and its input can carry the same value: count each value once.
    // A bare or "true" attribute names no value, so each element counts.
    const isMark = (value: string) => value === "" || value === "true";
    const count =
      new Set(values.filter((value) => !isMark(value))).size || values.length;
    if (count >= 2)
      found.push({
        count,
        source: VariantSource.DataAttribute,
        detail: attribute,
      });
  }

  const platform = platformFingerprint(page);
  const html = page.fetchResult.body;
  if (platform === CommercePlatform.Shopify) {
    const match = /"variants"\s*:\s*\[(.*?)\]/s.exec(html);
    // Counting `"id"` occurrences rather than parsing: the block is a fragment
    // of a larger script, so it is not JSON on its own.
    const ids = match ? (match[1]!.match(/"id"\s*:/g) ?? []).length : 0;
    if (ids >= 2)
      found.push({
        count: ids,
        source: VariantSource.PlatformJson,
        detail: "Shopify variants[]",
      });
  }
  if (platform === CommercePlatform.Woocommerce) {
    const match = /data-product_variations=("|')(.*?)\1/s.exec(html);
    const ids = match ? (match[2]!.match(/variation_id/g) ?? []).length : 0;
    if (ids >= 2) {
      found.push({
        count: ids,
        source: VariantSource.PlatformJson,
        detail: "WooCommerce variations_form",
      });
    }
  }

  if (found.length === 0) return undefined;
  return found.reduce((best, candidate) =>
    candidate.count > best.count ? candidate : best,
  );
}

const EXPECTED =
  "Each variant a shopper can choose is addressable in the markup: a ProductGroup with productGroupID, variesBy and a hasVariant entry per variant carrying sku-or-gtin and its own price, currency and availability — or one Product node per variant with the same";

export class BuyableVariantResolutionAudit extends Audit {
  static override meta: AuditMeta = {
    id: "agentic-commerce/buyable-variant-resolution",
    category: "agentic-commerce",
    title: "Buyable Variant Resolution",
    failureTitle: "Buyable Variant Resolution",
    description:
      'Finds product pages that offer a shopper a size or colour choice but publish no per-variant purchasable identifier with its own price and availability, so an agent cannot turn "the blue one in medium" into a line item. Variants are established from the rendered HTML, then the structured data is required to resolve them.',
    scoreDisplayMode: ScoreDisplayMode.Ternary,
    tier: AuditTier.Scored,
    evidenceGrade: EvidenceGrade.B,
    weight: weightForGrade(EvidenceGrade.B, AuditTier.Scored),
    defaultPriority: CheckPriority.High,
    dossier:
      "docs/evidence/audits/agentic-commerce/buyable-variant-resolution.md",
    requires: [
      EvidenceKey.OriginReachable,
      EvidenceKey.UnblockedFetches,
      EvidenceKey.RenderedBody,
      EvidenceKey.SampleAdequate,
    ],
    applicablePageTypes: [PageType.Product],
    guidance: {
      impact:
        "The agentic-commerce feed models a catalogue variant-first: every sellable thing is a variant with its own id, price and availability. A page that shows five sizes and three colours but publishes one Offer — or an AggregateOffer with only lowPrice and highPrice — gives an agent no purchasable unit to name and no single price to quote. The row is dropped at feed validation, or the checkout session comes back with `invalid` on the line item.",
      fix: "Publish a ProductGroup carrying productGroupID and variesBy, with one hasVariant entry per buyable variant. Give every entry its own sku or gtin, its own offers.price, offers.priceCurrency and offers.availability, and the colour/size values named in variesBy. One Product node per variant, each with a unique identifier and a complete Offer, works equally well.",
      code: `{
  "@context": "https://schema.org",
  "@type": "ProductGroup",
  "name": "Merino Crew",
  "productGroupID": "MC-100",
  "variesBy": ["https://schema.org/color", "https://schema.org/size"],
  "hasVariant": [
    {
      "@type": "Product",
      "sku": "MC-100-BLU-M",
      "color": "Blue",
      "size": "M",
      "offers": {
        "@type": "Offer",
        "price": "79.00",
        "priceCurrency": "GBP",
        "availability": "https://schema.org/InStock"
      }
    }
  ]
}`,
      effort: FixEffort.Complex,
      docsUrl:
        "https://forkpoint.github.io/agent-lighthouse/audits/agentic-commerce/buyable-variant-resolution/",
      tags: ["product", "variants", "json-ld", "acp", "ecommerce"],
    },
  };

  audit(ctx: CheckContext): AuditResult {
    const productPages = ctx.pages.slice(0, MAX_PAGES);
    if (productPages.length === 0) {
      return this.notApplicable(
        "This scan reached no product page, so there is no variant surface to resolve.",
        EXPECTED,
        "No product page scanned",
      );
    }

    const failures: string[] = [];
    const warnings: string[] = [];
    const resolved: string[] = [];
    let pagesWithVariants = 0;

    for (const page of productPages) {
      const evidence = detectVariants(page);
      if (!evidence) continue;
      pagesWithVariants += 1;

      const nodes = allJsonLdNodes(page.structuredData ?? page.jsonLd).filter(
        isObject,
      );
      const groups = nodes.filter((node) =>
        declaredTypes(node).includes("ProductGroup"),
      );
      const products = nodes.filter((node) =>
        declaredTypes(node).includes("Product"),
      );
      const label = page.url;

      // Arm (a): a ProductGroup that resolves every variant it declares.
      let markupCount = 0;
      let groupOk = false;
      const groupProblems: string[] = [];

      for (const group of groups) {
        const variants = Array.isArray(group["hasVariant"])
          ? (group["hasVariant"] as unknown[]).filter(isObject)
          : [];
        markupCount = Math.max(markupCount, variants.length);
        const problems: string[] = [];
        if (schemaText(group["productGroupID"]) === undefined)
          problems.push("productGroupID");
        if (group["variesBy"] === undefined) problems.push("variesBy");
        if (variants.length === 0) problems.push("hasVariant");

        variants.forEach((variant, index) => {
          const name = identifierOf(variant) ?? `hasVariant[${index}]`;
          if (identifierOf(variant) === undefined)
            problems.push(`${name}: sku or gtin`);
          for (const missing of missingOfferFields(offersOf(variant))) {
            problems.push(`${name}: ${missing}`);
          }
        });

        if (problems.length === 0) groupOk = true;
        else groupProblems.push(...problems);
      }

      // Arm (b): one complete Product node per variant, uniquely identified.
      const identified = new Map<string, Record<string, unknown>>();
      for (const product of products) {
        const id = identifierOf(product);
        if (id === undefined) continue;
        if (missingOfferFields(offersOf(product)).length > 0) continue;
        identified.set(id, product);
      }
      const productsOk = identified.size >= 2;
      markupCount = Math.max(markupCount, identified.size);

      if (groupOk || productsOk) {
        resolved.push(
          `${label}: ${markupCount} variant(s) resolved (${groupOk ? "ProductGroup" : "per-variant Product nodes"})`,
        );
        if (markupCount !== evidence.count) {
          warnings.push(
            `${label} shows ${evidence.count} variant(s) (${evidence.detail}) but the markup resolves ${markupCount}, which is a partially generated ProductGroup`,
          );
        }
        continue;
      }

      // Nothing resolved. Say which of the two failures this page is.
      const allOffers = nodes.filter((node) =>
        declaredTypes(node).some(
          (t) => t === "Offer" || t === "AggregateOffer",
        ),
      );
      const aggregateOnly = allOffers.every((offer) =>
        declaredTypes(offer).includes("AggregateOffer"),
      );

      // A ProductGroup that exists but does not resolve gets the field-level
      // message: it is the actionable one, and it outranks the offer-shape arms
      // below, which describe a page carrying no variant markup at all.
      if (groupProblems.length > 0) {
        const shown = [...new Set(groupProblems)].slice(0, MAX_SHOWN);
        failures.push(
          `${label} shows ${evidence.count} variant(s) but its ProductGroup resolves none of them; missing ${shown.join(", ")}${new Set(groupProblems).size > shown.length ? ` (${new Set(groupProblems).size - shown.length} more)` : ""}`,
        );
      } else if (allOffers.length === 0) {
        failures.push(
          `${label} shows ${evidence.count} variant(s) and publishes no Offer at all`,
        );
      } else if (aggregateOnly && allOffers.length > 0) {
        const range = allOffers[0]!;
        failures.push(
          `${label} shows ${evidence.count} variant(s) (${evidence.detail}) but publishes only an AggregateOffer (${schemaText(range["lowPrice"]) ?? "?"}–${schemaText(range["highPrice"]) ?? "?"}), so no single price can be quoted for any of them`,
        );
      } else if (allOffers.length === 1) {
        failures.push(
          `${label} shows ${evidence.count} variant(s) (${evidence.detail}) but publishes exactly one Offer, so no variant is addressable`,
        );
      } else {
        failures.push(
          `${label} shows ${evidence.count} variant(s) and publishes ${allOffers.length} Offer(s), but only ${identified.size} node(s) carry both a unique identifier and a complete Offer`,
        );
      }
    }

    if (pagesWithVariants === 0) {
      return this.notApplicable(
        "No product page scanned presents a variant choice, so there is nothing to resolve. A single-variant product needs no ProductGroup.",
        EXPECTED,
        `${productPages.length} product page(s), none with a variant selector`,
      );
    }

    const details = {
      productPages: productPages.length,
      pagesWithVariants,
      pagesResolved: resolved.length,
      failures: failures.slice(0, MAX_SHOWN),
      warnings: warnings.slice(0, MAX_SHOWN),
      resolved: resolved.slice(0, MAX_SHOWN),
    };
    const found = `${pagesWithVariants} product page(s) with a variant choice; ${resolved.length} resolved, ${failures.length} unresolved.`;
    const displayValue = `${resolved.length}/${pagesWithVariants} variant surfaces resolved`;

    if (failures.length > 0) {
      return {
        ...this.fail(
          failures[0]!,
          EXPECTED,
          found,
          "Publish one addressable variant per choice, each with its own identifier, price, currency and availability.",
        ),
        displayValue,
        details,
      };
    }

    if (warnings.length > 0) {
      return {
        ...this.warn(
          warnings[0]!,
          EXPECTED,
          found,
          "Generate a hasVariant entry for every variant the page offers, not only for the ones in stock.",
        ),
        displayValue,
        details,
      };
    }

    return {
      ...this.pass(
        `Every variant choice on the product page(s) resolves to an addressable, priced unit.`,
        EXPECTED,
        found,
      ),
      displayValue,
      details,
    };
  }
}
