import { JSDOM } from "jsdom";
import { Readability } from "@mozilla/readability";
import type { Cheerio, CheerioAPI } from "cheerio";
import type { Element } from "domhandler";
import { parseHtml } from "#core/parser";
import { stripStyles } from "#core/audits/operability-safety/runner";
import { LogField, logger } from "#core/logger";

const log = logger.child({ [LogField.Component]: "extraction" });

/**
 * Three independent main-content extractors.
 *
 * An agent does not read the page; it reads whatever its extractor kept. Two
 * audits in this wave compare the extractors against each other, and where they
 * disagree the site's content is a coin flip — which is the finding. Written
 * once so "the extractors" means the same three everywhere.
 */

export interface Extracted {
  /** Plain text of the extracted main content. */
  text: string;
  /** The extracted markup, where the extractor produced any. */
  html: string;
  /** The title the extractor settled on, empty when it has no opinion. */
  title: string;
  /** Which extractor produced this. Reported, because disagreement is the signal. */
  source: string;
}

/** Chrome that no extractor treats as content. */
const CHROME_SELECTORS =
  "script, style, noscript, template, nav, aside, header, footer, form, iframe";

/**
 * Class tokens and ids the aggressive extractors drop wholesale.
 *
 * Matched against whole tokens, the way Firecrawl's `excludeNonMainTags`
 * selectors (`.ad`, `.sidebar`, `.cookie`, `#share`) match: a CSS class
 * selector names a token, not a substring. A substring match dropped
 * `page-content--banner-enabled`, the wrapper around a whole page.
 */
export const AGGRESSIVE_DROP_TOKEN_RE =
  /^(?:comments?|sidebar|promo|related|advert|ads?|banner|cookie|newsletter|share)$/i;

/** Whether an element's class tokens or id name it as chrome to drop. */
export function isAggressiveDropTarget(el: Element): boolean {
  const tokens = (el.attribs?.["class"] ?? "").split(/\s+/);
  const id = el.attribs?.["id"];
  if (id) tokens.push(id);
  return tokens.some(
    (token) => token !== "" && AGGRESSIVE_DROP_TOKEN_RE.test(token),
  );
}

/** Readability's own floor: below this it reports the page as not readerable. */
export const READABILITY_CHAR_THRESHOLD = 500;

const empty = (source: string): Extracted => ({
  text: "",
  html: "",
  title: "",
  source,
});

