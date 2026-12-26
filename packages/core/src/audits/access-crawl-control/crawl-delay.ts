import type { AuditMeta, AuditResult } from "#core/types";
import { Audit } from "#core/audit";
import type { CheckContext } from "#core/check-context";
import { parseRobotsTxt } from "./_robots-txt-helpers";
import { weightForGrade } from "#core/scorer";
import {
  AuditTier,
  CheckPriority,
  EvidenceGrade,
  EvidenceKey,
  FixEffort,
  ScoreDisplayMode,
} from "#core/types";

const EXPECTED = "If Crawl-delay is present, it is <= 10 seconds";

/**
 * The groups whose Crawl-delay Bingbot reads. Bing documents the consumer and
 * the cost: Bingbot honours Crawl-delay "whether it is defined in the most
 * specific set of directives or in the default one", it reads the bingbot,
 * then msnbot, then the wildcard group, and "crawling fewer pages may result
 * in getting less content indexed" (Bing Webmaster Blog, May 2012). The
 * 10-second line is Bing's: "We recommend against using any value higher than
 * 10" (Bing Webmaster Blog, August 2009). Anthropic's crawlers, CCBot and
 * YouBot also honour the directive, but no source says a long delay costs the
 * site anything with them, so their groups are not judged. Google, Amazonbot
 * and Applebot document that they ignore it. Matched on the product token.
 */
function readByBingbot(userAgent: string): boolean {
  const product = userAgent.trim().toLowerCase().split("/")[0] ?? "";
  return product === "*" || product === "bingbot" || product === "msnbot";
}

export class CrawlDelayAudit extends Audit {
  static override meta: AuditMeta = {
    id: "access-crawl-control/crawl-delay",
    category: "access-crawl-control",
    title: "Crawl-delay is reasonable",
    failureTitle: "Crawl-delay is reasonable",
    description:
      "Checks the Crawl-delay values Bingbot reads from robots.txt: the wildcard group and any bingbot or msnbot group. Bing documents that a long delay means fewer pages crawled and less content indexed, and recommends no value above 10. Groups for other crawlers are not judged.",
    scoreDisplayMode: ScoreDisplayMode.Ternary,
    weight: weightForGrade(EvidenceGrade.B, AuditTier.Scored),
    evidenceGrade: EvidenceGrade.B,
    tier: AuditTier.Scored,
    dossier: "docs/evidence/audits/access-crawl-control/crawl-delay.md",
    // Gate exemption: being refused is what this category reports.
    requires: [EvidenceKey.OriginReachable, EvidenceKey.UnblockedFetches],
    defaultPriority: CheckPriority.High,
    guidance: {
      impact:
        "Bingbot crawls at most one page per Crawl-delay window, so a large value caps how many pages it fetches in a day. Bing says crawling fewer pages may mean less content indexed, and recommends against any value higher than 10. Google, Amazonbot and Applebot ignore the directive.",
      fix: "Reduce the Crawl-delay in the wildcard, bingbot or msnbot group to 10 seconds or less, or remove it if your server can handle the crawl load. Bing Webmaster Tools' Crawl Control can shape Bingbot's rate by hour instead.",
      code: "User-agent: *\nCrawl-delay: 5",
      effort: FixEffort.Trivial,
      tags: ["robots-txt", "performance", "crawler-permissions"],
    },
  };

  audit(ctx: CheckContext): AuditResult {
    const robotsFile = ctx.rootFiles["/robots.txt"];

    // Absent artifact, absent verdict. The dossier records that Crawl-delay is
    // not part of RFC 9309 and that Google and Amazon ignore it, so neither a
    // missing robots.txt nor a robots.txt without the directive costs the site
    // anything. Only a value that is present can be judged.
    if (!robotsFile || robotsFile.status !== 200 || !robotsFile.body) {
      return this.notApplicable(
        "No robots.txt found, so there is no Crawl-delay to judge.",
        EXPECTED,
        "No robots.txt found",
      );
    }

    const groups = parseRobotsTxt(robotsFile.body);
    const delays = groups
      .filter((g) => g.crawlDelay !== undefined)
      .map((g) => ({ userAgent: g.userAgent, crawlDelay: g.crawlDelay! }));

    if (delays.length === 0) {
      return this.notApplicable(
        "robots.txt sets no Crawl-delay, so there is nothing to judge.",
        EXPECTED,
        "No Crawl-delay directives present",
      );
    }

    const judged = delays.filter((d) => readByBingbot(d.userAgent));
    if (judged.length === 0) {
      const other = delays
        .map((d) => `${d.userAgent}: ${d.crawlDelay}s`)
        .join(", ");
      return this.notApplicable(
        `robots.txt sets Crawl-delay only in groups Bingbot does not read (${other}). No source documents a cost for those values, so they are not judged.`,
        EXPECTED,
        `Crawl-delays outside Bingbot's groups only: ${other}`,
      );
    }

    const excessive = judged.filter((d) => d.crawlDelay > 10);

    if (excessive.length > 0) {
      const details = excessive
        .map((d) => `${d.userAgent}: ${d.crawlDelay}s`)
        .join(", ");
      return this.fail(
        `Excessive Crawl-delay values found: ${details}. Bingbot crawls at most one page per window of that length.`,
        EXPECTED,
        `Excessive delays: ${details}`,
        {
          priority: CheckPriority.High,
          description:
            "Bingbot reads the Crawl-delay in the wildcard, bingbot and msnbot groups and crawls at most one page per window of that length. Bing says crawling fewer pages may mean less content indexed and recommends against any value higher than 10. Reduce it to 10 seconds or less, or remove the directive if your server can handle the load.",
          code: "User-agent: *\nCrawl-delay: 5",
        },
      );
    }

    const allDetails = judged
      .map((d) => `${d.userAgent}: ${d.crawlDelay}s`)
      .join(", ");
    return this.pass(
      `Crawl-delay values are reasonable: ${allDetails}`,
      EXPECTED,
      `Crawl-delays: ${allDetails}`,
    );
  }
}
