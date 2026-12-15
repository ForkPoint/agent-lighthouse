import {
  findUnclassifiedBylineDate,
  isArticleContentPage,
  readArticleDate,
} from "./_article-content";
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
  PageType,
  ScoreDisplayMode,
} from "#core/types";

export class DatesOnContentAudit extends Audit {
  static override meta: AuditMeta = {
    id: "answer-readiness/dates-on-content",
    category: "answer-readiness",
    title: "Dates on article pages",
    failureTitle: "Dates on article pages",
    description:
      "Checks sampled articles for publication or modification evidence in structured data, meta tags, or labelled visible dates. A visible date associated with the article may be a byline even when the audit cannot classify it.",
    scoreDisplayMode: ScoreDisplayMode.Binary,
    weight: weightForGrade(EvidenceGrade.A, AuditTier.Scored),
    evidenceGrade: EvidenceGrade.A,
    tier: AuditTier.Scored,
    dossier: "docs/evidence/audits/answer-readiness/dates-on-content.md",
    requires: [
      EvidenceKey.OriginReachable,
      EvidenceKey.UnblockedFetches,
      EvidenceKey.RenderedBody,
      EvidenceKey.SampleAdequate,
    ],
    applicablePageTypes: [PageType.Article],
    defaultPriority: CheckPriority.Medium,
    guidance: {
      impact:
        "Google uses visible dates and structured data among its signals for estimating a byline date. It may show the resulting date in search results.",
      fix: 'Add a visible date using the <time> element with a machine-readable datetime attribute on every article page, near the title or byline. When you revise a page, label the revision ("Last updated") and set dateModified.',
      code: '<p>Published: <time datetime="2025-01-15">January 15, 2025</time><br>\nLast updated: <time datetime="2025-04-02">April 2, 2025</time></p>',
      effort: FixEffort.Trivial,
      tags: ["freshness", "html", "answer-engine"],
    },
  };

  audit(ctx: CheckContext): AuditResult {
    const contentPages = ctx.pages.filter(isArticleContentPage);
    const expected = "An extractable publication or modification date.";

    if (contentPages.length === 0) {
      return this.notApplicable(
        "No article pages were scanned, so content freshness dates do not apply.",
        expected,
        "No article pages",
      );
    }

    // First publication-only date seen, kept in case no page carries an update
    // indicator. The update signal wins wherever it is found.
    let published: { value: string; source: string; url: string } | null = null;

    for (const p of contentPages) {
      const updated = readArticleDate(p, true);
      if (updated) {
        return this.pass(
          `Found a "last updated" signal (${updated.source}).`,
          expected,
          `${updated.source}: "${updated.value}"`,
          p.url,
        );
      }

      if (published) continue;

      const date = readArticleDate(p);
      if (date) published = { ...date, url: p.url };
    }

    if (published) {
      return this.pass(
        `Found an article date (${published.source}).`,
        expected,
        `${published.source}: "${published.value}"`,
        published.url,
      );
    }

    for (const page of contentPages) {
      const bylineDate = findUnclassifiedBylineDate(page);
      if (bylineDate) {
        return this.notApplicable(
          "A possible byline date was found. Its purpose as a publication or modification date could not be established.",
          expected,
          `Possible byline date: "${bylineDate}"`,
          page.url,
        );
      }
    }

    return this.fail(
      "No recognized publication or modification evidence found on scanned article pages.",
      expected,
      "Not found",
      {
        priority: CheckPriority.Medium,
        description:
          "Identify the publication or modification date near the article title and use the corresponding datePublished or dateModified field in structured data.",
        code: '<p>Published: <time datetime="2025-01-15">January 15, 2025</time></p>',
      },
      contentPages[0]?.url,
    );
  }
}
