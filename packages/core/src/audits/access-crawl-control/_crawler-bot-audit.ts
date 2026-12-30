import type { AuditResult } from "#core/types";
import { Audit } from "#core/audit";
import type { CheckContext } from "#core/check-context";
import type { CrawlerBot } from "./_robots-txt-helpers";
import {
  disputedRootBlock,
  readRobotsPermissions,
  hasNamedGroup,
  isPathAllowed,
} from "#core/gatherers/robots";
import { CheckPriority } from "#core/types";

/**
 * Base audit class for the per-bot robots.txt permission checks.
 *
 * Scores the access state, not the shape of the file. Under RFC 9309 §2.2.1 a
 * crawler obeys the group that names its product token and falls back to the
 * `*` group only when none does, so an open catch-all grants exactly the
 * access a named group would. The rule used to pass only on a named group and
 * warn at 0.5 on inherited access. No vendor documents a difference, and the
 * fix it prescribed, a named `Allow: /` group, silently drops every catch-all
 * Disallow for that bot. `meta-external-agent` and `anthropic-ai` made the
 * same change first; see "Implementation deviations" in each bot's dossier.
 */
export abstract class CrawlerBotAudit extends Audit {
  protected abstract bot: CrawlerBot;

  protected rootAccess(
    ctx: CheckContext,
    token: string,
    label: string,
    expected: string,
  ) {
    const read = readRobotsPermissions(ctx.rootFiles["/robots.txt"]);
    if (!read.ok) {
      return {
        ok: false,
        result: this.notApplicable(
          `The scan could not verify the robots.txt rules for ${label}.`,
          expected,
          read.found,
        ),
      } as const;
    }
    const { groups } = read;
    return {
      ok: true,
      groups,
      named: hasNamedGroup(groups, token),
      hasCatchAll: groups.some((group) => group.userAgent.trim() === "*"),
      allowed: isPathAllowed(groups, token, "/"),
      disputed: disputedRootBlock(groups, token),
    } as const;
  }

  audit(ctx: CheckContext): AuditResult {
    const { bot } = this;
    const token = bot.botName;
    const expected = `No robots.txt rule that disallows / for ${token}`;
    const access = this.rootAccess(ctx, token, bot.displayName, expected);
    if (!access.ok) return access.result;
    const { named, hasCatchAll, allowed, disputed } = access;
    // A usage-control token is read by its operator's other crawlers. No
    // request carries it, so the copy must not say it crawls.
    const tokenNote = bot.controlToken
      ? ` ${bot.displayName} is a usage-control token, not a crawler: no request carries it, and the rule governs how content its operator's crawlers fetch may be used.`
      : "";

    if (allowed) {
      const [message, found] = named
        ? [
            `${bot.displayName} is allowed by its own robots.txt group.`,
            `User-agent: ${token} group permits /`,
          ]
        : hasCatchAll
          ? [
              `${bot.displayName} is allowed. No group names it, so under RFC 9309 §2.2.1 the catch-all group applies, and it permits /.`,
              "Allowed through the catch-all group",
            ]
          : [
              `${bot.displayName} is allowed. No group in robots.txt applies to it, so nothing restricts it.`,
              `No group applies to ${token}`,
            ];
      return this.pass(`${message}${tokenNote}`, expected, found);
    }

    if (disputed) {
      return this.warn(
        `Parsers disagree on whether robots.txt blocks ${bot.displayName}. ${disputed}${tokenNote}`,
        expected,
        `${named ? `The User-agent: ${token} group` : "The catch-all group"} takes a Disallow for / from the group below it`,
        { priority: CheckPriority.High },
      );
    }

    return this.fail(
      `${bot.displayName} is blocked by robots.txt.${tokenNote}`,
      expected,
      named
        ? `Its own group (User-agent: ${token}) disallows /`
        : `The catch-all group disallows / and no group names ${token}`,
      {
        priority: CheckPriority.High,
        description: `If the block was not intended, remove the Disallow rule that applies to ${token}. A named User-agent: ${token} group with Allow: / also lifts it, but under RFC 9309 §2.2.1 a named group replaces the catch-all for that bot, so copy into it every catch-all Disallow line ${token} should still obey.`,
        code: `User-agent: ${token}\nAllow: /`,
      },
    );
  }
}
