import type { CheerioAPI } from "cheerio";
import { isTag, isText, type AnyNode, type Element } from "domhandler";
import { hiddenFromReaders } from "./dom-visibility";
import { PRODUCT_CARD_SELECTOR } from "./parser";

const MAX_ANCESTORS = 16;
const MAX_CARD_NODES = 96;
const MAX_LABEL_NODES = 32;
const MAX_LABEL_LENGTH = 512;
const NON_PRODUCT_ROUTE =
  /^(?:about(?:-us)?|accounts?|add|ajax|api|articles?|assets?|auth|blogs?(?:-posts?)?|careers?|cart|basket|checkout|compare|contact(?:-us)?|downloads?|faq|guides?|help|images?|login|logout|media|news|orders?|(?:our-)?partners|policies|privacy(?:-policy)?|returns?|reviews?|search|sign-?(?:in|up|out)|sitemap|static|stories|support|terms(?:-of-use)?|wishlist)$/i;
const ACTION_ROUTE =
  /(?:^|[-_])(?:(?:add[-_]to|remove[-_]from)[-_](?:cart|bag|basket|wishlist)|quick[-_]view|check[-_]out)(?:[-_]|$)/i;
const EDITORIAL_OR_LISTING_SLUG =
  /(?:^|[-_])(?:accessories|category|collections?|comparison|faq|guides?|how[-_]to|instructions|manuals?|news|reviews?|sale|tutorials?|up[-_]to[-_]\d+[-_]off|vs)(?:[-_]|$)/i;
const PRODUCT_ROUTE = /^(?:pdp|product-details?|product-pages?|skus?)$/i;
const CATEGORY_ROUTE =
  /^(?:categories|category|c|collections?|department|browse)$/i;
const SEASON_CODE = /^(?:aw|fw|ss)\d{2}(?:\d{2})?$/i;
const SKU_STEM =
  /^(?:[a-z]{1,8}[-_]?\d{2,}[a-z0-9]*(?:[-_][a-z0-9]+)*|\d{5,}(?:\.\d{1,4})?)$/i;
const ACTION_CONTROL =
  'a[download], a[role="button"], [data-action^="add-to-"], [data-action^="remove-from-"], [data-action="quick-view"], [class~="add-to-cart"], [class~="add-to-bag"], [class~="quick-view"]';
const PURCHASE_LABEL =
  /^(?:(?:add to|remove from) (?:cart|bag|basket|wishlist)|buy now|purchase now)\b/i;
const PRODUCT_METADATA =
  '[data-product-id], [data-product-sku], [data-sku], [itemscope][itemtype~="https://schema.org/Product"], [itemscope][itemtype~="http://schema.org/Product"]';
const CARD_TOKEN =
  /^product-(?:card|item|tile)(?:[-_](?:wrapper|container))?$/i;
const PRICE =
  '[itemprop="price"], [data-price], .price, [class*="product-price"], [class*="product__price"]';
const PURCHASE_CONTROL =
  '[class*="add-to-cart"], [id*="add-to-cart"], [class*="add-to-bag"], [data-action="add-to-cart"], [data-action="add-to-bag"]';
const NAVIGATION =
  'nav, header, footer, [role="navigation"], [role="banner"], [role="contentinfo"]';
const HERO_TOKEN = /(?:^|[-_])(?:hero|promo|promotion)(?:[-_]|$)/i;
const SHOP_LABEL = /^\s*(?:shop|buy)\b/i;
const GENERIC_WORDS = new Set([
  "all",
  "and",
  "buy",
  "collection",
  "collections",
  "details",
  "discover",
  "explore",
  "home",
  "learn",
  "more",
  "new",
  "now",
  "online",
  "product",
  "products",
  "read",
  "see",
  "shop",
  "the",
  "this",
  "view",
]);

function identityWords(value: string): Set<string> {
  const words = value
    .normalize("NFKC")
    .toLowerCase()
    .match(/[\p{L}\p{N}]+/gu);
  return new Set(
    words?.filter((word) => word.length > 1 && !GENERIC_WORDS.has(word)),
  );
}

