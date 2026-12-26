import type { AuditMeta, AuditResult } from "#core/types";
import { Audit } from "#core/audit";
import { weightForGrade } from "#core/scorer";
import type { CheckContext } from "#core/check-context";
import {
  AuditTier,
  CheckPriority,
  EvidenceGrade,
  EvidenceKey,
  FixEffort,
  ScoreDisplayMode,
} from "#core/types";

export class UniqueMetaAudit extends Audit {
  static override meta: AuditMeta = {
    id: "answer-readiness/unique-meta",
    category: "answer-readiness",
    title: "Unique meta per page",
    failureTitle: "Unique meta per page",
    description:
      "AI crawlers use title and description pairs to distinguish between pages. Duplicate meta across pages causes agents to merge or skip content, meaning some of your pages will be invisible in AI-generated answers. Give each page a unique title and description.",
    scoreDisplayMode: ScoreDisplayMode.Informative,
    weight: weightForGrade(EvidenceGrade.C, AuditTier.Informative),
    evidenceGrade: EvidenceGrade.C,
    tier: AuditTier.Informative,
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
        "AI crawlers use title and description pairs to distinguish between pages. Duplicate meta across pages causes agents to merge or skip content, meaning some pages become invisible in AI-generated answers.",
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
    const group = (keyOf: (page: (typeof ctx.pages)[0]) => string) => {
      const groups = new Map<string, (typeof ctx.pages)[0]>();
      for (const page of ctx.pages) {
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
    const canonicalGroups = group(declaredUrl);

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
          "AI crawlers use title and description pairs to distinguish between pages. Duplicate meta across pages causes agents to merge or skip content, meaning some of your pages will be invisible in AI-generated answers. Give each page a unique title and description.",
        code: '<title>Unique Page Title</title>\n<meta name="description" content="Unique description for this specific page.">',
      },
    );
  }
}
