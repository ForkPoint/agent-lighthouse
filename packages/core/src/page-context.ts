import { parseBoundedHtml } from "./dom-work";
import type { DomPageContext } from "./check-context";
import { PageType, type PageClassification } from "./contracts";
import {
  extractJsonLdWithDiagnostics,
  extractMicrodata,
  extractRdfa,
  extractMetaTags,
  extractHeadLinks,
  classifyPage,
  declaredPageClassification,
} from "./parser";

/**
 * Whether a redirect took a declared page to one with another purpose. A shop
 * sends a retired product to its category or homepage, and the declaration was
 * about the product. A landing page whose purpose is unclear keeps it.
 */
function landedElsewhere(declared: PageType, landed: PageType): boolean {
  if (landed === declared) return false;
  return (
    landed === PageType.Homepage ||
    (declared === PageType.Product &&
      (landed === PageType.Category || landed === PageType.Article))
  );
}

/**
 * Parse inert HTML using the same extraction and classification for both sources.
 * `redirectedUrl` is the page that answered when a redirect moved the request.
 * Throws `DomWorkLimitError` when the page exceeds the DOM work limits.
 */
export function parsePageContext(
  url: string,
  html: string,
  forcedType?: PageType,
  maxAncestorSteps?: number,
  redirectedUrl?: string,
): DomPageContext & { classification: PageClassification } {
  const $ = parseBoundedHtml(html, maxAncestorSteps);
  const { blocks: jsonLd, malformedScriptPositions } =
    extractJsonLdWithDiagnostics($);
  const structuredData = [...jsonLd, ...extractMicrodata($), ...extractRdfa($)];
  const meta = extractMetaTags($);
  const landed =
    forcedType && redirectedUrl
      ? classifyPage(redirectedUrl, $, structuredData, meta)
      : undefined;
  const classification = !forcedType
    ? classifyPage(url, $, structuredData, meta)
    : landed && landedElsewhere(forcedType, landed.type)
      ? landed
      : declaredPageClassification(forcedType);
  return {
    url,
    pageType: classification.type,
    pageTypeSource: classification.source,
    classification,
    $,
    jsonLd,
    malformedJsonLdScripts: malformedScriptPositions,
    structuredData,
    meta,
    headLinks: extractHeadLinks($),
  };
}
