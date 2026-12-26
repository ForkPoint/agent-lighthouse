import * as cheerio from "cheerio";
import type { CheerioAPI } from "cheerio";
import type { AnyNode, Element } from "domhandler";
import { hasChildren, isTag, isText } from "domhandler";
import type { PageClassification } from "./types";
import { hiddenFromReaders } from "./dom-visibility";
import { flattenStrings } from "./dom-work";
import { createExplicitLabelLookup } from "./html-labels";
import { ClassificationConfidence, PageType, PageTypeSource } from "./types";

export function parseHtml(html: string): CheerioAPI {
  const $ = cheerio.load(html);
  flattenStrings($.root()[0]!);
  return $;
}

/** Resolve relative anchors against the first HTML base, before checking origin and scope. */
export function resolveDocumentBase($: CheerioAPI, page: URL): URL {
  const href = $("base[href]").first().attr("href");
  if (href === undefined) return page;
  const base = URL.parse(href, page);
  // Keep other schemes intact so an external link cannot become a local probe.
  return base &&
    base.protocol !== "data:" &&
    base.protocol !== "javascript:" &&
    base.protocol !== "vbscript:"
    ? base
    : page;
}

export function extractJsonLd($: CheerioAPI): object[] {
  return extractJsonLdWithDiagnostics($).blocks;
}

export function extractJsonLdWithDiagnostics($: CheerioAPI): {
  blocks: object[];
  malformedScriptPositions: number[];
} {
  const blocks: object[] = [];
  const malformedScriptPositions: number[] = [];
  $('script[type="application/ld+json"]').each((index, element) => {
    const block = parseJsonLdScript($(element).html() ?? "");
    if (block === null) {
      malformedScriptPositions.push(index + 1);
    } else {
      blocks.push(block);
    }
  });
  return { blocks, malformedScriptPositions };
}

function parseJsonLdScript(raw: string): object | null {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    // Some themes put literal newlines or tabs inside JSON string values.
    // Preserve the existing recovery while retaining positions for parse failures.
    // oxlint-disable-next-line no-control-regex
    const normalized = raw.replace(/[\x00-\x1F]+/g, " ");
    if (normalized === raw) return null;
    try {
      value = JSON.parse(normalized);
    } catch {
      return null;
    }
  }
  return value !== null && typeof value === "object" ? value : null;
}

/**
 * Top-level JSON-LD entities only: expands arrays and `@graph` members,
 * propagating `@context` downward. Nested property objects (an Article's
 * `publisher`, a Product's `offers`) are NOT hoisted — v1's deep flatten
 * made audits "find" entities the page never declared at top level.
 */
export function topLevelJsonLd(blocks: object[]): object[] {
  const tops: object[] = [];
  const visit = (node: unknown, inheritedContext?: unknown): void => {
    if (Array.isArray(node)) {
      for (const item of node) visit(item, inheritedContext);
      return;
    }
    if (!node || typeof node !== "object") return;
    const obj = node as Record<string, unknown>;
    const ctx = obj["@context"] ?? inheritedContext;
    if (!obj["@context"] && ctx) obj["@context"] = ctx;
    const graph = obj["@graph"];
    if (Array.isArray(graph)) {
      for (const member of graph) visit(member, ctx);
      return;
    }
    tops.push(obj);
  };
  for (const block of blocks) visit(block);
  return tops;
}

/**
 * Every JSON-LD node including nested ones — for audits that legitimately
 * search deep (e.g. AggregateRating nested under Product).
 *
 * Real-world JSON-LD nests the interesting types arbitrarily: a top-level
 * `[{...}]` array (common on Shopify), an `@graph` container, and properties
 * like `Product.aggregateRating`, `ProductGroup.hasVariant[].aggregateRating`,
 * `mainEntity`, `itemReviewed`, `offers`. The previous per-audit flatteners
 * only descended into `@graph`, so anything array-wrapped or nested was
 * invisible — producing false "schema not found" verdicts. This walks every
 * object and array value so type/property lookups see the whole graph.
 */
export function allJsonLdNodes(blocks: object[]): object[] {
  const flat: object[] = [];
  const visit = (node: unknown, inheritedContext?: unknown): void => {
    if (Array.isArray(node)) {
      for (const item of node) visit(item, inheritedContext);
      return;
    }
    if (!node || typeof node !== "object") return;
    const obj = node as Record<string, unknown>;
    const ctx = obj["@context"] ?? inheritedContext;
    if (!obj["@context"] && ctx) obj["@context"] = ctx;
    flat.push(obj);
    for (const [key, value] of Object.entries(obj)) {
      // A context is a vocabulary, not a node. When it is an object (`{
      // "@vocab": … }`), descending into it would stamp it with itself as its
      // own context, and the walk would never end.
      if (key === "@context") continue;
      if (value && typeof value === "object") visit(value, ctx);
    }
  };
  for (const block of blocks) visit(block);
  return flat;
}

/** @deprecated v1 name for the deep walk. Use topLevelJsonLd (structure) or allJsonLdNodes (deep search). Removed in v2. */
export const flattenJsonLd = allJsonLdNodes;

/** Characters trimmed from the end of a bare URL in prose. */
const TRAILING_PUNCTUATION = new Set(".,;:!?'\")]`>");

/** Characters that open a bare-URL bullet's description. */
const BULLET_SEPARATORS = new Set("-—:");

/**
 * Extract links from Markdown-ish text (llms.txt, READMEs).
 *
 * Real llms.txt files use many shapes the old line-anchored
 * `^-\s*\[label\](url)` regex missed entirely: inline links inside prose,
 * bare-URL bullets (`- **Privacy**: https://…`), `*`/`+`/numbered bullets, and
 * indented/nested items. Returns `{ url, label, description }`, trimming the
 * trailing punctuation/markup (backticks, brackets, periods) that otherwise
 * corrupts the URL.
 *
 * By default only absolute `http(s)` targets are returned, for callers that
 * fetch them. `includeRelative` also keeps an inline link whose target is
 * relative (`[Home](/)`), for callers that read the link list itself; the
 * target is returned as written, unresolved.
 */
