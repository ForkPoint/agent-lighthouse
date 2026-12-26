import type { AuditMeta, AuditResult } from "#core/types";
import { Audit } from "#core/audit";
import type { CheckContext } from "#core/check-context";
import { weightForGrade } from "#core/scorer";
import { scanReadPageText, unreadPageTextReason } from "#core/scan-evidence";
import {
  AuditTier,
  CheckPriority,
  EvidenceGrade,
  EvidenceKey,
  FixEffort,
  ScoreDisplayMode,
} from "#core/types";

// Worded to the dossier: the accessibility mapping is documented, a consumer
// of it is not. The old text claimed AI agents read <figcaption>.
const FIGURE_DESCRIPTION =
  "Checks that each <figure> carries a <figcaption>. HTML-AAM uses the caption as the figure's accessible name, so it reaches the accessibility tree. No AI vendor documents reading <figcaption>.";

export class FigureFigcaptionAudit extends Audit {
  static override meta: AuditMeta = {
    id: "content-extraction/figure-figcaption",
    category: "content-extraction",
    title: "<figure> + <figcaption> usage",
    failureTitle: "<figure> + <figcaption> usage",
    description: FIGURE_DESCRIPTION,
    scoreDisplayMode: ScoreDisplayMode.Informative,
    weight: weightForGrade(EvidenceGrade.C, AuditTier.Informative),
    evidenceGrade: EvidenceGrade.C,
    tier: AuditTier.Informative,
    dossier: "docs/evidence/audits/content-extraction/figure-figcaption.md",
    requires: [
      EvidenceKey.OriginReachable,
      EvidenceKey.UnblockedFetches,
      EvidenceKey.RenderedBody,
      EvidenceKey.SampleAdequate,
    ],
    defaultPriority: CheckPriority.Medium,
    guidance: {
      impact:
        "HTML-AAM uses a figure's <figcaption> as its accessible name, so the caption reaches the accessibility tree beside the image. No AI vendor documents reading <figcaption>, so this check is informative.",
      fix: "Wrap images, charts, diagrams, and code examples in <figure> elements. Add a descriptive <figcaption> that explains the significance of the visual content -- not just what it shows, but why it matters in context.",
      code: '<figure>\n  <img src="sales-chart.png" alt="Bar chart showing quarterly sales">\n  <figcaption>Figure 1: Sales increased 40% year-over-year in Q4 2024, driven by the new product launch.</figcaption>\n</figure>',
      effort: FixEffort.Easy,
      docsUrl:
        "https://developer.mozilla.org/en-US/docs/Web/HTML/Element/figure",
      tags: ["images", "figures", "captions", "semantic", "html"],
    },
  };

  audit(ctx: CheckContext): AuditResult {
    let totalFigures = 0;
    let figuresWithCaption = 0;

    for (const page of ctx.pages) {
      const $ = page.$;
      $("figure").each((_, el) => {
        totalFigures++;
        if ($(el).find("figcaption").length > 0) {
          figuresWithCaption++;
        }
      });
    }

    if (totalFigures === 0) {
      // No images and no figures on a page that served no text means the
      // markup never arrived, not that the site publishes uncaptioned nothing.
      if (!scanReadPageText(ctx.evidence)) {
        return this.notApplicable(
          "The scanned page served no readable text, so it held no images or figures to judge.",
          "All <figure> elements have a <figcaption>",
          unreadPageTextReason(ctx.evidence),
        );
      }
      // <figure> is an optional convention with no documented consumer. A
      // site that never adopted it has done nothing wrong, images or not.
      return this.notApplicable(
        "No <figure> elements found on the sampled pages.",
        "All <figure> elements have a <figcaption>",
        "No <figure> elements",
      );
    }

    const allHaveCaptions = figuresWithCaption === totalFigures;
    const majorityHaveCaptions = figuresWithCaption > totalFigures / 2;

    if (allHaveCaptions) {
      return this.pass(
        `All ${totalFigures} <figure> element(s) have <figcaption>.`,
        "All <figure> elements have a <figcaption>",
        `${figuresWithCaption}/${totalFigures} figures with captions`,
      );
    }

    if (majorityHaveCaptions) {
      return this.warn(
        `${figuresWithCaption}/${totalFigures} <figure> element(s) have <figcaption>.`,
        "All <figure> elements have a <figcaption>",
        `${figuresWithCaption}/${totalFigures} figures with captions`,
        {
          priority: CheckPriority.Medium,
          description: FIGURE_DESCRIPTION,
          code: '<figure>\n  <img src="diagram.png" alt="Architecture diagram">\n  <figcaption>System architecture showing the three main components.</figcaption>\n</figure>',
        },
      );
    }

    return this.fail(
      `${figuresWithCaption}/${totalFigures} <figure> element(s) have <figcaption>.`,
      "All <figure> elements have a <figcaption>",
      `${figuresWithCaption}/${totalFigures} figures with captions`,
      {
        priority: CheckPriority.Medium,
        description: FIGURE_DESCRIPTION,
        code: '<figure>\n  <img src="diagram.png" alt="Architecture diagram">\n  <figcaption>System architecture showing the three main components.</figcaption>\n</figure>',
      },
    );
  }
}
