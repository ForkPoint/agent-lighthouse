import { stripTrailingSlashes } from "#core/url-utils";
import type { AuditMeta, AuditResult } from "#core/types";
import { Audit } from "#core/audit";
import type { CheckContext, PageContext } from "#core/check-context";
import { weightForGrade } from "#core/scorer";
import { readSitemap } from "#core/gatherers/sitemap";
import {
  AuditTier,
  CheckPriority,
  EvidenceGrade,
  EvidenceKey,
  FixEffort,
  ScoreDisplayMode,
} from "#core/types";

const CAMPAIGN_PARAMETER = /^(utm_|fbclid$|gclid$|mc_cid$|mc_eid$)/i;

/**
 * One comparison key for both sides of the coverage check.
 *
 * The comparison tolerates common URL aliases. Preserve nondefault ports
 * and query parameters that can select a different document.
 */
function coverageKey(rawUrl: string, base?: string): string | null {
  try {
    const url = new URL(rawUrl, base);
    const hostname = url.hostname.toLowerCase().replace(/^www\./, "");
    const host = url.port ? `${hostname}:${url.port}` : hostname;
    // A stray `%` is legal in a path and throws in decodeURI. Discarding the
    // whole key left the page permanently uncovered, however the sitemap
    // spelled it; the raw path still compares equal on both sides.
    let decoded: string;
    try {
      decoded = decodeURI(url.pathname);
    } catch {
      decoded = url.pathname;
    }
    const path = stripTrailingSlashes(decoded).toLowerCase();
    const params = new URLSearchParams();
    for (const [key, value] of url.searchParams) {
      if (!CAMPAIGN_PARAMETER.test(key)) params.append(key, value);
    }
    const query = params.toString();
    return query ? `${host}${path}?${query}` : `${host}${path}`;
  } catch {
    return null;
  }
}

export class DiscoveryIndexCoverageAudit extends Audit {
  static override meta: AuditMeta = {
    id: "machine-discovery/discovery-index-coverage",
    category: "machine-discovery",
    title: "Scanned pages are listed in the sitemap",
    failureTitle: "Scanned pages are missing from the sitemap",
    description:
      "Checks whether the XML sitemap and its child sitemaps list the scanned pages.",
    scoreDisplayMode: ScoreDisplayMode.Ternary,
    weight: weightForGrade(EvidenceGrade.B, AuditTier.Scored),
    evidenceGrade: EvidenceGrade.B,
    tier: AuditTier.Scored,
    dossier:
      "docs/evidence/audits/machine-discovery/discovery-index-coverage.md",
    requires: [
      EvidenceKey.OriginReachable,
      EvidenceKey.UnblockedFetches,
      EvidenceKey.RenderedBody,
      EvidenceKey.SampleAdequate,
    ],
    defaultPriority: CheckPriority.Medium,
    guidance: {
      impact:
        "Search crawlers can use sitemap entries to discover pages for the indexes that power search and AI results.",
      fix: "List important pages in sitemap.xml or a child sitemap and configure your CMS or build tool to add new pages automatically.",
      code: "<url>\n  <loc>https://yoursite.com/missing-page</loc>\n  <lastmod>2026-01-01</lastmod>\n</url>",
      effort: FixEffort.Easy,
      docsUrl: "https://www.sitemaps.org/protocol.html",
      tags: ["sitemap", "discoverability"],
    },
  };

  /** A page's own keys: its URL plus its declared canonical, if any. */
  private pageKeys(page: PageContext): string[] {
    const keys = [coverageKey(page.url)];
    // v1 read `page.meta['canonical']`, which extractMetaTags never populates —
    // canonical is a <link>, so the fallback silently never ran.
    const canonical = page.$('link[rel="canonical"]').attr("href");
    if (canonical) keys.push(coverageKey(canonical, page.url));
    return keys.filter((k): k is string => k !== null);
  }

  async audit(ctx: CheckContext): Promise<AuditResult> {
    const expected = "Every scanned page appears in the XML sitemap";

    if (ctx.pages.length === 0) {
      return this.notApplicable(
        "No pages scanned; there is no coverage to check.",
        expected,
        "No pages scanned",
      );
    }

    const sitemap = await readSitemap(ctx);
    // sitemap-exists owns the artifact verdict. Coverage needs URL entries.
    if (sitemap.kind === "absent") {
      return this.notApplicable(
        sitemap.reason,
        expected,
        sitemap.incomplete
          ? "Sitemap coverage could not be established"
          : "No sitemap found",
      );
    }
    if (sitemap.kind === "malformed") {
      return this.notApplicable(sitemap.reason, expected, "Malformed sitemap");
    }

    const sitemapKeys = new Set<string>();
    if (sitemap.kind === "readable") {
      for (const entry of sitemap.tree.entries) {
        const key = coverageKey(entry.loc);
        if (key !== null) sitemapKeys.add(key);
      }
    }
    const incomplete =
      sitemap.kind === "readable" &&
      (sitemap.tree.truncated || sitemap.tree.scopeIncomplete);
    if (sitemapKeys.size === 0 && !incomplete) {
      return this.notApplicable(
        "No sitemap URLs to compare with the scanned pages.",
        expected,
        "No sitemap URL entries",
      );
    }

    const uncovered = ctx.pages
      .filter(
        (page) => !this.pageKeys(page).some((key) => sitemapKeys.has(key)),
      )
      .map((page) => page.url);
    const listed = `${uncovered.slice(0, 5).join(", ")}${uncovered.length > 5 ? ` (+${uncovered.length - 5} more)` : ""}`;

    // The walk caps entries and child sitemaps. A page missing from the part
    // it read may sit in the part it skipped: a large retailer whose product
    // sitemap fills the cap before the one-URL homepage sitemap was failed
    // for an unindexed homepage it lists. Absence from a partial read proves
    // nothing, so the verdict is declined rather than guessed.
    if (uncovered.length > 0 && incomplete) {
      return this.notApplicable(
        `${uncovered.length}/${ctx.pages.length} scanned page(s) were not found in the part of the sitemap this scan read. ${
          sitemap.kind === "readable" && sitemap.tree.offSiteRoots
            ? "robots.txt also declares a sitemap on another host, which the scan does not read,"
            : "The scan read only part of the sitemap — it hit its read limit or could not read a child sitemap —"
        } so the rest may list them.`,
        expected,
        `Not found in the partial sitemap read: ${listed}`,
      );
    }

    if (uncovered.length > 0) {
      const shown = `Missing from the sitemap: ${listed}`;
      const message = `${uncovered.length}/${ctx.pages.length} scanned page(s) are missing from the sitemap.`;

      if (uncovered.length / ctx.pages.length > 0.5) {
        return this.fail(message, expected, shown, {
          priority: CheckPriority.Medium,
          description:
            "Add the missing important pages to your sitemap to help search crawlers discover them.",
          code: `<url>\n  <loc>https://yoursite.com/missing-page</loc>\n  <lastmod>2026-01-01</lastmod>\n</url>`,
        });
      }

      return this.warn(message, expected, shown, {
        priority: CheckPriority.Low,
        description:
          "Add the missing important pages to your sitemap to help search crawlers discover them.",
        code: `<url>\n  <loc>https://yoursite.com/missing-page</loc>\n  <lastmod>2026-01-01</lastmod>\n</url>`,
      });
    }

    return this.pass(
      `All ${ctx.pages.length} scanned page(s) are listed in the sitemap.`,
      expected,
      `${ctx.pages.length} page(s) covered`,
    );
  }
}
