import type { Cheerio, CheerioAPI } from "cheerio";
import type { Element } from "domhandler";
import { schemaText, declaredTypes } from "#core/schema-fields";
import { isObject } from "#core/json-utils";
import type { AuditMeta, AuditResult } from "#core/types";
import { Audit } from "#core/audit";
import { weightForGrade } from "#core/scorer";
import type { CheckContext } from "#core/check-context";
import { hiddenFromReaders } from "#core/dom-visibility";
import { allJsonLdNodes, PRODUCT_CARD_SELECTOR } from "#core/parser";
import {
  CURRENCY_SYMBOLS,
  amountsInText,
  livePriceText,
  markedPrices,
  offerNodes,
  priceCandidates,
  productRegion,
  regionReaderText,
  regionStatements,
  type PriceCandidate,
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
import { scanNow } from "#core/scan-environment";

/** How many product pages are examined. */
const MAX_PAGES = 3;
/** How far a rendered price may sit from the declared one. */
const TOLERANCE = 0.01;
/** How many findings a detail list carries. */
const MAX_SHOWN = 8;

/** schema.org availability values that mean "you can buy this now". */
const IN_STOCK =
  /(^|\/)(InStock|InStoreOnly|OnlineOnly|LimitedAvailability|PreOrder|PreSale)$/i;
/** schema.org availability values that mean "you cannot". */
const NOT_IN_STOCK = /(^|\/)(OutOfStock|SoldOut|Discontinued|BackOrder)$/i;
/** Prose that says the item is buyable. Narrower than the add-to-cart phrasing:
 * a disabled add-to-cart button is still an add-to-cart button. "Not in stock",
 * "0 left in stock" and "notify me when back in stock" say the opposite. */
const SAYS_IN_STOCK =
  /(?<!\b(?:not|no longer|isn['’]t|aren['’]t|when|once|if|notify)\b.{0,60})(?<!\b(?:0(?: left)?|back)\s+)(?<!^left\s+)\bin stock\b|\bavailable now\b/i;
/** Services whose availability says nothing about the item itself. */
const ABOUT_A_SERVICE =
  /\b(?:pick-?\s?up|collect(?:ion)?|deliver(?:y|ed)|shipping|stores?|gift (?:box|wrap(?:ping)?)|engraving)\b/i;
/** Prose that says the item is sold out. A question ("Size sold out?"), a
 * restock service ("Notify me when available") and a label on one option
 * ("Variant sold out", "Your selection is no longer available") do not say
 * so. */
const SAYS_SOLD_OUT =
  /(?<!\bvariant\s)(?<!\bselection is\s)\b(?:sold\s*out|out of stock|currently unavailable|no longer available)\b(?!\s*\?)/i;
/** The control a shopper presses to buy. */
const BUY_CONTROL = /(add to (cart|bag|basket)|buy now|add-to-cart)/i;
/** Controls that choose a size or colour before the buy button is enabled. */
const OPTION_CONTROL =
  'select, input[type="radio"], [role="radio"], [role="listbox"], button, a, li';
/** A class token that names an option, such as `size-selector` or `swatch`. */
const OPTION_TOKEN =
  /(?:^|[-_])(?:swatch(?:es)?|variations?|variants?|sizes?|attribute|selectable)(?:$|[-_])/i;
/** Utility classes that set a dimension: `size-6`, `size-full`, `font-size-2`. */
const DIMENSION_TOKEN = /(?:^|[-_:])size-(?:\[|\d|full|auto|px)/i;
/** Pickers a buy button does not wait for. */
const NO_OPTION =
  /quantity|qty|country|currency|language|locale|region|\bsort|store/i;
/** Help beside the options, and button styles named "variant". */
const NO_OPTION_TOKEN = /guide|chart|btn|button/i;
/** Labels of single options, whose stock text is about that option only. */
const OPTION_LABEL = 'option, label, [role="option"], [role="radio"]';
/** Elements that are one option when a class says so. */
const OPTION_ITEM = "button, a, li";
/** Utility classes that hide a block: Bootstrap, Foundation, Tailwind. */
const HIDING_TOKEN = /^(?:hide|hidden|is-hidden|d-none|display-none)$/i;
/** Tokens that show such a block again, at some width or in some state. */
const SHOWING_TOKEN =
  /^(?:show|open|active|visible|(?:sm|md|lg|xl|xxl|2xl):(?!hidden$).*|d-(?:sm|md|lg|xl|xxl)-(?!none$).*)$/i;
/**
 * Shopify themes print a sold-out badge in every price block and let the
 * stylesheet show it only when the block itself is marked as sold out.
 */
const SOLD_OUT_BADGE = ".price__badge-sold-out";
const SOLD_OUT_BLOCK = ".price--sold-out";
/** A condition before the stock phrase: "in the event an item is sold out". */
const CONDITIONAL_SOLD_OUT =
  /\b(?:if|when|once|unless|should|in (?:the event|case))\b.*\b(?:sold\s*out|out of stock|currently unavailable|no longer available)\b/i;
/** What shoppers write about other orders says nothing about this offer. */
const SHOPPER_REVIEWS =
  '[itemprop="review"], [itemprop="reviewBody"], [class*="review" i], [class*="bvseo" i], [class*="testimonial" i]';

/** A rail of other products inside the region. */
const OTHER_PRODUCTS = `[class*="related" i], [class*="recommend" i], ${PRODUCT_CARD_SELECTOR}`;
const OTHER_PRODUCTS_HEADING =
  /you may also|also (?:like|bought|viewed)|related products|recommended|similar (?:items|products)|complete the look/i;
/** How a disabled button says that a choice is missing. */
const ASKS_FOR_CHOICE = /\b(?:select|choose|selections?)\b/i;
/** A date with no time of day. */
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
/** From UTC midnight to the end of that day in the last time zone. */
const DAY_EVERYWHERE_MS = 36 * 60 * 60 * 1000;

/** When a priceValidUntil ends. A bare date includes the whole day. */
function endOf(until: string): number {
  const time = new Date(until).getTime();
  return DATE_ONLY.test(until.trim()) ? time + DAY_EVERYWHERE_MS : time;
}

/** Whether two amounts are the same price, within the tolerance. */
function samePrice(rendered: number, declared: number): boolean {
  return Math.abs(rendered - declared) <= Math.abs(declared) * TOLERANCE;
}

/** Whether the element's own classes hide it until a script shows it. */
function hiddenByClass(el: Cheerio<Element>): boolean {
  const tokens = (el.attr("class") ?? "").split(/\s+/);
  return (
    tokens.some((token) => HIDING_TOKEN.test(token)) &&
    !tokens.some((token) => SHOWING_TOKEN.test(token))
  );
}

/** Whether a statement says the item is sold out, not what happens if it is. */
function saysItIsSoldOut(statement: string): boolean {
  return SAYS_SOLD_OUT.test(statement) && !CONDITIONAL_SOLD_OUT.test(statement);
}

/** The attributes that name a control. */
function namesOf(el: Cheerio<Element>): string {
  return `${el.attr("name") ?? ""} ${el.attr("id") ?? ""} ${el.attr("class") ?? ""} ${el.attr("aria-label") ?? ""}`;
}

/** Whether an element's classes name an option such as a size or colour. */
function namesOption(el: Cheerio<Element>): boolean {
  return (el.attr("class") ?? "")
    .split(/\s+/)
    .some(
      (token) =>
        OPTION_TOKEN.test(token) &&
        !DIMENSION_TOKEN.test(token) &&
        !NO_OPTION_TOKEN.test(token.replace(/^size-btn$|^size-button$/i, "")),
    );
}

/** Whether an element is one option of a list, by its own or a parent's class. */
function isOption($: CheerioAPI, element: Element): boolean {
  const el = $(element);
  if (!el.is(OPTION_ITEM) || BUY_CONTROL.test(`${el.text()} ${namesOf(el)}`))
    return false;
  return (
    namesOption(el) ||
    el
      .parents()
      .toArray()
      .slice(0, 4)
      .some(
        (parent) => $(parent).find("h1").length === 0 && namesOption($(parent)),
      )
  );
}

/** Whether the region offers a size, colour or other choice. */
function offersChoice($: CheerioAPI, region: Cheerio<Element>): boolean {
  // A message a theme shows until the shopper picks an option.
  if ($('[class*="not-selected"]', region).length > 0) return true;
  return $(OPTION_CONTROL, region)
    .toArray()
    .some((element) => {
      const el = $(element);
      return el.is(OPTION_ITEM)
        ? isOption($, element)
        : !NO_OPTION.test(namesOf(el));
    });
}

/** Whether a control belongs to a rail of other products. */
function sellsAnotherProduct($: CheerioAPI, element: Element): boolean {
  const el = $(element);
  if (
    el.parents(OTHER_PRODUCTS).filter((_, p) => $(p).find("h1").length === 0)
      .length > 0
  )
    return true;
  const section = el.closest("section, div:has(> h2), div:has(> h3)");
  return (
    section.find("h1").length === 0 &&
    OTHER_PRODUCTS_HEADING.test(section.find("h2, h3").first().text())
  );
}

/** Whether a control cannot be pressed. */
function isDisabled(el: Cheerio<Element>): boolean {
  return (
    el.attr("disabled") !== undefined || el.attr("aria-disabled") === "true"
  );
}

/** Currency tokens rendered next to a number, anywhere in `text`. */
export function renderedCurrencies(text: string): string[] {
  const symbols = [...new Set(Object.values(CURRENCY_SYMBOLS).flat())];
  const escaped = symbols.map((symbol) =>
    symbol.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
  );
  const codes = Object.keys(CURRENCY_SYMBOLS);
  const alternatives = [...escaped, ...codes].join("|");
  const pattern = new RegExp(
    `(?:${alternatives})(?=\\s*\\d)|(?<=\\d[\\d.,\\u00a0\\u202f ]{0,12})(?:${alternatives})`,
    "g",
  );
  return [...new Set((text.match(pattern) ?? []).map((token) => token.trim()))];
}

/** Symbols that several currencies share. */
const SHARED_SYMBOLS = new Set(["$", "£", "¥", "kr"]);

/** Can this rendered token stand for this ISO code? A shared symbol can when
 * the code's own symbols are not known here. */
function tokenMatchesCurrency(token: string, code: string): boolean {
  const upper = code.toUpperCase();
  if (token.toUpperCase() === upper) return true;
  const known = CURRENCY_SYMBOLS[upper];
  return known === undefined
    ? SHARED_SYMBOLS.has(token)
    : known.includes(token);
}

/** The prices this page renders, split into charged and struck-through. */
function splitCandidates(candidates: PriceCandidate[]): {
  live: number[];
  struck: number[];
} {
  return {
    live: candidates
      .filter((candidate) => !candidate.struck)
      .map((candidate) => candidate.value),
    struck: candidates
      .filter((candidate) => candidate.struck)
      .map((candidate) => candidate.value),
  };
}

/** What one Product node says about its offers. */
interface DescribedProduct {
  /** The SKUs its offers name, or else its own. Empty when it names none. */
  skus: Set<string>;
  /** What else tells one item from another: gtin, mpn, name, colour, size. */
  traits: Map<string, string>;
  /** Each offer as "price availability", in one spelling. */
  offers: Set<string>;
}

/** "59.00" and "https://schema.org/InStock" read the same as "59" and "InStock". */
function offerFingerprint(offer: Record<string, unknown>): string {
  const price = schemaText(offer["price"]);
  const amount = Number(price);
  const availability = schemaText(offer["availability"]);
  return `${price === undefined || Number.isNaN(amount) ? (price ?? "?") : amount} ${availability?.replace(/^https?:\/\/schema\.org\//i, "") ?? "?"}`;
}

/** Whether no member of `a` is in `b`. */
function disjoint(a: Set<string>, b: Set<string>): boolean {
  return ![...a].some((member) => b.has(member));
}

/** Properties that identify an item or the option it is. */
const TRAITS = [
  "gtin",
  "gtin8",
  "gtin12",
  "gtin13",
  "gtin14",
  "mpn",
  "color",
  "size",
  "material",
  "pattern",
  "name",
];

/** The traits one Product node states, in lower case. */
function traitsOf(node: Record<string, unknown>): Map<string, string> {
  return new Map(
    TRAITS.flatMap((key): [string, string][] => {
      const value = schemaText(node[key])?.trim().toLowerCase();
      return value ? [[key, value]] : [];
    }),
  );
}

/**
 * Whether two nodes state different values for one trait. A name that contains
 * the other is the same item with a brand or shop suffix.
 */
function traitsDiffer(a: DescribedProduct, b: DescribedProduct): boolean {
  return [...a.traits].some(([key, value]) => {
    const other = b.traits.get(key);
    if (other === undefined || other === value) return false;
    return key !== "name" || !(value.includes(other) || other.includes(value));
  });
}

/**
 * Whether two nodes say different things about one item. Nodes that name
 * different SKUs are different items on a shared URL. When SKUs do not decide,
 * a different gtin, mpn, name, colour or size does. Otherwise they contradict
 * each other when no offer appears in both.
 */
function contradicts(a: DescribedProduct, b: DescribedProduct): boolean {
  if (a.skus.size > 0 && b.skus.size > 0) {
    if (disjoint(a.skus, b.skus)) return false;
  } else if (traitsDiffer(a, b)) {
    return false;
  }
  return disjoint(a.offers, b.offers);
}

/** The offers of one node that give one SKU two different descriptions. */
function sameSkuConflict(
  offers: Record<string, unknown>[],
): string[] | undefined {
  const bySku = new Map<string, Set<string>>();
  for (const offer of offers) {
    const sku = schemaText(offer["sku"]);
    if (sku === undefined) continue;
    bySku.set(sku, (bySku.get(sku) ?? new Set()).add(offerFingerprint(offer)));
  }
  const conflict = [...bySku.values()].find((prints) => prints.size > 1);
  return conflict && [...conflict];
}

/**
 * Products described twice in ways that disagree: two Product nodes sharing a
 * url or @id, or two offers for one SKU inside a node. Several offers inside
 * one node are otherwise its sizes or colours, not a contradiction. An
 * AggregateOffer gives a price range, which no single offer can contradict.
 */
export function duplicateConflicts(nodes: Record<string, unknown>[]): string[] {
  const byKey = new Map<string, DescribedProduct[]>();
  const conflicts = new Map<string, string[]>();

  for (const node of nodes) {
    if (!declaredTypes(node).includes("Product")) continue;
    const key = schemaText(node["url"]) ?? schemaText(node["@id"]);
    if (key === undefined) continue;
    const offers = (
      Array.isArray(node["offers"]) ? node["offers"] : [node["offers"]]
    )
      .filter(isObject)
      .filter((offer) => !declaredTypes(offer).includes("AggregateOffer"));
    if (offers.length === 0) continue;

    const repeated = sameSkuConflict(offers);
    if (repeated && !conflicts.has(key)) conflicts.set(key, repeated);

    const offerSkus = offers.flatMap((offer) => schemaText(offer["sku"]) ?? []);
    const described: DescribedProduct = {
      skus: new Set(
        offerSkus.length > 0
          ? offerSkus
          : [schemaText(node["sku"])].filter((sku) => sku !== undefined),
      ),
      traits: traitsOf(node),
      offers: new Set(offers.map(offerFingerprint)),
    };
    const earlier = byKey.get(key) ?? [];
    const other = earlier.find((product) => contradicts(product, described));
    if (other && !conflicts.has(key)) {
      conflicts.set(
        key,
        [other, described].map((product) => [...product.offers].join(", ")),
      );
    }
    byKey.set(key, [...earlier, described]);
  }

  return [...conflicts].map(
    ([key, sides]) => `${key} is described twice, as ${sides.join(" and ")}`,
  );
}

const EXPECTED =
  "The price, currency, availability and offer window in the markup say the same thing the page says";

export class OfferTruthConsistencyAudit extends Audit {
  static override meta: AuditMeta = {
    id: "agentic-commerce/offer-truth-consistency",
    category: "agentic-commerce",
    title: "Offer Truth Consistency",
    failureTitle: "Offer Truth Consistency",
    description:
      "Reconciles the Offer in a product page’s structured data against what the same page actually renders: the price, the currency, whether the item can be bought, whether the offer window has closed, and whether two Product nodes describing the same URL disagree. Every rule is a value comparison, not a presence check, and extraction is confined to the product region so a related-products carousel cannot fire it.",
    scoreDisplayMode: ScoreDisplayMode.Ternary,
    tier: AuditTier.Scored,
    evidenceGrade: EvidenceGrade.B,
    weight: weightForGrade(EvidenceGrade.B, AuditTier.Scored),
    defaultPriority: CheckPriority.High,
    dossier: "docs/evidence/audits/agentic-commerce/offer-truth-consistency.md",
    requires: [
      EvidenceKey.OriginReachable,
      EvidenceKey.UnblockedFetches,
      EvidenceKey.RenderedBody,
      EvidenceKey.SampleAdequate,
    ],
    applicablePageTypes: [PageType.Product],
    guidance: {
      impact:
        "An agent quotes from the structured data; the seller recomputes the real amount at checkout. When the two disagree the buyer has already committed, and the session comes back with `invalid` or `out_of_stock` — the most expensive moment at which a purchase can fail. Google says the same thing from the other side: structured data must be a true representation of the page content. Markup that is present and lying passes every syntax validator on the market.",
      fix: "Generate the Offer from the same source of truth that renders the page, at the same time. If the JSON-LD comes from a cached catalogue service, invalidate that cache on the same event that flips the button to Sold out. Keep priceValidUntil ahead of today or drop it, keep priceCurrency matching the symbol you render, and never emit two Product nodes for one URL with different prices.",
      code: `<!-- The button and the markup are generated from one value -->
<script type="application/ld+json">
{
  "@context": "https://schema.org",
  "@type": "Product",
  "sku": "MC-100",
  "offers": {
    "@type": "Offer",
    "price": "59.00",
    "priceCurrency": "GBP",
    "availability": "https://schema.org/OutOfStock",
    "priceValidUntil": "2027-01-31"
  }
}
</script>
<p class="price">£59.00</p>
<button disabled>Sold out</button>`,
      effort: FixEffort.Complex,
      docsUrl:
        "https://forkpoint.github.io/agent-lighthouse/audits/agentic-commerce/offer-truth-consistency/",
      tags: ["commerce", "json-ld", "price", "availability", "acp"],
    },
  };

  audit(ctx: CheckContext): AuditResult {
    const productPages = ctx.pages.slice(0, MAX_PAGES);
    if (productPages.length === 0) {
      return this.notApplicable(
        "This scan reached no product page, so there is no offer to reconcile.",
        EXPECTED,
        "No product page scanned",
      );
    }

    const failures: string[] = [];
    const warnings: string[] = [];
    let pagesChecked = 0;

    for (const page of productPages) {
      const nodes = allJsonLdNodes(page.structuredData ?? page.jsonLd).filter(
        isObject,
      );
      const offers = offerNodes(page.structuredData ?? page.jsonLd);
      const priced = offers.find((offer) => offer.price !== undefined);
      const $ = page.$;
      const region = productRegion($);
      const regionText = regionReaderText($, region);
      const label = page.url;

      const declaredCurrency =
        priced?.priceCurrency ??
        offers.find((o) => o.priceCurrency)?.priceCurrency;
      const rendered = renderedCurrencies(regionText);
      const candidates = priceCandidates(
        $,
        region,
        declaredCurrency ?? rendered[0] ?? "USD",
      );
      const { live, struck } = splitCandidates(candidates);

      // JS-ONLY PRICE. Reported and never failed: no price anywhere is a
      // different defect from two prices that disagree.
      if (live.length === 0 && struck.length === 0 && priced === undefined) {
        warnings.push(
          `${label} renders no price in its HTML and declares none in its markup, so the number is injected client-side and no major AI crawler will ever see it`,
        );
        continue;
      }
      const ranges = offers.flatMap((offer) => offer.aggregateRange ?? []);
      const currency = declaredCurrency ?? rendered[0] ?? "USD";
      const marked = markedPrices($, region, currency);
      const charged = marked.find((value) => value > 0);
      // A range from an AggregateOffer can be quoted.
      const nothingDeclared = priced === undefined && ranges.length === 0;
      if (nothingDeclared && charged === undefined) {
        // The amounts left can be a shipping threshold or a gift offer.
        warnings.push(
          `${label} shows amounts of money but marks none as the product's price and declares none in its markup, so an agent cannot tell what the product costs`,
        );
        continue;
      }
      pagesChecked += 1;

      // UNMACHINE-READABLE.
      if (nothingDeclared && charged !== undefined) {
        const text =
          candidates.find((candidate) => candidate.value === charged)?.text ??
          `${charged} ${currency}`;
        failures.push(
          `${label} renders a price (${text}) but declares no offers.price, so an agent has nothing to quote`,
        );
      }

      // STOCK CONTRADICTION. Templates ship the text of every stock state and
      // let a stylesheet show one of them, so a page contradicts its markup
      // only when nothing on it agrees with the markup.
      const stated = offers.flatMap((offer) => offer.availability ?? []);
      // Variants that differ in stock: the page shows one of them, and the
      // markup does not say which, so neither state contradicts it.
      const variantsDiffer =
        stated.some((value) => IN_STOCK.test(value)) &&
        stated.some((value) => NOT_IN_STOCK.test(value));
      const availability = variantsDiffer ? undefined : stated[0];
      const labelled = $('button, input[type="submit"]', region)
        .toArray()
        .filter((element) => {
          const el = $(element);
          const name = `${el.text()} ${el.attr("name") ?? ""} ${el.attr("class") ?? ""} ${el.attr("value") ?? ""}`;
          return BUY_CONTROL.test(name) && !hiddenFromReaders($, element);
        });
      const buyControls = labelled.filter(
        (element) => !sellsAnotherProduct($, element),
      );
      // One button can carry the label of every state, so a buy label counts
      // as long as the button works.
      const enabled = buyControls.filter((element) => {
        const text = $(element).text();
        return (
          !isDisabled($(element)) &&
          (BUY_CONTROL.test(text) || !SAYS_SOLD_OUT.test(text))
        );
      });
      const canBuy =
        enabled.length > 0 ||
        (labelled.length === 0 && BUY_CONTROL.test(regionText));
      const notAStatement = (el: Element): boolean =>
        $(el).is(OPTION_LABEL) || isOption($, el);
      const aboutTheItem = (statement: string): boolean =>
        !ABOUT_A_SERVICE.test(statement);
      const statements = regionStatements($, region, notAStatement).filter(
        aboutTheItem,
      );
      const saysInStock = statements.some((text) => SAYS_IN_STOCK.test(text));
      const saysSoldOut = statements.some(saysItIsSoldOut);
      // Hidden text and reviews can still agree with the markup, but only what
      // the shop shows about this item can contradict it.
      const shown =
        saysInStock === saysSoldOut
          ? []
          : regionStatements(
              $,
              region,
              (el) =>
                notAStatement(el) ||
                hiddenByClass($(el)) ||
                ($(el).is(SOLD_OUT_BADGE) &&
                  $(el).closest(SOLD_OUT_BLOCK).length === 0) ||
                $(el).is(SHOPPER_REVIEWS),
            ).filter(aboutTheItem);
      const showsInStock = shown.some((text) => SAYS_IN_STOCK.test(text));
      const showsSoldOut = shown.some(saysItIsSoldOut);
      // A buy button waits for a size or colour before it is enabled.
      const awaitsChoice =
        buyControls.some((element) => {
          const el = $(element);
          return (
            ASKS_FOR_CHOICE.test(`${el.text()} ${el.attr("title") ?? ""}`) ||
            OPTION_TOKEN.test(el.attr("data-testid") ?? "")
          );
        }) || offersChoice($, region);
      const buyDisabled =
        buyControls.length > 0 && enabled.length === 0 && !awaitsChoice;
      if (availability && IN_STOCK.test(availability)) {
        if (showsSoldOut && !saysInStock && !canBuy) {
          failures.push(
            `${label} declares ${availability} while the product region says it is sold out`,
          );
        } else if (buyDisabled && !saysInStock) {
          failures.push(
            `${label} declares ${availability} while its add-to-cart control is disabled`,
          );
        }
      } else if (
        availability &&
        NOT_IN_STOCK.test(availability) &&
        showsInStock &&
        !saysSoldOut
      ) {
        failures.push(
          `${label} declares ${availability} while the product region says it is in stock`,
        );
      }

      // STALE OFFER.
      if (priced?.priceValidUntil) {
        const until = endOf(priced.priceValidUntil);
        if (!Number.isNaN(until) && until < scanNow()) {
          failures.push(
            `${label} carries priceValidUntil ${priced.priceValidUntil}, which has passed, so the quoted price is expired`,
          );
        }
      }

      // PRICE DIVERGENCE. The declared price may be any live amount in the
      // region. Only an element marked as a price can show that the page
      // charges something else. A former price is no match: markup that still
      // declares it is stale.
      if (!nothingDeclared && marked.length > 0) {
        const shown = [
          ...marked,
          ...live,
          ...amountsInText(livePriceText($, region), currency),
        ];
        const match =
          offers.some(
            (offer) =>
              offer.price !== undefined &&
              shown.some((value) => samePrice(value, offer.price!)),
          ) ||
          ranges.some(({ low, high }) =>
            shown.some(
              (value) =>
                value >= (low ?? high ?? 0) * (1 - TOLERANCE) &&
                value <= (high ?? Infinity) * (1 + TOLERANCE),
            ),
          );
        if (!match) {
          const declared =
            priced?.price ??
            `${ranges[0]?.low ?? "?"} to ${ranges[0]?.high ?? "?"}`;
          failures.push(
            `${label} declares ${declared} but the product region renders ${[...new Set(marked)].slice(0, 3).join(", ")}, so an agent quotes a price the checkout will not honour`,
          );
        }
      }

      // CURRENCY MISMATCH.
      if (declaredCurrency && rendered.length > 0) {
        const agrees = rendered.some((token) =>
          tokenMatchesCurrency(token, declaredCurrency),
        );
        if (!agrees) {
          failures.push(
            `${label} declares ${declaredCurrency} but renders ${rendered.slice(0, 3).join(", ")}`,
          );
        }
      }

      // SALE INVERSION. Themes keep an empty compare-at price in the page as
      // "$0.00", which is no former price.
      const former = struck.filter((value) => value > 0);
      const sale = live.length > 0 ? Math.min(...live) : undefined;
      const regular = former.length > 0 ? Math.max(...former) : undefined;
      if (sale !== undefined && regular !== undefined && sale >= regular) {
        failures.push(
          `${label} shows a sale price of ${sale} at or above the struck-through price of ${regular}`,
        );
      }

      // DUPLICATE CONFLICT.
      for (const conflict of duplicateConflicts(nodes)) {
        failures.push(`${label}: ${conflict}`);
      }
    }

    if (pagesChecked === 0) {
      const details = {
        productPages: productPages.length,
        warnings: warnings.slice(0, MAX_SHOWN),
      };
      return {
        ...this.warn(
          warnings[0] ??
            "No product page carries a price in its HTML or in its markup, so there is nothing to reconcile.",
          EXPECTED,
          `${productPages.length} product page(s), none with a static price`,
          "Render the price server-side so a crawler that does not execute JavaScript can read it.",
        ),
        details,
      };
    }

    const details = {
      productPages: productPages.length,
      pagesReconciled: pagesChecked,
      contradictions: failures.length,
      failures: failures.slice(0, MAX_SHOWN),
      warnings: warnings.slice(0, MAX_SHOWN),
    };
    const found = `${pagesChecked} product page(s) reconciled; ${failures.length} contradiction(s), ${warnings.length} page(s) with no static price.`;
    const displayValue = `${failures.length} contradiction(s)`;

    if (failures.length > 0) {
      return {
        ...this.fail(
          failures[0]!,
          EXPECTED,
          found,
          "Generate the Offer and the visible page from one value, at one time.",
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
          "Render the price server-side so a crawler that does not execute JavaScript can read it.",
        ),
        displayValue,
        details,
      };
    }

    return {
      ...this.pass(
        "The markup and the page agree on price, currency, availability and the offer window.",
        EXPECTED,
        found,
      ),
      displayValue,
      details,
    };
  }
}
