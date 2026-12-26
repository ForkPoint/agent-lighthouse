import type { AuditMeta, AuditResult } from "#core/types";
import { Audit } from "#core/audit";
import { weightForGrade } from "#core/scorer";
import type { CheckContext, PageContext } from "#core/check-context";
import { GENERIC_ROBOTS_NAME, parseXRobotsTag } from "#core/robots-meta-names";
import {
  AuditTier,
  CheckPriority,
  EvidenceGrade,
  EvidenceKey,
  FixEffort,
  ScoreDisplayMode,
} from "#core/types";

/** Robots names whose noindex keeps a page out of Google Search. */
const GOOGLE_ROBOTS_NAMES = new Set([GENERIC_ROBOTS_NAME, "googlebot"]);
const NOINDEX_TOKENS = new Set(["noindex", "none"]);

/**
 * A page Google is told not to index never shows a title link or snippet, so
 * its title and description cost the site nothing in Search. Reads the
 * robots and googlebot meta tags and the X-Robots-Tag header.
 */
function isNoindexForGoogle(page: PageContext): boolean {
  let noindex = false;
  page.$("meta[name]").each((_i, el) => {
    const name = (page.$(el).attr("name") ?? "").toLowerCase().trim();
    if (!GOOGLE_ROBOTS_NAMES.has(name)) return;
    const content = (page.$(el).attr("content") ?? "").toLowerCase();
    if (content.split(",").some((token) => NOINDEX_TOKENS.has(token.trim())))
      noindex = true;
  });
  if (noindex) return true;
  return parseXRobotsTag(page.fetchResult.headers["x-robots-tag"]).some(
    ({ name, token }) =>
      GOOGLE_ROBOTS_NAMES.has(name) && NOINDEX_TOKENS.has(token),
  );
}

export class UniqueMetaAudit extends Audit {
  static override meta: AuditMeta = {
    id: "answer-readiness/unique-meta",
    category: "answer-readiness",
    title: "Unique meta per page",
    failureTitle: "Unique meta per page",
    description:
      "Google Search builds title links from the <title> element and may use the meta description as the snippet. It asks for distinct text on each page, because repeated titles make it impossible for users to tell pages apart, and it may rewrite the title links of pages that share one. Give each page a unique title and description.",
    // Grade A: Google Search documents reading <title> for title links and
    // asks for distinct title text on each page ("Avoid repeated or
    // boilerplate text in <title> elements"). A duplicate pair always
    // includes a duplicate title. See the dossier for the quotes.
    scoreDisplayMode: ScoreDisplayMode.Binary,
    weight: weightForGrade(EvidenceGrade.A, AuditTier.Scored),
    evidenceGrade: EvidenceGrade.A,
    tier: AuditTier.Scored,
    dossier: "docs/evidence/audits/answer-readiness/unique-meta.md",
    requires: [
      EvidenceKey.OriginReachable,
      EvidenceKey.UnblockedFetches,
      EvidenceKey.RenderedBody,
      EvidenceKey.SampleAdequate,
    ],
    defaultPriority: CheckPriority.High,
    guidance: {
      impact:
        "Google Search builds title links from the <title> element and may use the meta description as the snippet. Pages that share both are hard to tell apart in search results, and Google may rewrite their title links from other text on the page.",
      fix: 'Give each page a unique <title> and <meta name="description"> that specifically describes that page\'s content. Avoid template descriptions that repeat across pages.',
      code: '<title>Unique Page Title - Your Site</title>\n<meta name="description" content="Unique description for this specific page.">',
      effort: FixEffort.Easy,
      tags: ["meta-tags", "seo", "deduplication"],
    },
  };

  audit(ctx: CheckContext): AuditResult {
    // Group pages by canonical URL so variant query parameters (e.g.
    // ?variant=123) are not counted as duplicate distinct pages.
    const strip = (url: string): string => {
      try {
        const u = new URL(url);
        u.search = "";
        u.hash = "";
        return u.href;
      } catch {
        return url;
      }
    };
    const group = (
      keyOf: (page: (typeof ctx.pages)[0]) => string,
      pages: typeof ctx.pages,
    ) => {
      const groups = new Map<string, (typeof ctx.pages)[0]>();
      for (const page of pages) {
        const key = keyOf(page);
        if (!groups.has(key)) groups.set(key, page);
      }
      return groups;
    };
    const ownUrl = (page: (typeof ctx.pages)[0]) => strip(page.url.trim());
    // `<link rel="canonical">` is the standard declaration; the meta form
    // is kept as a fallback. A relative href resolves against the page.
    const declaredUrl = (page: (typeof ctx.pages)[0]) => {
      const declared =
        page.$('link[rel~="canonical"]').first().attr("href")?.trim() ||
        page.meta?.["canonical"]?.trim();
      if (!declared) return ownUrl(page);
      try {
        const target = new URL(declared, page.url);
        // A template that sets every page's canonical to the homepage would
        // collapse distinct pages into one and hide the very duplicates this
        // audit reports. A deeper page naming the root is that mistake, not
        // a variant relation, so the page keeps its own URL.
        if (
          (target.pathname === "/" || target.pathname === "") &&
          new URL(page.url).pathname.replace(/\/+$/, "") !== ""
        )
          return ownUrl(page);
        return strip(target.href);
      } catch {
        // An unparseable href leaves the page's own URL as its key.
        return ownUrl(page);
      }
    };
    // Only pages Google may index can show a title link, so a noindex page is
    // left out of the comparison.
    const indexable = ctx.pages.filter((page) => !isNoindexForGoogle(page));
    const canonicalGroups = group(declaredUrl, indexable);

    const uniquePages = Array.from(canonicalGroups.values());
    if (uniquePages.length < 2) {
      // Uniqueness needs two pages to compare. With one there is no verdict,
      // which is what this branch always said in words while scoring a pass.
      return this.notApplicable(
        "Only one distinct canonical page scanned; uniqueness check not applicable.",
        "Each page has a unique title + description combination",
        "1 distinct page scanned",
      );
    }

    const seen = new Map<string, string>();
    const duplicates: string[] = [];

    for (const page of uniquePages) {
      /* v8 ignore next */
      const title = (
        page.meta?.["title"] ??
        page.$?.("title").text() ??
        ""
      ).trim();
      const desc = (page.meta?.["description"] ?? "").trim();
      const key = `${title}|||${desc}`;

      if (seen.has(key)) {
        duplicates.push(`"${page.url}" duplicates "${seen.get(key)}"`);
      } else {
        seen.set(key, page.url);
      }
    }

    if (duplicates.length === 0) {
      return this.pass(
        `All ${uniquePages.length} distinct pages have unique title + description.`,
        "Each page has a unique title + description combination",
        `${uniquePages.length} unique combinations`,
      );
    }

    return this.fail(
      `Duplicate title + description found across pages.`,
      "Each page has a unique title + description combination",
      duplicates.join("; "),
      {
        priority: CheckPriority.High,
        description:
          "Google Search builds title links from the <title> element and may use the meta description as the snippet. It asks for distinct text on each page, because repeated titles make it impossible for users to tell pages apart, and it may rewrite the title links of pages that share one. Give each page a unique title and description.",
        code: '<title>Unique Page Title</title>\n<meta name="description" content="Unique description for this specific page.">',
      },
    );
  }
}
