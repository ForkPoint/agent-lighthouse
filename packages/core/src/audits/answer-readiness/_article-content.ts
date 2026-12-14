import type { PageContext } from "#core/check-context";

// Broad visible-date matcher. Covers: numeric DD/MM/YYYY & ISO YYYY-MM-DD
// (with optional time component, e.g. 2025-04-02T10:00:00Z — the old trailing
// \b broke right before the "T"), "Month DD, YYYY", UK/EU "DD Month YYYY",
// bare "Month YYYY", the 4-letter "Sept" abbreviation, and relative phrases
// ("3 days ago").
export const DATE_PATTERN =
  /\b(?:\d{4}[/-]\d{1,2}[/-]\d{1,2}(?:[T ]\d{2}:\d{2}(?::\d{2})?(?:\.\d+)?Z?)?|\d{1,2}[/-]\d{1,2}[/-]\d{2,4}|(?:January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sept?|Oct|Nov|Dec)\s+\d{1,2},?\s+\d{4}|\d{1,2}\s+(?:January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sept?|Oct|Nov|Dec)\s+\d{4}|(?:January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sept?|Oct|Nov|Dec)\s+\d{4}|\d+\s+(?:day|week|month|year)s?\s+ago)\b/i;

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
