// Redemption rewrite landed 2026-08-22 (Plan 4, Task 12). The audit used to run
// site-wide with no page-type gate, so every non-news site took a hard 0 for a
// signal Google only reads on news content; it also demanded an ARRAY
// cssSelector, ignored `xpath`, and never checked the host type.
// Evidence dossier: docs/evidence/audits/structured-data/speakable-schema.md
//
// Re-graded A -> B on 2026-08-24. Google's speakable page is live and still
// names Google Assistant as the consumer, but it says verbatim "This feature is
// in beta and subject to change" and scopes the feature to U.S. English Google
// Home users and English-language news publishers. policy.md reserves grade A
// for a ratified standard or documented shipped behaviour; a beta feature with
// a stated scope limit is a grade-B mechanism.
//
// RE-CHECK TRIGGER: the only documented consumer is Google Assistant, which
// Google announced on 2025-08-20 will be replaced by Gemini for Home on
// existing speakers and displays. If that transition completes with no
// speakable successor statement, this audit loses its consumer entirely and
// must be re-graded (candidate: informative) or sunset.

import type { AuditMeta, AuditResult } from "#core/types";
import { Audit } from "#core/audit";
import type { CheckContext, PageContext } from "#core/check-context";
import { weightForGrade } from "#core/scorer";
import { flattenJsonLd, topLevelJsonLd } from "#core/parser";
import { declaredTypes } from "#core/schema-fields";
import {
  AuditTier,
  CheckPriority,
  EvidenceGrade,
  EvidenceKey,
  FixEffort,
  PageType,
  ScoreDisplayMode,
} from "#core/types";

// Schema.org/NewsArticle and its published subtypes. Suffixes also match
// unrelated vocabularies and must never establish a scoring obligation.
const NEWS_TYPES = new Set([
  "NewsArticle",
  "AnalysisNewsArticle",
  "AskPublicNewsArticle",
  "BackgroundNewsArticle",
  "OpinionNewsArticle",
  "ReportageNewsArticle",
  "ReviewNewsArticle",
]);
const SPEAKABLE_HOSTS = new Set([
  ...NEWS_TYPES,
  "Article",
  "AdvertiserContentArticle",
  "Report",
  "SatiricalArticle",
  "ScholarlyArticle",
  "MedicalScholarlyArticle",
  "SocialMediaPosting",
  "BlogPosting",
  "LiveBlogPosting",
  "DiscussionForumPosting",
  "TechArticle",
  "APIReference",
  "WebPage",
  "AboutPage",
  "CheckoutPage",
  "CollectionPage",
  "MediaGallery",
  "ImageGallery",
  "VideoGallery",
  "ContactPage",
  "FAQPage",
  "ItemPage",
  "MedicalWebPage",
  "ProfilePage",
  "QAPage",
  "RealEstateListing",
  "SearchResultsPage",
]);