export function extractMarkdownLinks(
  body: string,
  options: { includeRelative?: boolean } = {},
): Array<{ url: string; label: string; description: string }> {
  const out: Array<{ url: string; label: string; description: string }> = [];
  const seen = new Set<string>();
  // Trailing punctuation is trimmed by hand: an anchored `[...]+$` regex
  // retries from every punctuation run and is quadratic on hostile input.
  const clean = (u: string) => {
    let end = u.length;
    while (end > 0 && TRAILING_PUNCTUATION.has(u[end - 1]!)) end -= 1;
    return u.slice(0, end);
  };
  const push = (url: string, label: string, description: string) => {
    const c = clean(url.trim());
    const absolute = /^https?:\/\//i.test(c);
    // A relative target has no scheme; `mailto:` and the like stay excluded.
    const relative =
      options.includeRelative === true &&
      c !== "" &&
      !/^[a-z][a-z0-9+.-]*:/i.test(c);
    if ((!absolute && !relative) || seen.has(c)) return;
    seen.add(c);
    out.push({ url: c, label: label.trim(), description: description.trim() });
  };

  // 1. Inline Markdown links anywhere: [label](url) with optional ": desc".
  // Neither the label nor the URL may hold a bracket, so a run of unclosed
  // links cannot rescan the body. The description starts at a non-space and
  // stays on the link's line.
  const inline = /\[([^[\]\n]+)\]\(([^)[\]\s]+)\)(?::[ \t]*(\S[^\n]*))?/g;
  let m: RegExpExecArray | null;
  while ((m = inline.exec(body)) !== null) push(m[2]!, m[1]!, m[3] ?? "");

  // 2. Bare-URL list items: "- **Label**: https://… — description".
  // Horizontal whitespace only: `\s` crosses lines under the `m` flag, so a
  // run of blank lines made every line start rescan the rest of the body. The
  // regex ends at the URL and the rest of the line is read by a sticky match:
  // any pattern after `\S+` overlaps it, and lets one line match many ways.
  const bullet =
    /^[ \t]*(?:[-*+]|\d+\.)[ \t]+(?:\*\*([^*\n]+)\*\*[:\-—]?[ \t]*)?(https?:\/\/\S+)/gm;
  const lineRest = /[^\n\r\u2028\u2029]*/y;
  while ((m = bullet.exec(body)) !== null) {
    lineRest.lastIndex = bullet.lastIndex;
    const rest = (lineRest.exec(body)?.[0] ?? "").trim();
    if (rest !== "" && !BULLET_SEPARATORS.has(rest[0]!)) continue;
    push(m[2]!, m[1] ?? "", rest.slice(1).trim());
  }

  return out;
}

// ── Inline structured data (Microdata + RDFa) ──────────────────
//
// Many ecommerce platforms (e.g. Salesforce Commerce Cloud / Demandware)
// express schema.org Product data as HTML Microdata (itemscope/itemtype/
// itemprop) or RDFa (typeof/property) rather than JSON-LD. Search engines read
// all three; the audits historically only saw JSON-LD. These extractors
// normalize Microdata and RDFa into the same plain schema.org-shaped objects
// (`@type` + properties, nested items recursed) so the existing Product audits
// can consume them unchanged.

const TEXT_VALUE_MAX = 200;

/** Nearest ancestor element carrying `attr` (e.g. 'itemscope'), or null. */
function nearestScope(node: AnyNode, attr: string): Element | null {
  let p: AnyNode | null = node.parent;
  while (p) {
    // `type` is domelementtype's string enum, installed twice; compare its value.
    // oxlint-disable-next-line typescript/no-unsafe-enum-comparison
    if (p.type === "tag" && attr in p.attribs) return p;
    p = p.parent as AnyNode | null;
  }
  return null;
}

