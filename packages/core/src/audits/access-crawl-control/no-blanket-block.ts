import type { AuditMeta, AuditResult } from "#core/types";
import { Audit } from "#core/audit";
import type { CheckContext } from "#core/check-context";
import {
  disputedRootBlock,
  isPathAllowed,
  persistentRobotsServerError,
  readRobotsPermissions,
} from "#core/gatherers/robots";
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

  async audit(ctx: CheckContext): Promise<AuditResult> {
    const expected = "The wildcard group allows access to /";
    const read = readRobotsPermissions(ctx.rootFiles["/robots.txt"]);
    if (!read.ok) {
      const serverError = await persistentRobotsServerError(ctx);
      if (serverError !== undefined)
        return this.warn(
          `robots.txt answered a server error twice during the scan (HTTP ${serverError}). Google stops crawling a site in this state at first, then uses the last good copy it has for up to 30 days.`,
          expected,
          `robots.txt returned HTTP ${serverError} on two reads`,
          {
            priority: CheckPriority.High,
            description:
              "Make /robots.txt answer 200 with your rules, or 404 if you have none. RFC 9309 tells crawlers to assume a complete disallow while the file answers a server error. Crawlers differ: Amazon documents that its bots act as if the file does not exist.",
          },
        );
      return this.notApplicable(
        "The scan could not verify the wildcard rule in robots.txt.",
        expected,
        read.found,
      );
    }
    const { groups } = read;
    // Group selection and longest-match resolution both come from the shared
    // RFC 9309 gatherer: `isPathAllowed` picks the `*` groups itself, so the
    // audit no longer filters and flattens the rule list by hand.
    const blocked = !isPathAllowed(groups, "*", "/");

    const disputed = disputedRootBlock(groups, "*");
    if (disputed) {
      return this.warn(
        `Parsers disagree on whether the wildcard group blocks the site root. ${disputed}`,
        expected,
        "The wildcard group takes a Disallow for / from the group below it",
        { priority: CheckPriority.High },
      );
    }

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
