import type { Element } from "domhandler";
import type { PageContext } from "#core/check-context";
import { hiddenFromReaders, readerText } from "#core/dom-visibility";
import { graphNodesByType } from "#core/schema-fields";

const MONTHS = [
  "january",
  "february",
  "march",
  "april",
  "may",
  "june",
  "july",
  "august",
  "september",
  "october",
  "november",
  "december",
];
const MONTH_PATTERN =
  "(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)";
const ISO_DATE =
  /^(\d{4})[/-](\d{1,2})[/-](\d{1,2})(T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})?)?$/i;
const NUMERIC_DATE = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/;
const NAMED_DATE = new RegExp(
  String.raw`^(?:(${MONTH_PATTERN})\s+(\d{1,2}),?|(\d{1,2})\s+(${MONTH_PATTERN}),?)\s+(\d{4})$`,
  "i",
);
const DATE_TEXT = String.raw`(?:\d{4}[/-]\d{1,2}[/-]\d{1,2}(?:T[^\s]+)?|\d{1,2}[/-]\d{1,2}[/-]\d{4}|(?:${MONTH_PATTERN}\s+\d{1,2},?|\d{1,2}\s+${MONTH_PATTERN},?)\s+\d{4})`;

function isCalendarDate(year: number, month: number, day: number): boolean {
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  return (
    year > 0 && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
  );
}

export function asArticleDate(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined;
  const value = raw.trim();
  const iso = value.match(ISO_DATE);
  if (iso) {
    const [, year, month, day, time] = iso;
    if (!isCalendarDate(Number(year), Number(month), Number(day)))
      return undefined;
    if (
      time &&
      (!Number.isFinite(Date.parse(value)) || Number(time.slice(1, 3)) > 23)
    )
      return undefined;
    return value;
  }

  const numeric = value.match(NUMERIC_DATE);
  if (numeric) {
    const [, first, second, year] = numeric.map(Number);
    if (first === undefined || second === undefined || year === undefined)
      return undefined;
    return isCalendarDate(year, second, first) ||
      isCalendarDate(year, first, second)
      ? value
      : undefined;
  }

  const named = value.match(NAMED_DATE);
  if (named) {
    const monthName = (named[1] ?? named[4] ?? "").toLowerCase();
    const month = MONTHS.findIndex((entry) => entry.startsWith(monthName)) + 1;
    return isCalendarDate(Number(named[5]), month, Number(named[2] ?? named[3]))
      ? value
      : undefined;
  }
  return undefined;
}

const PUBLICATION_LABEL = /\b(?:published|posted)(?:\s+on)?\s*:?\s*$/i;
const UPDATE_LABEL =
  /\b(?:last\s+)?(?:updated|modified|revised)(?:\s+on)?\s*:?\s*$/i;

function findLabeledArticleDate(
  text: string,
  label: RegExp,
): string | undefined {
  const pattern = new RegExp(
    String.raw`${label.source.slice(0, -1)}(${DATE_TEXT})(?![\w/-])`,
    "gi",
  );
  for (const match of text.matchAll(pattern)) {
    const date = asArticleDate(match[1]);
    if (date) return date;
  }
  return undefined;
}

/**
 * Only run freshness checks on genuine article pages. Excludes XML sitemaps
 * (Shopify exposes `…/sitemap_products_1.xml` as an ordinary page) and other
 * non-HTML interstitials, which have no meaningful publication date.
 */
export function isArticleContentPage(p: PageContext): boolean {
  let pathname = "";
  try {
    pathname = new URL(p.url).pathname.toLowerCase();
  } catch {
    pathname = "";
  }
  if (pathname.endsWith(".xml")) return false;
  /* v8 ignore next -- FetchResult.body is typed as required string; null guard is defensive */
  const head = (p.fetchResult.body ?? "")
    .slice(0, 256)
    .trimStart()
    .toLowerCase();
  if (
    head.startsWith("<?xml") ||
    head.startsWith("<urlset") ||
    head.startsWith("<sitemapindex")
  ) {
    return false;
  }
  return true;
}

