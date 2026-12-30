import type { AuditMeta, AuditResult } from "#core/types";
import { Audit } from "#core/audit";
import type { CheckContext } from "#core/check-context";
import { weightForGrade } from "#core/scorer";
import {
  MALFORMED_SITEMAP,
  NO_SITEMAP,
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

export class SitemapLastmodAudit extends Audit {
  static override meta: AuditMeta = {
    id: "machine-discovery/sitemap-lastmod",
    category: "machine-discovery",
    title: "Sitemap has lastmod dates",
    failureTitle: "Sitemap has lastmod dates",
    description:
      "AI crawlers use <lastmod> to decide which pages to re-index and which to skip. Without these dates, crawlers must re-fetch every page on every visit.",
    scoreDisplayMode: ScoreDisplayMode.Ternary,
    weight: weightForGrade(EvidenceGrade.A, AuditTier.Scored),
    evidenceGrade: EvidenceGrade.A,
    tier: AuditTier.Scored,
    dossier: "docs/evidence/audits/machine-discovery/sitemap-lastmod.md",
    requires: [EvidenceKey.OriginReachable, EvidenceKey.UnblockedFetches],
    defaultPriority: CheckPriority.Medium,
    guidance: {
      impact:
        "Without <lastmod> dates, AI crawlers must re-fetch every page on every visit because they cannot tell which pages have changed. This wastes crawl budget and delays indexing of your freshest content.",
      fix: "Add accurate <lastmod> dates to every <url> entry in your sitemap.xml. Update the date whenever the page content actually changes. Use ISO 8601 format (YYYY-MM-DD or full datetime).",
      code: "<url>\n  <loc>https://yoursite.com/page</loc>\n  <lastmod>2026-01-15</lastmod>\n</url>",
      effort: FixEffort.Easy,
      docsUrl: "https://www.sitemaps.org/protocol.html",
      tags: ["sitemap", "seo", "discoverability"],
    },
  };

  async audit(ctx: CheckContext): Promise<AuditResult> {
    const sitemap = await readSitemap(ctx);

    if (sitemap.kind === "absent" || sitemap.kind === "empty") {
      return this.notApplicable(
        NO_SITEMAP,
        "At least 80% of <url> entries have <lastmod>",
        "No sitemap entries found",
      );
    }

    if (sitemap.kind === "malformed") {
      return this.fail(
        MALFORMED_SITEMAP,
        "At least 80% of <url> entries have <lastmod>",
        "Malformed sitemap XML",
      );
    }

    // A text sitemap has no place for a date, so its rows are not undated rows.
    const datable = sitemap.tree.entries.filter(
      (entry) => entry.format !== SitemapFormat.Text,
    );
    if (datable.length === 0 && sitemap.tree.entries.length > 0) {
      return this.notApplicable(
        "The sitemap is a text file with one URL per line. That format cannot carry <lastmod> dates.",
        "At least 80% with <lastmod>",
        `Text sitemap with ${sitemap.tree.entries.length} URL(s)`,
      );
    }

    const total = datable.length;
    if (total === 0) {
      return this.notApplicable(
        NO_SITEMAP,
        "At least 80% with <lastmod>",
        "No <url> entries found",
      );
    }

    let withLastmod = 0;
    for (const entry of datable) {
      if (entry.lastmod) withLastmod++;
    }

    const ratio = withLastmod / total;

    // Too few dates in a small part says nothing about the files that did not
    // answer. A dead or malformed child does not excuse the part that was read.
    if (ratio < 0.8 && sitemap.tree.mostlyUnanswered) {
      return this.notApplicable(
        `At least half of the sitemap files gave no usable answer, so the share of dated entries was not established. The part that was read has <lastmod> on ${withLastmod} of ${total}.`,
        "At least 80% of <url> entries have <lastmod>",
        `${withLastmod}/${total} in a partial read`,
      );
    }

    if (ratio < 0.8) {
      return this.fail(
        `Only ${Math.round(ratio * 100)}% of URL entries have <lastmod> (${withLastmod}/${total}).`,
        "At least 80% of <url> entries have <lastmod>",
        `${withLastmod}/${total} (${Math.round(ratio * 100)}%)`,
        {
          priority: CheckPriority.Medium,
          description:
            "AI crawlers use <lastmod> to decide which pages to re-index and which to skip. Without these dates, crawlers must re-fetch every page on every visit, wasting bandwidth and slowing indexing.",
          code: `<url>\n  <loc>https://yoursite.com/page</loc>\n  <lastmod>2026-01-15</lastmod>\n</url>`,
        },
      );
    }

    return this.pass(
      `${Math.round(ratio * 100)}% of URL entries have <lastmod>.`,
      ">= 80% with <lastmod>",
      `${withLastmod}/${total} (${Math.round(ratio * 100)}%)`,
    );
  }
}
