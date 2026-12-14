/**
 * What evidence each audit needs, derived from what its source reads.
 *
 * The requirement is a static property of the file: an audit that touches
 * `ctx.pages`, directly or through a page-fed gatherer, cannot say anything
 * true about a scan that fetched no readable page. Deriving it here — rather
 * than inferring it at runtime — keeps the declaration in the audit's own meta
 * where a reader finds it, and lets a build-time check refuse the drift.
 */
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import {
  auditSourceFiles,
  declaredIds,
  readsPagesDirectly,
} from "#core/tests/audit-sources";
import { EvidenceKey } from "#core/types";

export { auditSourceFiles, declaredIds, readsPagesDirectly };

/** Every evidence key, in the order they are declared in `scan-evidence.ts`. */
export const EVIDENCE_KEYS: readonly string[] = Object.values(EvidenceKey);

/** What an audit needs when it reads pages, and when it does not. */
const PAGE_FED_REQUIRES: readonly string[] = EVIDENCE_KEYS;
const ORIGIN_ONLY_REQUIRES: readonly string[] = [
  EvidenceKey.OriginReachable,
  EvidenceKey.UnblockedFetches,
];

/**
 * Which gatherers are fed by the sampled pages.
 *
 * The gatherer layer exists so audits do not touch `ctx.pages` directly, so a
 * pages-only grep would classify the best-behaved audits as safe and leave
 * them running blind on a shell scan. A gatherer missing from this map fails
 * the check — that is what keeps the map honest when one is added.
 */
export const GATHERER_EVIDENCE: Record<string, readonly string[]> = {
  commerce: PAGE_FED_REQUIRES,
  "css-rules": PAGE_FED_REQUIRES,
  extraction: PAGE_FED_REQUIRES,
  media: PAGE_FED_REQUIRES,
  pages: PAGE_FED_REQUIRES,
  "sampled-pages": PAGE_FED_REQUIRES,
  "structured-fields": PAGE_FED_REQUIRES,
  "text-metrics": PAGE_FED_REQUIRES,
  tokens: PAGE_FED_REQUIRES,
  "ua-parity": PAGE_FED_REQUIRES,
  author: ORIGIN_ONLY_REQUIRES,
  conditional: ORIGIN_ONLY_REQUIRES,
  currency: ORIGIN_ONLY_REQUIRES,
  discovery: ORIGIN_ONLY_REQUIRES,
  domains: ORIGIN_ONLY_REQUIRES,
  feeds: ORIGIN_ONLY_REQUIRES,
  "fetch-classify": ORIGIN_ONLY_REQUIRES,
  mcp: ORIGIN_ONLY_REQUIRES,
  openapi: ORIGIN_ONLY_REQUIRES,
  robots: ORIGIN_ONLY_REQUIRES,
  "scanner-path": ORIGIN_ONLY_REQUIRES,
  "content-signals": ORIGIN_ONLY_REQUIRES,
  "root-files": ORIGIN_ONLY_REQUIRES,
  rsl: ORIGIN_ONLY_REQUIRES,
  security: ORIGIN_ONLY_REQUIRES,
  sitemap: ORIGIN_ONLY_REQUIRES,
};

export interface GateExemption {
  drop: readonly string[];
  reason: string;
}

/**
 * The deliberate disagreements (design §7.4).
 *
 * The runner rejects an unread scan before this evidence gate applies. These
 * exemptions state what an audit still needs after that check. A shell or a
 * response envelope can hold the fact that an audit judges, so requiring
 * rendered text would delete that finding. Each entry names the keys dropped
 * from what the source would otherwise imply.
 */
