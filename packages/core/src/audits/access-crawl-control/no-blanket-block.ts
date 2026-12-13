import type { AuditMeta, AuditResult } from "#core/types";
import { Audit } from "#core/audit";
import type { CheckContext } from "#core/check-context";
import { parseRobotsFile, isPathAllowed } from "#core/gatherers/robots";
import { weightForGrade } from "#core/scorer";
import {
  AuditTier,
  CheckPriority,
  EvidenceGrade,
  EvidenceKey,
  FixEffort,
  ScoreDisplayMode,
} from "#core/types";

export class NoBlanketBlockAudit extends Audit {
  static override meta: AuditMeta = {
    id: "access-crawl-control/no-blanket-block",
    category: "access-crawl-control",
    title: "No blanket AI block",
    failureTitle: "No blanket AI block",
    description:
      "Checks whether the wildcard group in robots.txt prevents crawlers that use it from fetching the site root.",
    scoreDisplayMode: ScoreDisplayMode.Ternary,
    weight: weightForGrade(EvidenceGrade.B, AuditTier.Scored),
    evidenceGrade: EvidenceGrade.B,
    tier: AuditTier.Scored,
    dossier: "docs/evidence/audits/access-crawl-control/no-blanket-block.md",
    // Gate exemption: being refused is what this category reports.
    requires: [EvidenceKey.OriginReachable, EvidenceKey.UnblockedFetches],
    defaultPriority: CheckPriority.Critical,
    guidance: {
      impact:
        "A wildcard block can prevent search crawlers from reading the homepage. Named groups may grant different access.",
      fix: "If you want crawlers using the wildcard group to read the homepage, allow the root while retaining intentional path restrictions.",
      code: "User-agent: *\nAllow: /\nDisallow: /api/\nDisallow: /admin/\nDisallow: /internal/",
      effort: FixEffort.Trivial,
      docsUrl:
        "https://developers.google.com/search/docs/crawling-indexing/robots/intro",
      tags: ["robots-txt", "critical", "crawler-permissions"],
    },
  };

  audit(ctx: CheckContext): AuditResult {
    const robotsFile = ctx.rootFiles["/robots.txt"];

    const expected = "The wildcard group allows access to /";
    if (!robotsFile || robotsFile.status !== 200) {
      return this.notApplicable(
        "The scan could not verify the wildcard rule in robots.txt.",
        expected,
        robotsFile && robotsFile.status > 0
          ? `robots.txt returned HTTP ${robotsFile.status}`
          : "The scan recorded no response for robots.txt",
      );
    }

    const { groups, sitemaps } = parseRobotsFile(robotsFile.body);
    if (!groups.length && !sitemaps.length) {
      return this.notApplicable(
        "The response at /robots.txt contains no recognizable crawl rules or sitemap.",
        expected,
        "No user-agent groups or sitemap directives",
      );
    }
    // Group selection and longest-match resolution both come from the shared
    // RFC 9309 gatherer: `isPathAllowed` picks the `*` groups itself, so the
    // audit no longer filters and flattens the rule list by hand.
    const blocked = !isPathAllowed(groups, "*", "/");

    if (blocked) {
      return this.fail(
        "The wildcard group in robots.txt blocks access to the site root. Named groups may allow it.",
        expected,
        "The wildcard rules disallow /",
        {
          priority: CheckPriority.Critical,
          description:
            "Check whether the block is intentional. To let crawlers using the wildcard group read the homepage, allow the root while retaining any path restrictions.",
        },
      );
    }

    return this.pass(
      "No blanket Disallow: / found for User-agent: *.",
      expected,
      "Wildcard user-agent does not block all paths",
    );
  }
}