function hasSchemaType(
  node: Record<string, unknown>,
  types: ReadonlySet<string>,
): boolean {
  const context = node["@context"];
  const vocabulary =
    context && typeof context === "object" && "@vocab" in context
      ? context["@vocab"]
      : context;
  return declaredTypes(node).some((type) => {
    const local = type.replace(/^https?:\/\/schema\.org\//, "");
    if (!types.has(local)) return false;
    return (
      local !== type ||
      vocabulary === undefined ||
      (typeof vocabulary === "string" &&
        /^https?:\/\/schema\.org\/?$/.test(vocabulary))
    );
  });
}

function isEnglishNews(page: PageContext): boolean {
  const language = page.$("html").attr("lang")?.trim() ?? "";
  if (!/^en(?:-[a-z0-9]{1,8})*$/i.test(language)) return false;
  return topLevelJsonLd(page.structuredData ?? page.jsonLd).some((node) =>
    hasSchemaType(node as Record<string, unknown>, NEWS_TYPES),
  );
}

/** A selector value is usable when it is a non-blank string, or a list holding one. */
function hasSelectorValue(value: unknown): boolean {
  if (typeof value === "string") return value.trim().length > 0;
  if (Array.isArray(value))
    return value.some((v) => typeof v === "string" && v.trim().length > 0);
  return false;
}

/**
 * A `SpeakableSpecification` is actionable when it points at something.
 * Both selector forms count: schema.org allows `cssSelector` and `xpath`, and
 * either may be a single value or an array — the old array-only `cssSelector`
 * test rejected the perfectly valid `"cssSelector": ".article-body"` form.
 */
function isUsableSpec(node: unknown): boolean {
  if (!node || typeof node !== "object") return false;
  const spec = node as Record<string, unknown>;
  return (
    hasSelectorValue(spec["cssSelector"]) || hasSelectorValue(spec["xpath"])
  );
}

/** Does this node carry a usable `speakable` on a type that defines it? */
function hasValidSpeakable(schema: Record<string, unknown>): boolean {
  if (!hasSchemaType(schema, SPEAKABLE_HOSTS)) return false;
  const speakable = schema["speakable"];
  const specs = Array.isArray(speakable) ? speakable : [speakable];
  return specs.some(isUsableSpec);
}

function pageHasSpeakable(page: PageContext): boolean {
  return flattenJsonLd(page.structuredData ?? page.jsonLd).some((s) =>
    hasValidSpeakable(s as Record<string, unknown>),
  );
}

const EXPECTED =
  "SpeakableSpecification with a cssSelector or xpath on the Article/WebPage node of each eligible English news page.";

const FIX_CODE = `{
  "@context": "https://schema.org",
  "@type": "NewsArticle",
  "headline": "Story Headline",
  "speakable": {
    "@type": "SpeakableSpecification",
    "cssSelector": [".article-title", ".article-summary"]
  }
}`;

export class SpeakableSchemaAudit extends Audit {
  static override meta: AuditMeta = {
    id: "structured-data/speakable-schema",
    category: "structured-data",
    title: "Speakable schema",
    failureTitle: "Speakable schema",
    description:
      "Google Assistant uses the speakable property to pick which sentences of a news article it reads aloud on Assistant-enabled devices. Without it, the assistant has to guess, and often vocalizes navigation or boilerplate instead of your headline and summary. Mark the headline and summary with cssSelector on your Article or WebPage node.",
    scoreDisplayMode: ScoreDisplayMode.Ternary,
    weight: weightForGrade(EvidenceGrade.B, AuditTier.Scored),
    evidenceGrade: EvidenceGrade.B,
    tier: AuditTier.Scored,
    dossier: "docs/evidence/audits/structured-data/speakable-schema.md",
    requires: [
      EvidenceKey.OriginReachable,
      EvidenceKey.UnblockedFetches,
      EvidenceKey.RenderedBody,
      EvidenceKey.SampleAdequate,
    ],
    // The page type alone cannot distinguish news from general articles.
    applicablePageTypes: [PageType.Article],
    defaultPriority: CheckPriority.Low,
    guidance: {
      impact:
        "Google Assistant can use speakable to select sections of a news article to read aloud. The beta covers English-language news publishers and U.S. Google Home users. Marking a section does not guarantee playback.",
      fix: "Add a speakable property with a SpeakableSpecification to the Article (or WebPage) node of each news article. Point cssSelector — or xpath — at the headline and a short summary; both a single selector and an array of selectors are valid.",
      code: FIX_CODE,
      effort: FixEffort.Easy,
      docsUrl:
        "https://developers.google.com/search/docs/appearance/structured-data/speakable",
      tags: ["json-ld", "schema", "voice", "news", "speakable"],
    },
  };

  audit(ctx: CheckContext): AuditResult {
    const articlePages = ctx.pages.filter(isEnglishNews);

    if (articlePages.length === 0) {
      return this.notApplicable(
        "No news or article page had both English language and news type evidence.",
        EXPECTED,
        "No confirmed English news pages.",
      );
    }

    const covered = articlePages.filter(pageHasSpeakable).length;
    const found = `${covered} of ${articlePages.length} English news page(s) with speakable`;

    if (covered === articlePages.length) {
      return this.pass(
        `Speakable markup found on ${covered} of ${articlePages.length} English news page(s).`,
        EXPECTED,
        found,
      );
    }

    if (covered > 0) {
      return this.warn(
        `Speakable markup found on ${covered} of ${articlePages.length} English news page(s).`,
        EXPECTED,
        found,
        {
          priority: CheckPriority.Low,
          description: SpeakableSchemaAudit.meta.description,
          code: FIX_CODE,
        },
      );
    }

    return this.fail(
      `No speakable markup on any of the ${articlePages.length} English news page(s) scanned.`,
      EXPECTED,
      found,
      {
        priority: CheckPriority.Low,
        description: SpeakableSchemaAudit.meta.description,
        code: FIX_CODE,
      },
    );
  }
}