function modelWord(word: string): boolean {
  if (SEASON_CODE.test(word)) return false;
  return (
    (word.length >= 3 && /\p{L}/u.test(word) && /\p{N}/u.test(word)) ||
    (/^\d{3,}$/.test(word) && !/^(?:19|20)\d{2}$/.test(word))
  );
}

function pathIdentity(path: string) {
  let decoded: string;
  try {
    decoded = decodeURIComponent(path);
  } catch {
    return undefined;
  }
  if (/[\\?#%]/u.test(decoded)) return undefined;
  const route = decoded.split("/").filter(Boolean);
  const filename = route.pop() ?? "";
  const stem = filename.replace(/\.html?$/i, "");
  if (
    [...route, stem].some(
      (part) => NON_PRODUCT_ROUTE.test(part) || ACTION_ROUTE.test(part),
    )
  ) {
    return undefined;
  }
  const parent = route.at(-1);
  if (parent?.toLowerCase() === stem.toLowerCase()) return undefined;
  // Some storefronts put the product name in a directory and the SKU in the filename.
  const nestedSku =
    SKU_STEM.test(stem) &&
    !SEASON_CODE.test(stem) &&
    !route.some((part) => CATEGORY_ROUTE.test(part))
      ? parent
      : undefined;
  const slug = nestedSku ?? stem;
  if (!/^[\p{L}\p{N}\p{M}][\p{L}\p{N}\p{M}_-]*$/u.test(slug)) return undefined;
  if (EDITORIAL_OR_LISTING_SLUG.test(slug)) return undefined;
  const words = identityWords(slug);
  if (words.size < 2 || !/\p{L}/u.test(slug)) return undefined;
  const explicitRoute = route.some((part) => PRODUCT_ROUTE.test(part));
  const specificSku =
    nestedSku !== undefined &&
    (/[a-z]/i.test(stem)
      ? /\d{3,}/.test(stem)
      : explicitRoute || /\.html?$/i.test(filename));
  return {
    words,
    specificSku,
    explicitRoute,
  };
}

interface CardEvidence {
  price: boolean;
  purchase: boolean;
}

function* descendants(root: Element, limit: number): Generator<AnyNode> {
  const siblings: AnyNode[] = [];
  let node: AnyNode | undefined = root.children[0];
  for (let count = 0; node && count < limit; count += 1) {
    yield node;
    const child: AnyNode | undefined = isTag(node)
      ? node.children[0]
      : undefined;
    if (child) {
      if (node.next) siblings.push(node.next);
      node = child;
    } else {
      node = node.next ?? siblings.pop();
    }
  }
}

function labelText(nodes: Iterable<AnyNode>): string {
  let text = "";
  for (const node of nodes) {
    if (!isText(node)) continue;
    text += " " + node.data.slice(0, MAX_LABEL_LENGTH - text.length);
    if (text.length >= MAX_LABEL_LENGTH) break;
  }
  return text.replace(/\s+/g, " ").trim();
}

function nearbyAncestry(element: Element): Element[] | undefined {
  const ancestors = [element];
  let parent = element.parent;
  while (parent && isTag(parent) && parent.tagName !== "body") {
    if (ancestors.length === MAX_ANCESTORS) return undefined;
    ancestors.push(parent);
    parent = parent.parent;
  }
  return ancestors;
}

function inspectCard($: CheerioAPI, card: Element): CardEvidence {
  let price = false;
  let purchase = false;
  for (const node of descendants(card, MAX_CARD_NODES)) {
    if (!isTag(node)) continue;
    const control = $(node);
    price ||= control.is(PRICE);
    purchase ||=
      control.is(PURCHASE_CONTROL) ||
      (control.is('button, [role="button"]') &&
        PURCHASE_LABEL.test(labelText(descendants(node, MAX_LABEL_NODES))));
    if (price && purchase) break;
  }
  return { price, purchase };
}

/** Rank unresolved homepage links. This scores the link, never its target page. */
export function productLinkRanker($: CheerioAPI) {
  const cardEvidence = new WeakMap<Element, CardEvidence>();
  return (element: Element, path: string): number => {
    const identity = pathIdentity(path);
    if (!identity) return 0;
    const link = $(element);
    const linkNodes = [...descendants(element, MAX_LABEL_NODES)];
    const label = labelText(linkNodes);
    if (link.is(ACTION_CONTROL) || PURCHASE_LABEL.test(label)) return 0;

    const labels = [label, link.attr("aria-label"), link.attr("title")];
    for (const image of linkNodes) {
      if (isTag(image) && image.tagName === "img") {
        labels.push(image.attribs["alt"]);
      }
    }
    let nameMatches = false;
    let skuNameMatches = false;
    let modelMatches = false;
    let shopModelMatches = false;
    for (const rawName of labels) {
      const name = rawName?.slice(0, MAX_LABEL_LENGTH).trim();
      if (!name || PURCHASE_LABEL.test(name)) continue;
      const shared = [...identityWords(name.replace(/\b\d+\s*%/g, " "))].filter(
        (word) => identity.words.has(word),
      );
      if (shared.length < 2 || !shared.some((word) => /\p{L}/u.test(word)))
        continue;
      nameMatches = true;
      const fullName = shared.length === identity.words.size;
      // A SKU can disambiguate a variant whose size or finish is absent from the label.
      skuNameMatches ||=
        fullName ||
        (shared.length >= 3 && shared.length + 1 === identity.words.size);
      const shoppingLabel = SHOP_LABEL.test(name);
      const hasModel =
        shared.some(modelWord) ||
        (shared.length >= 3 &&
          (identity.explicitRoute || shoppingLabel) &&
          shared.some((word) => /^\d{2}$/.test(word)));
      modelMatches ||= hasModel;
      shopModelMatches ||= shoppingLabel && hasModel && fullName;
    }
    if (!nameMatches) return 0;

    const ancestors = nearbyAncestry(element);
    if (!ancestors || hiddenFromReaders($, element)) return 0;
    const metadata = ancestors.find((node) => $(node).is(PRODUCT_METADATA));
    const markedCard = ancestors.find(
      (node) =>
        $(node).is(PRODUCT_CARD_SELECTOR) &&
        ($(node).attr("class") ?? "")
          .split(/\s+/)
          .some((token) => CARD_TOKEN.test(token)),
    );
    const card =
      ancestors.find((node) => node === metadata || node === markedCard) ??
      ancestors
        .slice(0, 4)
        .find((node) => $(node).is("article, li, figure, .card"));
    let evidence = card && cardEvidence.get(card);
    if (card && !evidence) {
      evidence = inspectCard($, card);
      cardEvidence.set(card, evidence);
    }

    const inNavigation = ancestors.some((node) => $(node).is(NAVIGATION));
    const hasPurchaseContext =
      (evidence?.purchase && evidence.price) ||
      (markedCard && (evidence?.purchase || evidence?.price));
    const specificRoute = identity.explicitRoute || identity.specificSku;
    if (metadata || hasPurchaseContext) {
      if (
        inNavigation &&
        !specificRoute &&
        !modelMatches &&
        !(metadata && evidence?.purchase)
      ) {
        return 0;
      }
      return (
        3 +
        Number(Boolean(metadata)) +
        Number(Boolean(evidence?.price)) +
        Number(Boolean(evidence?.purchase)) +
        Number(modelMatches) -
        Number(inNavigation)
      );
    }
    if (ancestors.some((node) => node.tagName === "article")) {
      return 0;
    }
    if (
      (identity.specificSku && skuNameMatches) ||
      (identity.explicitRoute && modelMatches)
    ) {
      return 2;
    }
    const inHero = ancestors.some((node) => {
      const { class: className, id } = node.attribs;
      return [className, id].some((value) =>
        value?.split(/\s+/).some((token) => HERO_TOKEN.test(token)),
      );
    });
    return !inNavigation && (shopModelMatches || (inHero && modelMatches))
      ? 1
      : 0;
  };
}
