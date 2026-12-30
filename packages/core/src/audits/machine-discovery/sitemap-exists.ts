import type { AuditMeta, AuditResult } from "#core/types";
import { Audit } from "#core/audit";
import type { CheckContext } from "#core/check-context";
import { weightForGrade } from "#core/scorer";
import {
  MALFORMED_SITEMAP,
  SitemapFormat,
  readSitemap,
} from "#core/gatherers/sitemap";
import {
  AuditTier,
  CheckPriority,
  EvidenceGrade,
  EvidenceKey,
  FixEffort,
  ScoreDisplayMode,
} from "#core/types";

export class SitemapExistsAudit extends Audit {
  static override meta: AuditMeta = {
    id: "machine-discovery/sitemap-exists",
    category: "machine-discovery",
    title: "sitemap.xml exists",
    failureTitle: "sitemap.xml exists",
    description:
      "Search-index crawlers read your sitemap to discover pages without following links. Bing documents this for the index behind Copilot, and Google for the Search index that AI Overviews and AI Mode draw on. Without it, pages reachable only through deep links may be missed.",
    scoreDisplayMode: ScoreDisplayMode.Binary,
    weight: weightForGrade(EvidenceGrade.A, AuditTier.Scored),
    evidenceGrade: EvidenceGrade.A,
    tier: AuditTier.Scored,
    dossier: "docs/evidence/audits/machine-discovery/sitemap-exists.md",
    requires: [EvidenceKey.OriginReachable, EvidenceKey.UnblockedFetches],
    defaultPriority: CheckPriority.High,
    guidance: {
      impact:
        "Without a sitemap, search-index crawlers must discover your pages solely through link-following, which is slow and incomplete. Pages deep in your site hierarchy may never be found, so the Bing index behind Copilot and the Google Search index behind AI Overviews and AI Mode may not hold your full content.",
      fix: "Create a sitemap.xml at your site root containing all important pages, and list it in robots.txt with a Sitemap: line. Use a <urlset> with <url> entries for each page, including <loc> and <lastmod>. Most frameworks (Next.js, WordPress, etc.) can auto-generate sitemaps. A sitemap submitted only in Google Search Console or Bing Webmaster Tools is invisible to this scan; the robots.txt line makes it visible to every crawler.",
      code: '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n  <url>\n    <loc>https://yoursite.com/</loc>\n    <lastmod>2026-01-01</lastmod>\n    <priority>1.0</priority>\n  </url>\n</urlset>',
      effort: FixEffort.Easy,
      docsUrl: "https://www.sitemaps.org/protocol.html",
      tags: ["sitemap", "seo", "discoverability"],
    },
  };

  async audit(ctx: CheckContext): Promise<AuditResult> {
    const sitemap = await readSitemap(ctx);

    if (sitemap.kind === "absent") {
      if (sitemap.incomplete)
        return this.notApplicable(
          sitemap.reason,
          "A readable XML sitemap covering this site",
          "Sitemap coverage could not be established",
        );
      return this.fail(
        "No XML sitemap found for this site in robots.txt or at the conventional sitemap paths.",
        "HTTP 200 with valid XML containing <urlset> or <sitemapindex>",
        "No sitemap found for this site",
        {
          priority: CheckPriority.High,
          description:
            "Bing and Google read your sitemap to discover pages without following links, for the indexes behind Copilot and Google's AI features. Without it, pages reachable only through deep links may never be indexed there. Google notes that a small site, about 500 pages or fewer with thorough internal links, may not need one. A sitemap submitted only in Search Console or Bing Webmaster Tools is invisible to this scan: list it in robots.txt with a Sitemap: line.",
          code: `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n  <url>\n    <loc>https://yoursite.com/</loc>\n    <lastmod>2026-01-01</lastmod>\n    <priority>1.0</priority>\n  </url>\n</urlset>`,
        },
      );
    }

    if (sitemap.kind === "malformed") {
      return this.fail(
        MALFORMED_SITEMAP,
        "Valid XML with <urlset> or <sitemapindex>",
        "No <urlset> or <sitemapindex> found in response",
        {
          priority: CheckPriority.Critical,
          description:
            "Your sitemap file exists but crawlers cannot read it. Serve well-formed XML with a <urlset> or <sitemapindex> root element. The Sitemaps protocol also accepts an RSS or Atom feed, or a UTF-8 text file with one absolute URL per line and nothing else.",
          code: `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n  <url>\n    <loc>https://yoursite.com/</loc>\n    <lastmod>2026-01-01</lastmod>\n  </url>\n</urlset>`,
        },
      );
    }

    // Every row of a text or feed sitemap carries its format; XML rows do not.
    const format =
      sitemap.kind === "readable" &&
      sitemap.tree.entries.every((entry) => entry.format)
        ? sitemap.tree.entries[0]?.format
        : undefined;
    if (format) {
      return this.pass(
        "A sitemap exists in a format the Sitemaps protocol accepts.",
        "An XML sitemap, RSS or Atom feed, or text file of URLs",
        format === SitemapFormat.Text
          ? "Text sitemap found"
          : "RSS or Atom feed found",
      );
    }

    return this.pass(
      "XML sitemap exists with valid structure.",
      "Valid <urlset> or <sitemapindex>",
      sitemap.kind === "readable" && sitemap.tree.childSitemaps.length > 0
        ? "<sitemapindex> found"
        : "<urlset> found",
    );
  }
}