/** Types whose author and modification metadata the article audits inspect. */
export const ARTICLE_GRAPH_TYPES = [
  "Article",
  "BlogPosting",
  "NewsArticle",
  "WebPage",
  "TechArticle",
] as const;

interface DateObservation {
  value: string;
  source: string;
}

export function readArticleDate(
  p: PageContext,
  modified = false,
): DateObservation | undefined {
  const field = modified ? "dateModified" : "datePublished";
  const label = modified ? UPDATE_LABEL : PUBLICATION_LABEL;
  for (const node of graphNodesByType(
    p.structuredData ?? p.jsonLd,
    ARTICLE_GRAPH_TYPES,
  )) {
    const value = asArticleDate(node[field]);
    if (value) return { value, source: `structured data ${field}` };
  }

  const metaKeys = modified
    ? ["article:modified_time", "og:updated_time"]
    : ["article:published_time"];
  for (const key of metaKeys) {
    const value = asArticleDate(p.meta[key]);
    if (value) return { value, source: `meta ${key}` };
  }

  for (const el of p.$("time").toArray()) {
    if (hiddenFromReaders(p.$, el)) continue;
    const time = p.$(el);
    const previous = el.prev;
    const precedingText =
      previous && !hiddenFromReaders(p.$, previous) ? p.$(previous).text() : "";
    const explicitlyTyped = (time.attr("itemprop") ?? "")
      .split(/\s+/)
      .includes(field);
    if (!explicitlyTyped && !label.test(precedingText)) continue;

    const datetime = asArticleDate(time.attr("datetime"));
    if (datetime) return { value: datetime, source: "<time datetime>" };
    const visible = asArticleDate(time.text());
    if (visible) return { value: visible, source: "<time>" };
  }

  const body = p.$("body");
  const mainText = body
    .find("main")
    .toArray()
    .reduce((longest, node) => {
      const text = readerText(p.$, node);
      return text.length > longest.length ? text : longest;
    }, "");
  const content =
    mainText.trim() ||
    body
      .toArray()
      .map((node) => readerText(p.$, node))
      .join(" ");
  const visible = findLabeledArticleDate(content, label);
  return visible
    ? { value: visible, source: "visible date pattern" }
    : undefined;
}

const BYLINE_DATE_CLASS =
  /(?:^|[-_])(?:article|post|byline)[-_]+(?:content[-_]+)?date$/i;

/** The only `<time datetime>` in the element right after the page's title. */
function timesBesideTitle(page: PageContext): Element[] {
  return page
    .$("h1")
    .toArray()
    .flatMap((title) => {
      const next = page.$(title).next();
      const times = next.is("time[datetime]")
        ? next.toArray()
        : next.find("time[datetime]").toArray();
      return times.length === 1 ? times : [];
    });
}

/**
 * Dates in an article header or right under the title, and individually marked
 * article dates, can be ambiguous.
 */
export function findUnclassifiedBylineDate(
  page: PageContext,
): string | undefined {
  for (const element of [
    ...page.$("article > header time[datetime]").toArray(),
    ...timesBesideTitle(page),
  ]) {
    if (!readerText(page.$, element).trim()) continue;
    const time = page.$(element);
    const properties = `${time.attr("itemprop") ?? ""} ${time.attr("property") ?? ""}`;
    if (/\b(?:startDate|endDate)\b/.test(properties)) continue;

    const value = asArticleDate(time.attr("datetime"));
    if (value) return value;
  }
  for (const element of page.$('article [class*="date" i]').toArray()) {
    const classes = (page.$(element).attr("class") ?? "").split(/\s+/);
    if (!classes.some((name) => BYLINE_DATE_CLASS.test(name))) continue;

    const value = asArticleDate(readerText(page.$, element));
    if (value) return value;
  }
  return undefined;
}
