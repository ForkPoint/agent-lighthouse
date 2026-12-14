import { parseBoundedHtml } from "./dom-work";
import type { DomPageContext } from "./check-context";
import type { PageClassification, PageType } from "./contracts";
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
 * Parse inert HTML using the same extraction and classification for both sources.
 * Throws `DomWorkLimitError` when the page exceeds the DOM work limits.
 */
export function parsePageContext(
  url: string,
  html: string,
  forcedType?: PageType,
  maxAncestorSteps?: number,
): DomPageContext & { classification: PageClassification } {
  const $ = parseBoundedHtml(html, maxAncestorSteps);
  const { blocks: jsonLd, malformedScriptPositions } =
    extractJsonLdWithDiagnostics($);
  const structuredData = [...jsonLd, ...extractMicrodata($), ...extractRdfa($)];
  const meta = extractMetaTags($);
  const classification = forcedType
    ? declaredPageClassification(forcedType)
    : classifyPage(url, $, structuredData, meta);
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