/** Last path/fragment segment of each space-separated term in a type value. */
function termsFromType(raw: string): string | string[] {
  const terms = raw
    .split(/\s+/)
    .filter(Boolean)
    .map(
      (t) =>
        t
          .replace(/[/#:]+$/, "")
          .split(/[/#:]/)
          .pop() || t,
    );
  return terms.length === 1 ? terms[0]! : terms;
}

/** First term of a property name, stripped of any vocab prefix/URL. */
function firstTerm(raw: string | undefined): string {
  if (!raw) return "";
  const t = raw.split(/\s+/).filter(Boolean)[0] ?? "";
  return t.split(/[/#:]/).pop() || t;
}

/** Resolve the value of a property element per the Microdata/RDFa value rules. */
function propValue($: CheerioAPI, el: Element): string {
  /* v8 ignore next -- domhandler elements always have `attribs`; the `?? {}` guard is unreachable. */
  const a = el.attribs ?? {};
  if (a["content"]) return a["content"];
  /* v8 ignore next -- tag elements always have a `name`; the `?? ''` guard is unreachable. */
  switch ((el.name ?? "").toLowerCase()) {
    case "meta":
      return a["content"] ?? "";
    case "a":
    case "link":
    case "area":
      return a["href"] ?? "";
    case "img":
    case "audio":
    case "video":
    case "source":
    case "iframe":
    case "embed":
    case "track":
      return a["src"] ?? "";
    case "object":
      return a["data"] ?? "";
    case "data":
    case "meter":
      return a["value"] ?? "";
    case "time":
      return (
        a["datetime"] ??
        $(el).text().replace(/\s+/g, " ").trim().slice(0, TEXT_VALUE_MAX)
      );
    default:
      return $(el).text().replace(/\s+/g, " ").trim().slice(0, TEXT_VALUE_MAX);
  }
}

/** Assign a property, collapsing repeats into an array. Splits multi-name props. */
function addProp(
  obj: Record<string, unknown>,
  rawName: string,
  value: unknown,
): void {
  for (const name of rawName.split(/\s+/).filter(Boolean)) {
    const existing = obj[name];
    if (existing === undefined) {
      obj[name] = value;
    } else if (Array.isArray(existing)) {
      existing.push(value);
    } else {
      obj[name] = [existing, value];
    }
  }
}

function parseMicrodataItem(
  $: CheerioAPI,
  el: Element,
): Record<string, unknown> {
  const obj: Record<string, unknown> = {};
  const itemtype = el.attribs?.["itemtype"];
  if (itemtype) {
    obj["@context"] = "https://schema.org";
    obj["@type"] = termsFromType(itemtype);
  }
  $(el)
    .find("[itemprop]")
    .each((_, raw) => {
      const propEl = raw;
      // Only properties whose nearest itemscope is THIS element belong here;
      // properties of nested items are captured when that item is recursed.
      if (nearestScope(propEl, "itemscope") !== el) return;
      const name = propEl.attribs?.["itemprop"];
      if (!name) return;
      /* v8 ignore next 2 -- domhandler elements always have `attribs`; the `?? {}` guard is unreachable. */
      const value =
        "itemscope" in (propEl.attribs ?? {})
          ? parseMicrodataItem($, propEl)
          : propValue($, propEl);
      addProp(obj, name, value);
    });
  return obj;
}

export function extractMicrodata($: CheerioAPI): object[] {
  const items: object[] = [];
  $("[itemscope]").each((_, raw) => {
    const el = raw;
    if (nearestScope(el, "itemscope")) return; // nested — handled by its parent item
    items.push(parseMicrodataItem($, el));
  });
  return items;
}

function parseRdfaItem($: CheerioAPI, el: Element): Record<string, unknown> {
  const obj: Record<string, unknown> = { "@context": "https://schema.org" };
  const typeName = el.attribs?.["typeof"];
  if (typeName) obj["@type"] = termsFromType(typeName);
  $(el)
    .find("[property]")
    .each((_, raw) => {
      const propEl = raw;
      if (nearestScope(propEl, "typeof") !== el) return;
      const name = firstTerm(propEl.attribs?.["property"]);
      if (!name) return;
      /* v8 ignore next 2 -- domhandler elements always have `attribs`; the `?? {}` guard is unreachable. */
      const value =
        "typeof" in (propEl.attribs ?? {})
          ? parseRdfaItem($, propEl)
          : propValue($, propEl);
      addProp(obj, name, value);
    });
  return obj;
}

export function extractRdfa($: CheerioAPI): object[] {
  const items: object[] = [];
  $("[typeof]").each((_, raw) => {
    const el = raw;
    if (nearestScope(el, "typeof")) return; // nested — handled by its parent item
    items.push(parseRdfaItem($, el));
  });
  return items;
}

export function extractMetaTags($: CheerioAPI): Record<string, string> {
  const meta: Record<string, string> = {};
  $("meta").each((_, el) => {
    const name =
      $(el).attr("name") || $(el).attr("property") || $(el).attr("http-equiv");
    const content = $(el).attr("content");
    if (name && content) {
      meta[name.toLowerCase()] = content;
    }
  });
  return meta;
}

export interface HeadLink {
  rel: string;
  type: string;
  href: string;
  title: string;
}

export function extractHeadLinks($: CheerioAPI): HeadLink[] {
  const links: HeadLink[] = [];
  // Search both <head> and the full document for <link> tags.
  // Frameworks like Next.js App Router stream metadata outside the
  // initial <head> shell, so limiting to `head link` misses them.
  $("link").each((_, el) => {
    const rel = $(el).attr("rel") ?? "";
    // Skip stylesheet links outside <head> to avoid noise
    if (!rel || rel === "stylesheet" || rel === "preload") return;
    links.push({
      rel,
      type: $(el).attr("type") ?? "",
      href: $(el).attr("href") ?? "",
      title: $(el).attr("title") ?? "",
    });
  });
  return links;
}

export function extractHeadings(
  $: CheerioAPI,
): Array<{ level: number; text: string }> {
  const headings: Array<{ level: number; text: string }> = [];
  $("h1, h2, h3, h4, h5, h6").each((_, el) => {
    /* v8 ignore next -- matched heading elements always expose `tagName`; the `?? ''` guard is unreachable. */
    const tag = $(el).prop("tagName")?.toLowerCase() ?? "";
    const level = parseInt(tag.replace("h", ""), 10);
    headings.push({ level, text: $(el).text().trim() });
  });
  return headings;
}

/**
 * Collapse a subtree to its readable text.
 *
 * cheerio's .text() concatenates the bodies of <script>/<style>/<noscript>
 * tags too. On modern themes those hold megabytes of inline JSON/JS/CSS that
 * pollute every downstream content regex (dates, numbers, keywords) with
 * garbage matches. Clone the subtree (so we never mutate the shared DOM other
 * audits read) and drop non-content nodes before extracting text.
 */
function readableText(root: ReturnType<CheerioAPI>): string {
  // One walk over the tree, without cloning or editing it. A browser renders
  // block boundaries as line breaks, but `.text()` joins text nodes with
  // nothing between them, so minified markup such as `<p>one</p><p>two</p>`
  // would read as "onetwo". A space after each block keeps the words apart;
  // the collapse below removes any excess.
  const parts: string[] = [];
  const walk = (nodes: readonly AnyNode[]): void => {
    for (const node of nodes) {
      if (isText(node)) {
        parts.push(node.data);
      } else if (isTag(node)) {
        const name = node.name.toLowerCase();
        if (SKIPPED_TEXT_ELEMENTS.has(name)) continue;
        walk(node.children);
        if (BLOCK_BOUNDARY_ELEMENTS.has(name)) parts.push(" ");
      } else if (hasChildren(node)) {
        walk(node.children);
      }
    }
  };
  walk(root.toArray());
  return parts.join("").replace(/\s+/g, " ").trim();
}

/** Elements whose content is never rendered as text. */
const SKIPPED_TEXT_ELEMENTS = new Set([
  "script",
  "style",
  "noscript",
  "template",
]);

/** Elements a browser lays out as separate lines or cells. */
const BLOCK_BOUNDARY_ELEMENTS = new Set([
  "address",
  "article",
  "aside",
  "blockquote",
  "br",
  "caption",
  "dd",
  "details",
  "dialog",
  "div",
  "dl",
  "dt",
  "fieldset",
  "figcaption",
  "figure",
  "footer",
  "form",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "header",
  "hr",
  "li",
  "main",
  "nav",
  "ol",
  "p",
  "pre",
  "section",
  "summary",
  "table",
  "td",
  "th",
  "tr",
  "ul",
]);

/**
 * The text of the page's main content region.
 *
 * Answers what the main content says, so page chrome — navigation, headers,
 * footers, cookie banners — stays out of it. Among several <main> elements the
 * one holding the most text wins: themes ship empty or fragmented <main>
 * wrappers, and the first one is often a short stub. Falls back to the whole
 * <body> only when no <main> holds any text.
 *
 * For shell detection — did the server render any readable text at all — use
 * `getRenderedText` instead.
 */
export function getMainContentText($: CheerioAPI): string {
  let best = "";
  // Scope the search to <body>. A <main> inside a <template> parses into a
  // detached content fragment, which `$('main')` still matches — and the
  // largest-wins rule would let inert markup the page never renders outweigh
  // the real content region. `readableText` drops <template> everywhere else,
  // so counting one here would contradict it.
  $("body")
    .find("main")
    .each((_, el) => {
      const text = readableText($(el));
      if (text.length > best.length) best = text;
    });
  if (best) return best;
  return readableText($("body"));
}

/**
 * The text of the served HTML body, minus script/style/noscript/template.
 *
 * Answers whether the server rendered any readable text at all, so page chrome
 * counts: a shell that ships only a nav and a footer is exactly what this has
 * to see. Use `getMainContentText` when the question is what the main content
 * says rather than whether anything was served.
 */
export function getRenderedText($: CheerioAPI): string {
  return readableText($("body"));
}

/**
 * Scripts written without spaces between words. A whitespace split reads a
 * whole paragraph in one of them as a single word, so runs containing these
 * characters are segmented with `Intl.Segmenter` instead.
 */
const SPACELESS_SCRIPT =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u;

let wordSegmenter: Intl.Segmenter | undefined;

/**
 * Count words in plain text. Whitespace-separated runs count once each, which
 * keeps the count for spaced scripts unchanged. A run that holds a spaceless
 * script is split by ICU's dictionary-based word segmentation, counting only
 * word-like segments, so punctuation is not a word.
 */
function countWords(text: string): number {
  let count = 0;
  for (const token of text.split(/\s+/)) {
    if (!token) continue;
    if (!SPACELESS_SCRIPT.test(token)) {
      count++;
      continue;
    }
    wordSegmenter ??= new Intl.Segmenter("und", { granularity: "word" });
    let words = 0;
    for (const segment of wordSegmenter.segment(token)) {
      if (segment.isWordLike) words++;
    }
    count += Math.max(words, 1);
  }
  return count;
}

export function getWordCount($: CheerioAPI): number {
  return countWords(getMainContentText($));
}

/** `{ [key]: value }` when the attribute is present, `{}` when it is absent. */
function optionalAttr<K extends string>(
  key: K,
  value: string | undefined,
): Partial<Record<K, string>> {
  const out: Partial<Record<K, string>> = {};
  if (value !== undefined) out[key] = value;
  return out;
}

export function extractImages($: CheerioAPI): Array<{
  src: string;
  alt: string;
  hasAlt: boolean;
  width?: string;
  height?: string;
  loading?: string;
  role?: string;
  ariaHidden?: string;
  ariaLabel?: string;
  ariaLabelledby?: string;
  title?: string;
}> {
  const images: Array<{
    src: string;
    alt: string;
    hasAlt: boolean;
    width?: string;
    height?: string;
    loading?: string;
    role?: string;
    ariaHidden?: string;
    ariaLabel?: string;
    ariaLabelledby?: string;
    title?: string;
  }> = [];
  $("img").each((_, el) => {
    const alt = $(el).attr("alt");
    images.push({
      src: $(el).attr("src") ?? "",
      alt: alt ?? "",
      // Whether the alt attribute is present at all. Distinguishes an
      // intentionally empty `alt=""` (decorative) from a missing attribute.
      hasAlt: alt !== undefined,
      // An absent attribute adds no key.
      ...optionalAttr("width", $(el).attr("width")),
      ...optionalAttr("height", $(el).attr("height")),
      ...optionalAttr("loading", $(el).attr("loading")),
      ...optionalAttr("role", $(el).attr("role")),
      ...optionalAttr("ariaHidden", $(el).attr("aria-hidden")),
      // The accname 1.1 text-alternative sources that outrank `alt`, plus the
      // `title` fallback HTML-AAM maps below it.
      ...optionalAttr("ariaLabel", $(el).attr("aria-label")),
      ...optionalAttr("ariaLabelledby", $(el).attr("aria-labelledby")),
      ...optionalAttr("title", $(el).attr("title")),
    });
  });
  return images;
}

/**
 * Escapes characters that have special meaning inside a CSS attribute selector value.
 * Prevents attribute values with quotes or backslashes from breaking selector parsing.
 */
export function escapeAttrValue(val: string): string {
  return val.replace(/(["\\])/g, "\\$1");
}

export function extractForms($: CheerioAPI): Array<{
  action: string;
  method: string;
  inputs: Array<{
    name: string;
    type: string;
    label?: string;
    required: boolean;
  }>;
}> {
  const labels = createExplicitLabelLookup($);
  const forms: Array<{
    action: string;
    method: string;
    inputs: Array<{
      name: string;
      type: string;
      label?: string;
      required: boolean;
    }>;
  }> = [];
  $("form").each((_, formEl) => {
    const inputs: Array<{
      name: string;
      type: string;
      label?: string;
      required: boolean;
    }> = [];
    $(formEl)
      .find("input, select, textarea")
      .each((_j, inputEl) => {
        const id = $(inputEl).attr("id");
        const label = labels.text(id);
        /* v8 ignore next -- matched form controls always expose `tagName`; the `?? 'input'` guard is unreachable. */
        const tagName = $(inputEl).prop("tagName")?.toLowerCase() ?? "input";
        inputs.push({
          name: $(inputEl).attr("name") ?? "",
          type:
            tagName === "input" ? ($(inputEl).attr("type") ?? "text") : tagName,
          ...(label !== undefined && { label }),
          required: $(inputEl).attr("required") !== undefined,
        });
      });
    forms.push({
      action: $(formEl).attr("action") ?? "",
      method: ($(formEl).attr("method") ?? "GET").toUpperCase(),
      inputs,
    });
  });
  return forms;
}

export function extractInternalLinks($: CheerioAPI, domain: string): string[] {
  const seen = new Set<string>();
  $("a[href]").each((_, el) => {
    const href = $(el).attr("href");
    if (!href) return;
    try {
      const url = new URL(href, `https://${domain}`);
      if (url.hostname === domain || url.hostname.endsWith(`.${domain}`)) {
        seen.add(url.href);
      }
    } catch {
      // Ignore invalid URLs
    }
  });
  return [...seen];
}

export function extractNavLinks($: CheerioAPI): string[] {
  const links: string[] = [];
  $("nav a[href]").each((_, el) => {
    const href = $(el).attr("href");
    if (href) {
      links.push(href);
    }
  });
  return links;
}

export function extractScripts($: CheerioAPI): Array<{
  src?: string;
  async: boolean;
  defer: boolean;
  type?: string;
  isModule: boolean;
  noModule: boolean;
  inline: boolean;
}> {
  const scripts: Array<{
    src?: string;
    async: boolean;
    defer: boolean;
    type?: string;
    isModule: boolean;
    noModule: boolean;
    inline: boolean;
  }> = [];
  $("script").each((_, el) => {
    const src = $(el).attr("src") ?? undefined;
    const type = $(el).attr("type") ?? undefined;
    scripts.push({
      ...(src !== undefined && { src }),
      async: $(el).attr("async") !== undefined,
      defer: $(el).attr("defer") !== undefined,
      ...(type !== undefined && { type }),
      isModule: type === "module",
      noModule: $(el).attr("nomodule") !== undefined,
      inline: src === undefined,
    });
  });
  return scripts;
}

export function extractStylesheetUrls($: CheerioAPI): string[] {
  const urls: string[] = [];
  $('link[rel="stylesheet"]').each((_, el) => {
    const href = $(el).attr("href");
    if (href) {
      urls.push(href);
    }
  });
  return urls;
}

// ── Page Type Detection ───────────────────────────────────────

/**
 * Legacy return shape. The final argument remains accepted for callers, but
 * scan order no longer determines the purpose of the same page.
 */
export function detectPageType(
  url: string,
  $: CheerioAPI,
  jsonLd: object[],
  meta: Record<string, string>,
  _isFirstPage: boolean,
): PageType {
  return classifyPage(url, $, jsonLd, meta).type;
}

/** An operator's declaration is a precise claim about the page's purpose. */
export function declaredPageClassification(type: PageType): PageClassification {
  return {
    type,
    source: PageTypeSource.Declared,
    confidence: ClassificationConfidence.Strong,
    signals: [`declared:${type}`],
  };
}

/** Purpose evidence, separate from the audit's own feature or artifact guards. */
export function classifyPage(
  url: string,
  $: CheerioAPI,
  structuredData: object[],
  meta: Record<string, string>,
): PageClassification {
  const pathname = new URL(url).pathname.toLowerCase();
  const result = (
    type: PageType,
    confidence: PageClassification["confidence"],
    signals: string[],
  ): PageClassification => ({
    type,
    source: PageTypeSource.Detected,
    confidence,
    signals: [...new Set(signals)].sort(),
  });
  if (pathname === "/")
    return result(PageType.Homepage, ClassificationConfidence.Strong, [
      "root-path",
    ]);
  if (isSubpathHome(url, $))
    return result(PageType.Homepage, ClassificationConfidence.Strong, [
      "mounted-home-links",
    ]);
  if (isLocaleRoot(url, pathname, $))
    return result(PageType.Homepage, ClassificationConfidence.Strong, [
      "locale-root",
    ]);

  const cards = outermostCards($);
  const product = productSignals(pathname, $, structuredData, meta, cards);
  const category = categorySignals(pathname, $, structuredData, cards);
  const article: string[] = [];
  if ((meta["og:type"] ?? "").trim().toLowerCase() === "article")
    article.push("article-open-graph");
  // An article card has no primary heading and must not classify its container.
  // No author, date, Article schema or article URL is required by this path.
  const articles = $("main article, body > article").filter(
    (_, el) =>
      $(el).parents("article").length === 0 && !hiddenFromReaders($, el),
  );
  const paragraphs = articles
    .find("p")
    .filter(
      (_, el) => !hiddenFromReaders($, el) && $(el).text().trim().length > 0,
    );
  if (
    articles.length === 1 &&
    articles.find("h1").filter((_, el) => !hiddenFromReaders($, el)).length ===
      1 &&
    paragraphs.length >= 2 &&
    paragraphs.text().trim().length >= 200
  )
    article.push("primary-article-prose");
  if (hasJsonLdType(structuredData, ["Article", "NewsArticle", "BlogPosting"]))
    article.push("article-schema-hint");

  // A collection page often declares one Product, with an AggregateOffer and
  // rating, beside its grid. Schema alone does not outrank a grid of cards;
  // Open Graph and the page's own buy controls do.
  const grid = category.includes("product-grid");
  const strongProduct = product.some(
    (s) =>
      s === "product-open-graph" ||
      (s === "product-schema-primary" && !grid) ||
      s === "purchase-controls",
  );
  const strongArticle = article.some((s) => s !== "article-schema-hint");
  if (strongProduct && strongArticle)
    return result(PageType.General, ClassificationConfidence.Unknown, [
      ...product,
      ...category,
      ...article,
      "conflicting-purpose",
    ]);
  if (strongArticle)
    return result(PageType.Article, ClassificationConfidence.Strong, article);
  // The page's own product evidence outranks a grid. Card buy controls and
  // recommendation rails never reach `product`, so a listing whose cards
  // carry prices stays a listing, and a product page with a rail of
  // related items stays a product page.
  if (strongProduct)
    return result(PageType.Product, ClassificationConfidence.Strong, product);
  if (grid)
    return result(PageType.Category, ClassificationConfidence.Hint, category);
  if (product.length > 0)
    return result(PageType.Product, ClassificationConfidence.Hint, product);
  if (category.length > 0)
    return result(PageType.Category, ClassificationConfidence.Hint, category);
  if (article.length > 0)
    return result(PageType.Article, ClassificationConfidence.Hint, article);
  return result(PageType.General, ClassificationConfidence.Unknown, []);
}

/**
 * A path made only of locale segments, optionally ending in `home` or
 * `index`: `/us/`, `/us/en`, `/en-gb/`, `/de_de/`, `/en/home/`. A two-letter
 * segment is also a plausible section name (`/tv/`, `/en/tv/`), and a
 * multilingual store puts hreflang alternates on every page, so neither the
 * path nor the presence of alternates decides. The hreflang codes do: every
 * segment of a locale root names a language or region its alternates declare
 * (`/us/en/` beside `en-US`), while a section adds a segment no code names
 * (`tv` in `/en/tv/` beside `en` and `de`). Comparing segments between
 * alternates cannot decide it: `/us/en/` beside `/ca/en/` has the same shape
 * as `/en/tv/` beside `/de/tv/`.
 */
const LOCALE_ROOT =
  /^(?:\/[a-z]{2}(?:[-_][a-z]{2,4})?)+(?:\/(?:home|index)(?:\.html?)?)?\/?$/;

/** The language and region parts of a locale-root path: `/us/en-gb/home/` gives us, en, gb. */
function localeParts(pathname: string): string[] {
  return pathname
    .replace(/\/(?:home|index)(?:\.html?)?\/?$/, "")
    .split(/[/_-]/)
    .filter(Boolean);
}

function isLocaleRoot(url: string, pathname: string, $: CheerioAPI): boolean {
  if (!LOCALE_ROOT.test(pathname)) return false;
  const page = new URL(url);
  const declared = new Set<string>();
  let siblings = 0;
  for (const el of $('link[rel~="alternate"][hreflang]').toArray()) {
    const code = ($(el).attr("hreflang") ?? "").trim().toLowerCase();
    // `x-default` names no locale, and some sites point it at `/` everywhere.
    if (code === "" || code === "x-default") continue;
    const parts = code.split(/[-_]/);
    for (const part of parts) declared.add(part);
    let href: URL;
    try {
      href = new URL($(el).attr("href") ?? "", page);
    } catch {
      continue;
    }
    const path = href.pathname.toLowerCase();
    // A same-origin `/` alternate is what a site with lazy hreflang emits on
    // every page, so only another host's root counts as a sibling root.
    if (path === "/") {
      if (href.host !== page.host) siblings++;
    } else if (
      LOCALE_ROOT.test(path) &&
      localeParts(path).every((part) => parts.includes(part))
    )
      siblings++;
  }
  return (
    siblings >= 2 && localeParts(pathname).every((part) => declared.has(part))
  );
}

/** A same-origin path with a trailing `index.html` folded into its directory. */
function directoryPath(pathname: string): string {
  return pathname.replace(/\/index\.html?$/i, "/");
}

/**
 * Whether the scanned page is the root of a site mounted under a subpath.
 *
 * A path of exactly `/` is not the only homepage. A GitHub project site lives
 * at `/<project>/`, a store at `/shop/`, a docs portal at `/docs/`, a locale
 * at `/en-us/`. Reading such a root as a general page runs article checks on a
 * homepage. The path alone cannot tell a mounted site's root from a section of
 * a larger site (`/blog/`), so the page's own links decide:
 *
 * - its header's first same-origin link — the logo or "home" link — points
 *   back at this path, or
 * - every same-origin link on the page stays under this path, with at least
 *   three distinct paths so a near-empty page proves nothing.
 *
 * A section page fails both: its logo links to `/` and its menu leaves the
 * section. Only a directory path qualifies; `/shop` without a slash is a page,
 * not a mount point.
 */
function isSubpathHome(url: string, $: CheerioAPI): boolean {
  let page: URL;
  try {
    page = new URL(url);
  } catch {
    return false;
  }
  const base = directoryPath(page.pathname);
  if (base === "/" || !base.endsWith("/")) return false;

  const documentBase = resolveDocumentBase($, page);
  const internalPath = (href: string | undefined): string | undefined => {
    if (!href) return undefined;
    let target: URL;
    try {
      target = new URL(href, documentBase);
    } catch {
      return undefined;
    }
    if (target.origin !== page.origin) return undefined;
    if (
      target.href.includes("#") &&
      target.pathname === page.pathname &&
      target.search === page.search
    )
      return undefined;
    const path = directoryPath(target.pathname);
    // `/project` and `/project/` name the same mount point.
    return `${path}/` === base ? base : path;
  };

  let homeLink: string | undefined;
  $("header, [role='banner']")
    // A header inside sectioning content names that section, not the site.
    .filter(
      (_, el) =>
        $(el).parents("article, aside, main, nav, section").length === 0,
    )
    .find("a[href]")
    .each((_, el) => {
      homeLink = internalPath($(el).attr("href"));
      return homeLink === undefined; // stop at the first same-origin link
    });
  if (homeLink === base) return true;

  const internal = new Set<string>();
  $("a[href]").each((_, el) => {
    const path = internalPath($(el).attr("href"));
    if (path !== undefined) internal.add(path);
  });
  return internal.size >= 3 && [...internal].every((p) => p.startsWith(base));
}

const PRODUCT_SCHEMA_TYPES = [
  "Product",
  "ProductGroup",
  "IndividualProduct",
  "ProductModel",
];
const LISTING_SCHEMA_TYPES = [
  "CollectionPage",
  "ItemList",
  "OfferCatalog",
  "ProductCollection",
];
/** One product's card in a listing or rail. Shared with the aside audit. */
export const PRODUCT_CARD_SELECTOR =
  '[class*="product-card"], [class*="product-item"], [class*="product-tile"], [data-product-id]';
/** Cards plus the direct children of a grid, however a theme names them. */
const LISTING_CARD_SELECTOR = `${PRODUCT_CARD_SELECTOR}, [class*="product-grid"] > *, [class*="product-list"] > *`;
/**
 * A whole class token that names a product results container. A substring
 * test would also match `product-list__title` or `product-listing-links`.
 */
const PRODUCT_GRID_TOKEN =
  /^products?-(?:grid|list)(?:[-_]{1,2}(?:container|wrapper|inner|items))?$/i;
export const PRICE_SELECTOR =
  '[class*="product-price"], [class*="product__price"], [itemprop="price"], [data-price], .price';
export const CART_MARKER_SELECTOR =
  '[class*="add-to-cart"], [id*="add-to-cart"], [data-action="add-to-cart"]';
const ADD_TO_CART_SELECTOR = `${CART_MARKER_SELECTOR}, button:contains("Add to Cart"), button:contains("Add to Bag")`;

/**
 * Class or id words that mark a region as supporting content beside the
 * page's purpose: recommendation rails, recently viewed items, carousels.
 * A product page routinely carries one, and its cards and dots say nothing
 * about whether the page itself is a listing.
 */
const SECONDARY_REGION =
  /recommend|related|recently|upsell|up-sell|cross-?sell|also-(?:like|bought|viewed)|you-may|carousel|slider|swiper|slick/i;

/**
 * The walk stops below `<main>` and `<body>`: a theme class such as
 * `has-slider` on a page-wide wrapper says nothing about one region.
 */
function inSecondaryRegion($: CheerioAPI, el: Element): boolean {
  return [el, ...$(el).parentsUntil("main, body").toArray()].some(
    (node) =>
      node.tagName === "aside" ||
      SECONDARY_REGION.test(
        `${$(node).attr("class") ?? ""} ${$(node).attr("id") ?? ""}`,
      ),
  );
}

/** Outermost card matches: a card's parts often repeat the card class. */
function outermostCards($: CheerioAPI): Element[] {
  const matches = $(LISTING_CARD_SELECTOR).toArray();
  const set = new Set(matches);
  // A grid's direct child may wrap a whole row or a second grid. Prefer
  // independent cards inside it only when they establish a primary grid.
  // Count whole card tokens so tile-image, tile-price etc. cannot form a grid.
  const explicit =
    ".product-card, .product-item, .product-tile, [data-product-id]";
  const wrappers = new Set(
    matches.filter(
      (el) =>
        !$(el).is(PRODUCT_CARD_SELECTOR) &&
        ($(el).parent().attr("class") ?? "")
          .split(/\s+/)
          .some((token) => PRODUCT_GRID_TOKEN.test(token)) &&
        !$(el).closest("nav, header, footer, [role=navigation]").length,
    ),
  );
  const counts = new Map<Element, number>();
  const cards = new Set(wrappers.size ? $(explicit).toArray() : []);
  for (const card of cards) {
    const parents = $(card).parents().toArray();
    if (parents.some((p) => cards.has(p)) || inSecondaryRegion($, card))
      continue;
    for (const parent of parents) {
      if (!wrappers.has(parent)) continue;
      const count = (counts.get(parent) ?? 0) + 1;
      counts.set(parent, count);
      if (count === 3) set.delete(parent);
    }
  }
  return matches.filter(
    (el) =>
      set.has(el) &&
      !$(el)
        .parents()
        .toArray()
        .some((p) => set.has(p)),
  );
}

/**
 * Product cards in the page's own content. A card's parts often repeat the
 * card class (`product-tile-image`, `product-tile-price`), so only the
 * outermost match counts, and cards in a secondary region do not count.
 */
function primaryProductCards($: CheerioAPI, cards: Element[]): Element[] {
  return cards.filter((el) => !inSecondaryRegion($, el));
}

/**
 * Cards that sit in a listing: every card in a secondary region, and every
 * primary card once the page has two or more of them, however deeply the
 * grid wraps each card. A lone element marked as a product, such as a PDP's
 * main section carrying `data-product-id`, is the page's own product, and so
 * is a card that holds the page's visible `<h1>`.
 */
function listingCards($: CheerioAPI, cards: Element[]): Element[] {
  const primary = primaryProductCards($, cards);
  const secondary = cards.filter((el) => inSecondaryRegion($, el));
  const holdsTitle = (card: Element) =>
    $(card)
      .find("h1")
      .toArray()
      .some((h1) => !hiddenFromReaders($, h1));
  const listed =
    primary.length >= 2 ? primary.filter((c) => !holdsTitle(c)) : [];
  return [...secondary, ...listed];
}

function productSignals(
  pathname: string,
  $: CheerioAPI,
  jsonLd: object[],
  meta: Record<string, string>,
  candidates: Element[],
): string[] {
  const signals: string[] = [];
  // One top-level product entity describes the page; several describe a list.
  const productEntities = countJsonLdType(jsonLd, PRODUCT_SCHEMA_TYPES);
  if (productEntities > 0) signals.push("product-schema-hint");
  if (productEntities === 1 && !hasJsonLdType(jsonLd, LISTING_SCHEMA_TYPES))
    signals.push("product-schema-primary");

  // og:type = product or product.item
  const ogType = (meta["og:type"] ?? "").toLowerCase();
  if (
    ogType === "product" ||
    ogType === "product.item" ||
    ogType === "og:product"
  ) {
    signals.push("product-open-graph");
  }

  // URL patterns common in ecommerce product pages
  if (
    /\/(product|products|p|item|dp|gp\/product|shop\/[^/]+\/[^/]+)\/[^/]+/i.test(
      pathname,
    ) ||
    /\/(product|item|sku)-[a-z0-9-]+/i.test(pathname)
  ) {
    signals.push("product-url-hint");
  }

  // HTML signals: add-to-cart button/form, price elements. A buy button
  // inside a listing card or a recommendation rail buys that card's item,
  // not the page's, so only a control outside both counts.
  const cards = listingCards($, candidates);
  const ownControl = (el: Element) =>
    !cards.some((card) => card === el || $(card).find(el).length > 0) &&
    !inSecondaryRegion($, el);
  const hasAddToCart = $(ADD_TO_CART_SELECTOR).toArray().some(ownControl);
  const hasPrice = $(PRICE_SELECTOR).toArray().some(ownControl);

  if (hasAddToCart && hasPrice) {
    signals.push("purchase-controls");
  }

  return signals;
}

function categorySignals(
  pathname: string,
  $: CheerioAPI,
  jsonLd: object[],
  cards: Element[],
): string[] {
  const signals: string[] = [];
  // JSON-LD CollectionPage or ItemList schema
  if (hasJsonLdType(jsonLd, LISTING_SCHEMA_TYPES)) {
    signals.push("listing-schema-hint");
  }

  // URL patterns common in ecommerce category/listing pages
  if (
    /^\/(category|categories|c|collections?|shop|catalog|department|browse)(\/|$)/i.test(
      pathname,
    ) ||
    /^\/(men|women|kids|sale|new-arrivals|best-sellers)(\/|$)/i.test(pathname)
  ) {
    signals.push("listing-url-hint");
  }

  // HTML signals: product grid/list with multiple product cards
  const productCards = primaryProductCards($, cards);
  if (productCards.length >= 3) {
    signals.push("product-grid");
  }

  // Pagination and filters also occur on editorial indexes. Require multiple
  // primary product cards before treating these controls as commerce evidence.
  // Carousel dots page through a rail, not through results.
  const hasPagination = $(
    '[class*="pagination"], nav[aria-label*="pagination"], .pager, [class*="load-more"]',
  )
    .toArray()
    .some((el) => !inSecondaryRegion($, el));
  const hasFilterOrSort =
    $('[class*="filter"], [class*="facet"], [class*="sort-by"], [data-filter]')
      .length > 0;

  // A client-rendered listing serves its grid container empty; the container
  // still names product results, which an editorial index does not. A menu
  // or footer list with that name holds links, and a rendered grid holds
  // cards, which the card count above already covers.
  const hasProductGrid = $('[class*="product"]')
    .toArray()
    .some(
      (el) =>
        ($(el).attr("class") ?? "")
          .split(/\s+/)
          .some((token) => PRODUCT_GRID_TOKEN.test(token)) &&
        !inSecondaryRegion($, el) &&
        $(el).closest("nav, header, footer").length === 0 &&
        $(el).find("a[href]").length === 0,
    );

  if (
    (productCards.length >= 2 || hasProductGrid) &&
    hasPagination &&
    hasFilterOrSort
  ) {
    signals.push("pagination-filter-hint");
  }

  return signals;
}

function hasJsonLdType(jsonLd: object[], types: string[]): boolean {
  return countJsonLdType(jsonLd, types) > 0;
}

/** Top-level entities and `@graph` members of the given types. */
function countJsonLdType(jsonLd: object[], types: string[]): number {
  const wanted = new Set(types.map((type) => type.toLowerCase()));
  // Only top-level entities and @graph members describe purpose. Do not visit
  // nested related entities, and do not mutate the parsed evidence.
  const count = (node: unknown): number => {
    if (Array.isArray(node))
      return node.reduce((n, item) => n + count(item), 0);
    if (!node || typeof node !== "object") return 0;
    const obj = node as Record<string, unknown>;
    const declared = obj["@type"];
    const names = Array.isArray(declared) ? declared : [declared];
    // Case and a `www.` host are ignored: `"@type": "product"` under
    // `https://www.schema.org` is invalid markup for a consumer, but it still
    // says what the page is about. Audits that judge the markup stay strict.
    const own = names.some(
      (name) =>
        typeof name === "string" &&
        wanted.has(
          name
            .replace(/^https?:\/\/(?:www\.)?schema\.org\//i, "")
            .toLowerCase(),
        ),
    )
      ? 1
      : 0;
    return own + (Array.isArray(obj["@graph"]) ? count(obj["@graph"]) : 0);
  };
  return count(jsonLd);
}
