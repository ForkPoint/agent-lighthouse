import type { AuditMeta, AuditResult } from "#core/types";
import { Audit } from "#core/audit";
import type { CheckContext } from "#core/check-context";
import { isSafeUrl } from "#core/url-utils";
import { sharedFeeds, probeHubHead } from "#core/gatherers/feeds";
import { weightForGrade } from "#core/scorer";
import {
  AuditTier,
  CheckPriority,
  EvidenceGrade,
  EvidenceKey,
  FixEffort,
  ScoreDisplayMode,
} from "#core/types";
import {
  causeOfError,
  hasHttpResponse,
  missingResponseCause,
  wasNotSent,
} from "#core/probe-evidence";
import { HOST_STOPPED_MESSAGE } from "#core/request-scheduler";

/** Feeds inspected. The same cap the other Wave C feed audits use. */
const MAX_FEEDS = 2;

/**
 * Hub statuses that prove something is listening. A hub may refuse a bare
 * HEAD (400, 405), and a WAF or bot challenge in front of it may refuse the
 * scanner (401, 403, 429); none of those means the push path is gone.
 */
const HUB_ALIVE = new Set([400, 401, 403, 405, 429]);

/** `href` resolved against `base`, or undefined unless it lands on http(s). */
function httpUrl(href: string, base: string): string | undefined {
  try {
    const url = new URL(href, base);
    return url.protocol === "http:" || url.protocol === "https:"
      ? url.toString()
      : undefined;
  } catch {
    return undefined;
  }
}

export class WebsubHubAdvertisementAudit extends Audit {
  static override meta: AuditMeta = {
    id: "machine-discovery/websub-hub-advertisement",
    category: "machine-discovery",
    title: "Feeds that advertise a WebSub hub carry exactly one self link",
    failureTitle: "This site’s WebSub advertisement is incomplete",
    description:
      "Reads the WebSub discovery links on each feed — the `Link:` response headers first, as the specification requires, then the document — and, on each feed that advertises a hub, checks the shape the W3C Recommendation asks for: exactly one `rel=self`, and every `rel=hub` a URL whose server answers a HEAD. A relative href resolves against the feed URL, as the Recommendation's own examples do. HTTP hubs are allowed, and a hub that refuses the scanner (401, 403, 429) counts as present. The self URL may differ from the URL the feed was fetched from; the Recommendation allows it. A feed with no hub is not judged. Google Search documents receiving WebSub notifications from Atom and RSS feeds; no LLM vendor documents subscribing.",
    scoreDisplayMode: ScoreDisplayMode.Ternary,
    tier: AuditTier.Scored,
    evidenceGrade: EvidenceGrade.B,
    weight: weightForGrade(EvidenceGrade.B, AuditTier.Scored),
    defaultPriority: CheckPriority.Low,
    dossier:
      "docs/evidence/audits/machine-discovery/websub-hub-advertisement.md",
    requires: [EvidenceKey.OriginReachable, EvidenceKey.UnblockedFetches],
    guidance: {
      impact:
        "A hub subscription is verified against the feed’s own `rel=self`. When that link is missing or duplicated, verification cannot complete, and the push path degrades to whatever polling cadence subscribers happen to use. The publisher sees a hub that looks configured and no error anywhere. Google Search documents WebSub as a way to broadcast feed changes to search engines; no LLM vendor documents subscribing.",
      fix: "Advertise the hub and the canonical topic URL in the feed’s `Link:` response headers, which is where a subscriber looks first. Emit exactly one `rel=self` with the canonical topic URL, and at least one `rel=hub` (HTTPS is preferable, though WebSub does not require it). If you run no hub, a hosted one (Google’s pubsubhubbub, Superfeedr, websub.rocks) needs only the two link relations.",
      effort: FixEffort.Easy,
      docsUrl:
        "https://forkpoint.github.io/agent-lighthouse/audits/machine-discovery/websub-hub-advertisement/",
      tags: ["websub", "feeds", "push"],
    },
  };

