import type { Element } from "domhandler";
import { scannerPath, scannerPermission } from "./gatherers/scanner-path";
import type { DomPageContext } from "./check-context";
import { productLinkRanker } from "./discover-product-link";
import type { FetchResult } from "./fetcher";
import { flatSitemapLocations, sitemapSiteRoot } from "./gatherers/sitemap";
import { resolveDocumentBase } from "./parser";
import { PageType } from "./types";

const MAX_LINKS = 2_000;
const MAX_URL_LENGTH = 2_048;
const SITEMAP_PATHS = ["/sitemap.xml", "/sitemap-index.xml"];

/** URL patterns only choose candidates. A fetched page supplies its own type. */
function candidateType(path: string): PageType | undefined {
  if (
    /\/(?:products?|p|item|dp)\/[^/]+$/i.test(path) ||
    /\/(?:product|item|sku)-[a-z0-9-]+$/i.test(path)
  ) {
    return PageType.Product;
  }
  if (
    /\/(?:blogs?|posts|articles|news|stories)\/(?:[^/]+\/)?[^/]+$/i.test(path)
  ) {
    return PageType.Article;
  }
  if (
    /\/(?:categories|category|c|collections?|department|browse)\/[^/]+$/i.test(
      path,
    ) ||
    /\/(?:shop|catalog|men|women|kids|sale|new-arrivals|best-sellers)$/i.test(
      path,
    )
  ) {
    return PageType.Category;
  }
  return undefined;
}

/**
 * Select at most one candidate per page type. Known homepage and sitemap
 * paths take precedence over contextual product links on the homepage.
 */
export function discoverRepresentativePages(
  homepage: DomPageContext,
  answeredUrl: string,
  rootFiles: Record<string, FetchResult>,
  seenUrls: ReadonlySet<string>,
): string[] {
  const base = URL.parse(answeredUrl);
  if (!base || base.username || base.password) return [];
  const permitted = scannerPermission(rootFiles["/robots.txt"]);
  if (!permitted) return [];

  const siteRoot = sitemapSiteRoot({
    url: base.href,
    pageType: homepage.pageType,
  });
  const scope = siteRoot ? new URL(siteRoot).pathname : "/";
  const selected = new Map<PageType, string>();
  const productLinks: { element: Element; path: string; url: URL }[] = [];
  const canVisit = (url: URL) =>
    !seenUrls.has(url.href.replace(/\/$/, "")) && permitted(url);
  const consider = (raw: string, resolveAgainst?: URL, element?: Element) => {
    if (!raw || raw.length > MAX_URL_LENGTH) return;
    const url = URL.parse(raw, resolveAgainst);
    if (
      !url ||
      url.origin !== base.origin ||
      url.protocol !== base.protocol ||
      url.username ||
      url.password ||
      url.search ||
      !url.pathname.startsWith(scope)
    ) {
      return;
    }
    const path = scannerPath(url.pathname);
    if (path === undefined) return;
    const type = candidateType(path.replace(/\/$/, ""));
    url.hash = "";
    if (type === undefined) {
      if (element && !selected.has(PageType.Product)) {
        productLinks.push({ element, path, url });
      }
      return;
    }
    if (selected.has(type) || !canVisit(url)) return;
    selected.set(type, url.href);
  };

  const $ = homepage.$;
  const documentBase = resolveDocumentBase($, base);
  $("a[href]").each((index, element) => {
    if (index >= MAX_LINKS || selected.size === 3) return false;
    if (
      !($(element).attr("rel") ?? "")
        .toLowerCase()
        .split(/\s+/)
        .includes("nofollow")
    )
      consider($(element).attr("href") ?? "", documentBase, element);
    return undefined;
  });
  for (const path of SITEMAP_PATHS) {
    if (selected.size === 3) break;
    const sitemap = rootFiles[path];
    if (!sitemap || URL.parse(sitemap.finalUrl)?.origin !== base.origin)
      continue;
    for (const loc of flatSitemapLocations(sitemap, MAX_LINKS)) {
      if (selected.size === 3) break;
      consider(loc);
    }
  }
  if (!selected.has(PageType.Product) && productLinks.length > 0) {
    const rank = productLinkRanker($);
    let bestRank = 0;
    for (const { element, path, url } of productLinks) {
      const score = rank(element, path);
      if (score <= bestRank || !canVisit(url)) continue;
      bestRank = score;
      selected.set(PageType.Product, url.href);
    }
  }
  return [...selected.values()];
}