/** Collapse whitespace the way every extractor's text output is compared. */
function flatten(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

/**
 * `@mozilla/readability` over jsdom — the extractor most of the industry ships.
 *
 * Returns `null` when Readability declines the document, which is not an error
 * condition to paper over: it is the single most consequential fact this module
 * can report, because it means the default extractor hands an agent nothing.
 * Stylesheets are stripped before parsing for the same reason the a11y runner
 * strips them — jsdom parses every inline stylesheet synchronously.
 */
export function readabilityArticle(
  html: string,
  url: string,
): Extracted | null {
  if (!html.trim()) return null;
  // Several audits extract the same page. JSDOM plus Readability is the
  // costliest step a scan runs per page, so the result is kept for the most
  // recent documents. The key is the document and its URL, which together
  // decide the output.
  const key = `${url}\u0000${html}`;
  if (readabilityCache.has(key)) {
    const hit = readabilityCache.get(key) ?? null;
    // Refresh recency: a Map iterates in insertion order.
    readabilityCache.delete(key);
    readabilityCache.set(key, hit);
    return hit === null ? null : { ...hit };
  }
  const result = extractReadability(html, url);
  readabilityCache.set(key, result);
  readabilityCacheChars += key.length;
  // Audits run one after another over the whole sample, so the cache must
  // hold every sampled page to help at all. It is bounded by entries and by
  // the characters its keys hold, oldest first.
  while (
    readabilityCache.size > READABILITY_CACHE_MAX ||
    readabilityCacheChars > READABILITY_CACHE_MAX_CHARS
  ) {
    const oldest = readabilityCache.keys().next().value;
    if (oldest === undefined) break;
    readabilityCache.delete(oldest);
    readabilityCacheChars -= oldest.length;
  }
  return result === null ? null : { ...result };
}

/** Documents whose Readability result is kept: more than one scan samples. */
const READABILITY_CACHE_MAX = 64;

/** Characters of document the cache may hold, about 64 MB of UTF-16. */
const READABILITY_CACHE_MAX_CHARS = 32 * 1024 * 1024;

const readabilityCache = new Map<string, Extracted | null>();
let readabilityCacheChars = 0;

function extractReadability(html: string, url: string): Extracted | null {
  try {
    const dom = new JSDOM(stripStyles(html), { url });
    const article = new Readability(dom.window.document).parse();
    if (!article) return null;
    const text = flatten(article.textContent ?? "");
    if (text === "") return null;
    return {
      text,
      html: article.content ?? "",
      title: article.title ?? "",
      source: "readability",
    };
  } catch (error) {
    log.debug(
      { [LogField.Url]: url, [LogField.Error]: error },
      "Readability extraction failed",
    );
    return null;
  }
}

/**
 * Below this share of the body's text, an `<article>` is a card, not the page.
 *
 * A listing renders each teaser, promo strip or product tile as its own
 * `<article>`; the largest of them is still one tile among many. A real article
 * page keeps its article well above a fifth of the text even under a heavy
 * header and footer, so the floor separates the two without a model.
 */
const ARTICLE_MIN_SHARE = 0.2;

/** An element's copy with chrome removed, and its flattened text. */
function withoutChrome(
  $: CheerioAPI,
  el: Element,
): { clone: Cheerio<Element>; text: string } {
  const clone = $(el).clone();
  clone.find(CHROME_SELECTORS).remove();
  return { clone, text: flatten(clone.text()) };
}

/**
 * The page's semantic main container, with chrome removed.
 *
 * `main`, then `[role=main]`: the first non-empty one wins, because a page
 * declares one main region. `article` is different — a page may carry many,
 * and the first is as likely a promo strip as the story — so the one with the
 * most text is taken, and only when it holds at least `ARTICLE_MIN_SHARE` of the
 * body's text. Otherwise the body stands in for it.
 */
export function semanticText(html: string): Extracted {
  if (!html.trim()) return empty("semantic");
  const $ = parseHtml(html);
  const title = flatten($("h1").first().text());
  const extracted = (picked: {
    clone: Cheerio<Element>;
    text: string;
  }): Extracted => ({
    text: picked.text,
    html: picked.clone.html() ?? "",
    title,
    source: "semantic",
  });

  for (const selector of ["main", '[role="main"]']) {
    const node = $(selector).first()[0] as Element | undefined;
    if (!node) continue;
    const picked = withoutChrome($, node);
    if (picked.text !== "") return extracted(picked);
  }

  const bodyNode = $("body")[0];
  const body = bodyNode ? withoutChrome($, bodyNode) : undefined;

  let largest: { clone: Cheerio<Element>; text: string } | undefined;
  for (const el of $("article").toArray()) {
    const candidate = withoutChrome($, el);
    if (!largest || candidate.text.length > largest.text.length)
      largest = candidate;
  }
  if (
    largest &&
    largest.text !== "" &&
    largest.text.length >= (body?.text.length ?? 0) * ARTICLE_MIN_SHARE
  )
    return extracted(largest);

  return body && body.text !== "" ? extracted(body) : empty("semantic");
}

/** Text characters, and the share of them that sit inside links. */
function density(
  $: CheerioAPI,
  el: Element,
): { chars: number; linkChars: number } {
  const node = $(el).clone();
  node.find(CHROME_SELECTORS).remove();
  const chars = flatten(node.text()).length;
  const linkChars = flatten(node.find("a").text()).length;
  return { chars, linkChars };
}

/**
 * The block with the most text that is not link text.
 *
 * This is the boilerpipe/trafilatura family of heuristic, reduced to its one
 * load-bearing idea: a navigation column is mostly anchors, an article is
 * mostly prose, and the ratio separates them without a model. Scoring by text
 * length alone would pick the `<body>` every time.
 */
export function densityText(html: string): Extracted {
  if (!html.trim()) return empty("density");
  const $ = parseHtml(html);
  const candidates = $("main, article, section, div, td").toArray();

  let best: { el: Element; score: number } | undefined;
  for (const el of candidates) {
    const { chars, linkChars } = density($, el);
    if (chars < 100) continue;
    const score = chars * (1 - linkChars / chars);
    if (!best || score > best.score) best = { el, score };
  }

  if (!best) {
    const body = $("body")[0];
    if (!body) return empty("density");
    const { clone, text } = withoutChrome($, body);
    return text === ""
      ? empty("density")
      : { text, html: clone.html() ?? "", title: "", source: "density" };
  }

  const clone = $(best.el).clone();
  clone.find(CHROME_SELECTORS).remove();
  return {
    text: flatten(clone.text()),
    html: clone.html() ?? "",
    title: flatten($("h1").first().text()),
    source: "density",
  };
}
