import type { AuditMeta } from "#core/types";
import type { CrawlerBot } from "./_robots-txt-helpers";
import { CrawlerBotAudit } from "./_crawler-bot-audit";
import { weightForGrade } from "#core/scorer";
import {
  AuditTier,
  CheckPriority,
  EvidenceGrade,
  EvidenceKey,
  FixEffort,
  NoticeKind,
  ScoreDisplayMode,
} from "#core/types";
import { CrawlerPurpose } from "./_robots-txt-helpers";

const SOURCE_URL =
  "https://developers.facebook.com/docs/sharing/webmasters/web-crawlers/";

export class MetaExternalFetcherAudit extends CrawlerBotAudit {
  static override meta: AuditMeta = {
    id: "access-crawl-control/meta-external-fetcher",
    category: "access-crawl-control",
    title: "Meta-ExternalFetcher allowed",
    failureTitle: "Meta-ExternalFetcher allowed",
    description:
      "Reads the robots.txt rules that apply to Meta-ExternalFetcher — its own group if it has one, otherwise the catch-all — and reports whether they let it fetch the site root. A named group is not required: under RFC 9309 §2.2.1 an open catch-all grants the same access.",
    scoreDisplayMode: ScoreDisplayMode.Informative,
    weight: weightForGrade(EvidenceGrade.C, AuditTier.Informative),
    evidenceGrade: EvidenceGrade.C,
    // Informative, not obsolete: Meta says this crawler "may bypass
    // robots.txt rules", a hedge rather than a documented refusal, so the
    // verdict is reported at weight 0 and never moves a score.
    tier: AuditTier.Informative,
    deprecated: {
      kind: NoticeKind.Unconsumed,
      notice:
        "No vendor documents obeying a Meta-ExternalFetcher group: Meta says the crawler fetches links at a user's request and may bypass robots.txt rules.",
      link: SOURCE_URL,
      replacement:
        "Use a User-agent: meta-externalagent group to manage Meta's training and indexing crawls, and control user-requested fetches at the server or CDN if needed.",
    },
    dossier:
      "docs/evidence/audits/access-crawl-control/meta-external-fetcher.md",
    // Gate exemption: being refused is what this category reports.
    requires: [EvidenceKey.OriginReachable, EvidenceKey.UnblockedFetches],
    defaultPriority: CheckPriority.Low,
    guidance: {
      impact:
        "A Disallow for Meta-ExternalFetcher may have no effect. Meta documents that the crawler fetches individual links at a user's request and may bypass robots.txt rules, so the rule is not a reliable control either way.",
      fix: "If the block was not intended, remove the Disallow rule that applies to Meta-ExternalFetcher. A named `User-agent: Meta-ExternalFetcher` group with `Allow: /` also lifts it, but under RFC 9309 §2.2.1 a named group replaces the catch-all for that bot, so copy into it every catch-all Disallow line Meta-ExternalFetcher should still obey.",
      code: "User-agent: Meta-ExternalFetcher\nAllow: /",
      effort: FixEffort.Trivial,
      docsUrl: SOURCE_URL,
      tags: ["robots-txt", "meta", "realtime", "crawler-permissions"],
    },
  };

  protected bot: CrawlerBot = {
    botName: "Meta-ExternalFetcher",
    displayName: "Meta-ExternalFetcher",
    category: CrawlerPurpose.Realtime,
  };
}
