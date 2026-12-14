import type { DomPageContext } from "#core/check-context";

export const JSON_LD_REPAIR =
  "Fix the existing application/ld+json scripts first. Use a JSON object or array and check for trailing commas, unquoted keys, and missing brackets. Re-run the scan after correcting the markup.";

export function summarizeMalformedJsonLd(pages: DomPageContext[]): {
  count: number;
  message: string;
  firstPageUrl: string | undefined;
} {
  let count = 0;
  let firstPageUrl: string | undefined;
  const locations: string[] = [];
  for (const { url, malformedJsonLdScripts = [] } of pages) {
    if (malformedJsonLdScripts.length === 0) continue;
    firstPageUrl ??= url;
    count += malformedJsonLdScripts.length;
    for (const position of malformedJsonLdScripts) {
      if (locations.length === 4) break;
      locations.push(`script #${position} on ${url}`);
    }
  }
  const extra =
    count > locations.length ? `, +${count - locations.length} more` : "";
  const message = `${count} malformed JSON-LD ${count === 1 ? "script" : "scripts"} (${locations.join(", ")}${extra}).`;
  return { count, message, firstPageUrl };
}