  async audit(ctx: CheckContext): Promise<AuditResult> {
    const feeds = await sharedFeeds(ctx, { max: MAX_FEEDS });
    if (feeds.length === 0) {
      return this.notApplicable(
        "This site publishes no feed, so there is no topic for a hub to push.",
        "A feed carrying WebSub discovery links",
        "No feed found at an advertised or conventional URL",
      );
    }

    // Absent artifact, absent verdict. WebSub is optional: Google documents
    // that a publisher "can use WebSub" to announce changes. Only a feed that
    // advertises a hub has a push path whose shape can be judged; the self
    // link matters only for hub verification, so a hubless feed is skipped.
    const hubbed = feeds.filter((feed) => feed.hubLinksRaw.length > 0);
    if (hubbed.length === 0) {
      return this.notApplicable(
        `${feeds.length} feed(s) found, but no WebSub hub is advertised, so there is no push path to judge.`,
        "A feed advertising a rel=hub",
        `${feeds.length} feed(s), no rel=hub`,
      );
    }

    const observations: string[] = [];
    const unsent: string[] = [];
    const hubProbes: string[] = [];
    let feedsWithHub = 0;
    let feedsWithValidSelf = 0;

    for (const feed of hubbed) {
      const where = feed.url;
      const source = feed.linksFromHeader ? "Link headers" : "the document";

      if (feed.selfLinksRaw.length === 0) {
        observations.push(
          `${where}: no rel=self, so a hub cannot verify the topic URL`,
        );
      } else if (feed.selfLinksRaw.length > 1) {
        observations.push(
          `${where}: ${feed.selfLinksRaw.length} rel=self links in ${source}; WebSub allows exactly one`,
        );
      } else {
        // The Recommendation sets no absolute-URL rule, and its own examples
        // send `Link: </feed.json>; rel="self"`. A relative self is read the
        // way any link is: resolved against the feed URL. Only a value that
        // resolves to no http(s) URL leaves a hub nothing to verify.
        const raw = feed.selfLinksRaw[0]!;
        if (httpUrl(raw, feed.url) === undefined) {
          observations.push(
            `${where}: rel=self "${raw}" does not resolve to an http(s) URL, so a hub cannot verify the topic`,
          );
        } else {
          feedsWithValidSelf += 1;
        }
      }

      feedsWithHub += 1;

      for (const declared of feed.hubLinksRaw.slice(0, 2)) {
        // WebSub does not require HTTPS for the hub, nor an absolute href: a
        // relative one resolves against the feed URL. Only a value that
        // resolves to no http(s) URL leaves a subscriber nowhere to go.
        const raw = httpUrl(declared, feed.url);
        if (raw === undefined) {
          observations.push(
            `${where}: hub "${declared}" does not resolve to an http(s) URL`,
          );
          continue;
        }
        // A HEAD, and nothing more: the audit never subscribes, and a hub is
        // the one address outside the scanned origin it is allowed to touch.
        if (!(await isSafeUrl(raw))) {
          observations.push(
            `${where}: hub ${raw} did not pass the address check, so it was not probed`,
          );
          continue;
        }
        const result = await probeHubHead(ctx, raw);
        if (!result) {
          observations.push(`${where}: hub ${raw} answered with no response`);
          continue;
        }
        if (wasNotSent(result)) {
          unsent.push(raw);
          continue;
        }
        if (!hasHttpResponse(result)) {
          hubProbes.push(`${raw} -> no response`);
          observations.push(
            `${where}: hub ${raw} ${missingResponseCause(result)}, so the push path is advertised but not reachable`,
          );
          continue;
        }
        const alive =
          (result.status >= 200 && result.status < 300) ||
          HUB_ALIVE.has(result.status);
        hubProbes.push(`${raw} -> HTTP ${result.status}`);
        if (!alive) {
          observations.push(
            `${where}: hub ${raw} answered HTTP ${result.status}${result.error === undefined ? "" : ` (${result.error})`}, so the push path is advertised but not reachable`,
          );
        }
      }
    }

    const details = {
      feeds: feeds.map((feed) => feed.url),
      feedsWithHub,
      feedsWithValidSelf,
      linksFromHeader: feeds.some((feed) => feed.linksFromHeader),
      hubProbes: hubProbes.slice(0, 10),
      observations: observations.slice(0, 20),
    };
    const expected =
      "On each feed with a rel=hub: exactly one rel=self resolving to an http(s) URL, and reachable hubs";
    const found = `${feeds.length} feed(s); ${feedsWithHub} advertise a hub, ${feedsWithValidSelf} carry a valid rel=self. ${observations.length} observation(s).`;
    const displayValue = `${feedsWithHub}/${feeds.length} feeds advertise a hub`;

    if (observations.length === 0 && unsent.length > 0) {
      return this.notApplicable(
        `The advertised hub was not assessed: ${unsent.join(", ")} ${causeOfError(HOST_STOPPED_MESSAGE)}.`,
        expected,
        found,
      );
    }

    // Never a failure. A broken advertisement degrades push to polling; it
    // does not remove the feed, so the strongest verdict is a warning.
    if (observations.length > 0) {
      return {
        ...this.warn(
          observations[0]!,
          expected,
          found,
          "Advertise exactly one rel=self and at least one reachable rel=hub, in the Link response headers.",
        ),
        displayValue,
        details,
      };
    }

    return {
      ...this.pass(
        `${feedsWithHub} feed(s) advertise a reachable hub and one self link.`,
        expected,
        found,
      ),
      displayValue,
      details,
    };
  }
}