export const GATE_EXEMPTIONS: Record<string, GateExemption> = {
  "content-extraction/server-rendered": {
    drop: [EvidenceKey.RenderedBody, EvidenceKey.SampleAdequate],
    reason:
      "A shell is what this audit reports. Gating it would delete the finding.",
  },
  "operability-safety/no-blocking-captcha": {
    drop: [
      EvidenceKey.OriginReachable,
      EvidenceKey.UnblockedFetches,
      EvidenceKey.RenderedBody,
      EvidenceKey.SampleAdequate,
    ],
    reason:
      "The runner rejects an unread scan first. On a readable response, wafProtection " +
      "can identify a captcha wall without rendered text or an adequate page sample.",
  },
  "access-crawl-control/no-bot-detection": {
    drop: [
      EvidenceKey.OriginReachable,
      EvidenceKey.UnblockedFetches,
      EvidenceKey.RenderedBody,
      EvidenceKey.SampleAdequate,
    ],
    reason:
      "The runner rejects an unread scan first. On a readable response, wafProtection " +
      "can identify a bot-defense product without rendered text or an adequate sample.",
  },
  "access-crawl-control/no-redirect-chains": {
    drop: [
      EvidenceKey.OriginReachable,
      EvidenceKey.UnblockedFetches,
      EvidenceKey.RenderedBody,
      EvidenceKey.SampleAdequate,
    ],
    reason:
      "The runner rejects an unread scan first. On a readable response, request and final " +
      "URLs prove the redirect chain without rendered text, an adequate page sample, or unblocked status.",
  },
  "access-crawl-control/no-nofollow": {
    drop: [EvidenceKey.RenderedBody, EvidenceKey.SampleAdequate],
    reason:
      'Reads `<meta name="robots">` and the X-Robots-Tag header. A body that renders no ' +
      "text still carries both.",
  },
  "access-crawl-control/robots-directives": {
    drop: [EvidenceKey.RenderedBody, EvidenceKey.SampleAdequate],
    reason:
      "Reads robots directives from meta tags and the X-Robots-Tag header, both served " +
      "whole by a page whose body is empty.",
  },
  "access-crawl-control/robots-ai-group-shadowing": {
    drop: [EvidenceKey.RenderedBody, EvidenceKey.SampleAdequate],
    reason:
      "The verdict comes from robots.txt. The scanned pages only contribute extra probe " +
      "paths, so a shell narrows the probe set without changing what is judged.",
  },
  "content-extraction/language-attribute": {
    drop: [EvidenceKey.RenderedBody, EvidenceKey.SampleAdequate],
    reason:
      "Reads the `lang` attribute on `<html>`, which is served before any body renders.",
  },
  "content-extraction/server-responsiveness": {
    drop: [EvidenceKey.RenderedBody, EvidenceKey.SampleAdequate],
    reason:
      "Measures TTFB from the response. A shell answers as fast or as slow as anything " +
      "else the origin serves.",
  },
  "answer-readiness/descriptive-urls": {
    drop: [EvidenceKey.RenderedBody, EvidenceKey.SampleAdequate],
    reason:
      "Judges the URL strings of the pages the scan fetched. A URL is readable whether or " +
      "not the page behind it rendered text.",
  },
  "operability-safety/third-party-dom-write-blast-radius": {
    drop: [EvidenceKey.RenderedBody, EvidenceKey.SampleAdequate],
    reason:
      "Every origin the served HTML names is counted whether or not the body renders, and " +
      "a page that ships a vendor script statically is the case worth reporting. The audit " +
      "declines its own empty census on a shell rather than certifying one.",
  },
  "access-crawl-control/https-enabled": {
    drop: [
      EvidenceKey.OriginReachable,
      EvidenceKey.UnblockedFetches,
      EvidenceKey.RenderedBody,
      EvidenceKey.SampleAdequate,
    ],
    reason:
      "The runner rejects an unread scan first. Once a response is readable, the base URL " +
      "proves the transport without rendered text or an adequate page sample.",
  },
};

/** The `requires` array an audit source declares, or null when it has none. */
export function declaredRequires(source: string): string[] | null {
  const match = source.match(/^\s*requires:\s*\[([^\]]*)\]/m);
  if (!match) return null;
  return [...match[1]!.matchAll(/['"]([^'"]+)['"]/g)].map((m) => m[1]!);
}

/** Gatherer module names an audit imports. */
export function importedGatherers(source: string): string[] {
  return [...source.matchAll(/from\s+['"][^'"]*gatherers\/([a-z-]+)['"]/g)].map(
    (m) => m[1]!,
  );
}

/**
 * The a11y audits read every scanned page through `A11yBackedAudit`, which
 * lives in `operability-safety/_shared.ts` rather than under `gatherers/`.
 * Spreading its `base` is therefore a page read, and it is where those audits
 * declare `requires` once for all of them.
 */
export function usesA11yBase(source: string): boolean {
  return (
    /from\s+['"]\.\/_shared['"]/.test(source) && /\.\.\.base\b/.test(source)
  );
}

/**
 * The source of a same-folder base class the audit extends, if any.
 *
 * An audit written as `class X extends SomeBase` with `SomeBase` imported from
 * a sibling `./_name` module reads whatever that base reads. Without this, a
 * shared base that walks `ctx.pages` hides the page read from the check, and
 * the subclass looks like a root-file audit. Only a direct sibling import is
 * followed; anything further away goes through the gatherer layer.
 */
export function inheritedBaseSource(auditFile: string, source: string): string {
  const parents = [...source.matchAll(/\bextends\s+([A-Za-z_$][\w$]*)/g)].map(
    (m) => m[1]!,
  );
  const sources: string[] = [];
  for (const name of parents) {
    const from = new RegExp(
      `import\\s*\\{[^}]*\\b${name}\\b[^}]*\\}\\s*from\\s*['"]\\./(_[a-z0-9-]+)['"]`,
    ).exec(source);
    if (!from) continue;
    const file = join(dirname(auditFile), `${from[1]}.ts`);
    if (existsSync(file)) sources.push(readFileSync(file, "utf8"));
  }
  return sources.join("\n");
}

export interface ExpectedRequiresResult {
  expected: string[];
  unknownGatherers: string[];
  exemption: GateExemption | undefined;
}

/**
 * What an audit's `requires` should say, given what its source reads.
 *
 * Returns `{ expected, unknownGatherers, exemption }`. `expected` is already
 * exemption-adjusted, so a caller compares it to the declaration as-is.
 */
export function expectedRequires(
  source: string,
  id: string,
): ExpectedRequiresResult {
  const gatherers = importedGatherers(source);
  const unknownGatherers = gatherers.filter(
    (name) => !(name in GATHERER_EVIDENCE),
  );

  const keys = new Set(ORIGIN_ONLY_REQUIRES);
  if (readsPagesDirectly(source) || usesA11yBase(source)) {
    for (const key of PAGE_FED_REQUIRES) keys.add(key);
  }
  for (const name of gatherers) {
    for (const key of GATHERER_EVIDENCE[name] ?? []) keys.add(key);
  }

  const exemption = GATE_EXEMPTIONS[id ?? ""];
  const dropped = new Set(exemption?.drop ?? []);
  for (const key of dropped) keys.delete(key);

  const expected = EVIDENCE_KEYS.filter((key) => keys.has(key));
  return { expected, unknownGatherers, exemption };
}
