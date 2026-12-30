import type { Cheerio, CheerioAPI } from "cheerio";
import { isComment, isText, type AnyNode } from "domhandler";
import type { AuditMeta, AuditResult } from "#core/types";
import { Audit } from "#core/audit";
import type { CheckContext } from "#core/check-context";
import { weightForGrade } from "#core/scorer";
import { scanReadPageText, unreadPageTextReason } from "#core/scan-evidence";
import { hiddenFromReaders } from "#core/dom-visibility";
import {
  AuditTier,
  CheckPriority,
  EvidenceGrade,
  EvidenceKey,
  FixEffort,
  ScoreDisplayMode,
} from "#core/types";

/**
 * Classes that commonly impersonate a heading in utility-CSS markup
 * (Tailwind-style text sizes / weights, or BEM-ish "heading"/"headline").
 * "text-xl-left" is Bootstrap text alignment at the xl breakpoint, not a size.
 */
const FAKE_HEADING_CLASS =
  /(text-(xl|2xl|3xl|4xl|5xl)(?!-(?:left|right|center|start|end|justify)\b)|font-(bold|semibold|extrabold)|heading|headline)/i;

/** The part of that pattern that says "bold" and nothing about a title. */
const BOLD_CLASS =
  /^!?(?:[a-z0-9-]+:)*!?(?:tw-)?font-(?:bold|semibold|extrabold)$/i;

/** Class tokens for the text beside a title: an eyebrow, a counter, a button. */
const BESIDE_A_TITLE =
  /eyebrow|sub-?title|[-_](?:count|counter|button|btn)(?:[-_]wrapper)?$/i;

/** A line under a title. Without a title before it, it is the title itself. */
const SUBHEADING = /sub-?head/i;

/** Inline elements, which can be one emphasised part of a line of text. */
const INLINE_TAGS = new Set(["span", "b", "strong"]);
const INLINE_ELEMENT = "span, b, strong, em, i, a";
/** Elements whose inline children read as one line. */
const LINE_OF_TEXT = "p, li, dt, dd, td";
/** An inline element that a class or style puts on a line of its own. */
const OWN_LINE_CLASS = /(?:^|\s)(?:tw-)?(?:d-)?(?:block|flex|grid)(?:\s|$)/i;
const OWN_LINE_STYLE = /display\s*:\s*(?:block|flex|grid)/i;

/** How long an article takes to read. */
const READING_TIME =
  /^\d+\s*-?\s*min(?:ut\p{L}*)?\.?(?:\s+(?:read|reading time|de lectura|di lettura|de lecture|de leitura|lesezeit|leestijd))?$/iu;

/** Inline-style thresholds that suggest heading-like visual emphasis. */
const MIN_FONT_SIZE_PX = 20;
const MIN_FONT_WEIGHT = 600;

/**
 * Heading impersonators are short — a long paragraph styled bold is emphasis,
 * not a heading. 120 chars is the cutoff (roughly a long title).
 */
const MAX_HEADING_TEXT_LENGTH = 120;

/**
 * Elements that visually contain other content are containers, not headings.
 * A fake heading holds (at most) inline children.
 */
const BLOCK_CHILDREN =
  "div, p, section, article, aside, ul, ol, dl, table, figure, blockquote, pre, form";

/**
 * Chrome, navigation and labelling zones where large bold text is not
 * document structure. The dossier's required fix names this list.
 */
const EXCLUDED_ANCESTORS =
  'nav, footer, header, aside, button, a, label, figcaption, summary, dialog, [role="dialog"], [role="navigation"], [role="banner"]';

/**
 * Text without a letter: a statistic, a rating, a price, a bullet. It is an
 * emphasised value or a separator, not a section title.
 */
const HAS_LETTER = /\p{L}/u;
/** Figures and punctuation, with an "x" as in "10x" or "3 x $20.00". */
const NUMERIC_ONLY = /^[\d\s.,:;%+/×x*~≈<>$€£¥–—-]+$/i;

/** Sectioning elements whose own heading already titles the bold text inside. */
const SECTIONING = "section, article";

interface FakeHeading {
  tag: string;
  className?: string;
  style?: string;
  text: string;
}

/** Whether an inline element stands in one line with other text. */
function isPartOfLine(
  $: CheerioAPI,
  $el: Cheerio<AnyNode>,
  tag: string,
): boolean {
  if (
    !INLINE_TAGS.has(tag) ||
    OWN_LINE_CLASS.test($el.attr("class") ?? "") ||
    OWN_LINE_STYLE.test($el.attr("style") ?? "")
  )
    return false;
  const inLine = $el.parent().is(LINE_OF_TEXT);
  const beside = (step: (from: AnyNode) => AnyNode | null): boolean => {
    let node = $el[0] ? step($el[0]) : null;
    while (node && (isComment(node) || (isText(node) && !node.data.trim())))
      node = step(node);
    if (!node) return false;
    if (isText(node)) return /[\p{L}\p{N}]/u.test(node.data);
    return inLine && $(node).is(INLINE_ELEMENT) && $(node).text().trim() !== "";
  };
  return beside((from) => from.prev) || beside((from) => from.next);
}

/** Whether the element right before this one is a title, real or styled. */
function followsTitle($el: Cheerio<AnyNode>): boolean {
  const before = $el.prev();
  return (
    before.is("h1, h2, h3, h4, h5, h6") ||
    /heading|headline|title/i.test(before.attr("class") ?? "")
  );
}

function looksLikeHeading(el: AnyNode, $: CheerioAPI): FakeHeading | null {
  const $el = $(el);
  const tag = (el as { tagName?: string }).tagName?.toLowerCase() ?? "";

  const text = $el.text().replace(/\s+/g, " ").trim();
  if (text.length === 0 || text.length > MAX_HEADING_TEXT_LENGTH) return null;
  if (!HAS_LETTER.test(text) || NUMERIC_ONLY.test(text)) return null;
  if (READING_TIME.test(text)) return null;

  // A real heading nested inside means this is a wrapper, not an impersonator.
  if ($el.find("h1, h2, h3, h4, h5, h6").length > 0) return null;

  // Elements containing block-level children are containers.
  if ($el.find(BLOCK_CHILDREN).length > 0) return null;

  // Navigation chrome and links are not document structure.
  if ($el.parents(EXCLUDED_ANCESTORS).length > 0) return null;

  // Hidden subtrees are not in the outline an agent reads.
  if (hiddenFromReaders($, el)) return null;

  // A heading is missing only where the enclosing section has none. Bold text
  // in a section that already has its heading is emphasis inside it.
  const section = $el.closest(SECTIONING);
  if (section.length > 0 && section.find("h1, h2, h3, h4, h5, h6").length > 0)
    return null;

  const className = $el.attr("class") ?? "";
  const style = $el.attr("style") ?? "";

  const tokens = className
    .split(/\s+/)
    .filter(
      (token) =>
        FAKE_HEADING_CLASS.test(token) &&
        !BESIDE_A_TITLE.test(token) &&
        !(SUBHEADING.test(token) && followsTitle($el)),
    );
  const classHit = tokens.some((token) => !BOLD_CLASS.test(token));
  // Bold alone is a title only when it is not one part of a line of text.
  let isBold = tokens.some((token) => BOLD_CLASS.test(token));

  let styleHit = false;
  if (style) {
    const size = /font-size\s*:\s*(\d+(?:\.\d+)?)px/i.exec(style)?.[1];
    if (size !== undefined && parseFloat(size) >= MIN_FONT_SIZE_PX)
      styleHit = true;

    const weight = /font-weight\s*:\s*(\d+|bold|bolder)/i.exec(style)?.[1];
    if (weight !== undefined) {
      const w = weight.toLowerCase();
      if (w === "bold" || w === "bolder" || parseInt(w, 10) >= MIN_FONT_WEIGHT)
        isBold = true;
    }
  }

  if (!classHit && !styleHit && !(isBold && !isPartOfLine($, $el, tag)))
    return null;

  return {
    tag,
    ...(className && { className }),
    ...(style && { style }),
    text,
  };
}

export class FakeHeadingsAudit extends Audit {
  static override meta: AuditMeta = {
    id: "content-extraction/fake-headings",
    category: "content-extraction",
    title: "No fake headings",
    failureTitle: "Fake headings detected",
    description:
      'AI agents chunk and outline page content by reading real <h1>–<h6> tags. When a page styles a <div>, <span>, <p>, or <b> to look like a heading (large text, bold weight, "heading" classes) instead of using a semantic heading element, that text is invisible to the agent\'s document outline — sections cannot be navigated, summarized, or cited correctly. This audit is distinct from the sequential-heading check (content-extraction/sequential-headings), which verifies that real headings appear in the right order, while this audit catches content that impersonates headings without using heading tags at all. Replace styled generic elements with the appropriate <h1>–<h6> level.',
    scoreDisplayMode: ScoreDisplayMode.Ternary,
    weight: weightForGrade(EvidenceGrade.B, AuditTier.Scored),
    evidenceGrade: EvidenceGrade.B,
    tier: AuditTier.Scored,
    dossier: "docs/evidence/audits/content-extraction/fake-headings.md",
    requires: [
      EvidenceKey.OriginReachable,
      EvidenceKey.UnblockedFetches,
      EvidenceKey.RenderedBody,
      EvidenceKey.SampleAdequate,
    ],
    defaultPriority: CheckPriority.Medium,
    guidance: {
      impact:
        "AI agents build content outlines exclusively from <h1>–<h6> elements. Text that only looks like a heading is treated as ordinary body copy, so agents miss your section structure entirely — summaries flatten into a wall of text, section-level citations become impossible, and chunking for retrieval splits content at arbitrary points instead of at your intended section boundaries.",
      fix: "Replace generic elements styled to look like headings with real heading tags. Pick the level that reflects the content's position in the outline (h2 for major sections under the h1, h3 for subsections, and so on), and move the visual styling to CSS targeting those heading elements instead of utility classes on divs and spans.",
      code: '<!-- Before: looks like a heading, invisible to agents -->\n<div class="text-2xl font-bold">Pricing Plans</div>\n\n<!-- After: semantic and styleable -->\n<h2 class="text-2xl font-bold">Pricing Plans</h2>',
      effort: FixEffort.Easy,
      docsUrl:
        "https://developer.mozilla.org/en-US/docs/Web/HTML/Element/Heading_Elements",
      tags: ["headings", "semantic", "chunking", "structure"],
    },
  };

  audit(ctx: CheckContext): AuditResult {
    const found: Array<{ url: string; heading: FakeHeading }> = [];

    for (const page of ctx.pages) {
      const $ = page.$;
      const flagged = new Set<AnyNode>();

      $("div, span, p, b, strong").each((_i, el) => {
        // Skip if an ancestor was already flagged (e.g. <b> inside a fake-heading <div>).
        if (
          $(el)
            .parents()
            .toArray()
            .some((ancestor) => flagged.has(ancestor))
        ) {
          return;
        }

        const hit = looksLikeHeading(el, $);
        if (hit) {
          flagged.add(el);
          found.push({ url: page.url, heading: hit });
        }
      });
    }

    const describe = (h: FakeHeading): string => {
      const via = h.className ? `class="${h.className}"` : `style="${h.style}"`;
      const text = h.text.length > 60 ? `${h.text.slice(0, 57)}...` : h.text;
      return `<${h.tag} ${via}> "${text}"`;
    };

    const foundSummary = found
      .slice(0, 5)
      .map((f) => `${f.url}: ${describe(f.heading)}`)
      .join("; ");

    const expected = "All heading-like text uses semantic <h1>-<h6> elements";

    if (found.length === 0) {
      // Heading-like text is body text. A page that served none carries no
      // headings, fake or real, so there is nothing to have got right.
      if (!scanReadPageText(ctx.evidence)) {
        return this.notApplicable(
          "The scanned page served no readable text, so it held no headings to judge.",
          expected,
          unreadPageTextReason(ctx.evidence),
        );
      }
      return this.pass(
        "No fake headings detected — heading-like text uses semantic heading elements.",
        expected,
        "No styled <div>/<span>/<p>/<b> elements impersonating headings",
      );
    }

    const recommendation: {
      priority: CheckPriority;
      description: string;
      code: string;
    } = {
      priority: CheckPriority.Medium,
      description:
        "AI agents chunk and outline page content by reading real <h1>–<h6> tags. Elements styled to look like headings are invisible to that outline, so sections cannot be navigated, summarized, or cited correctly. Replace styled generic elements with the appropriate heading level.",
      code: '<!-- Before -->\n<div class="text-2xl font-bold">Pricing Plans</div>\n\n<!-- After -->\n<h2 class="text-2xl font-bold">Pricing Plans</h2>',
    };

    if (found.length >= 5) {
      return this.fail(
        `Found ${found.length} fake heading(s) — generic elements styled to look like headings instead of <h1>-<h6> tags.`,
        expected,
        foundSummary,
        recommendation,
      );
    }

    return this.warn(
      `Found ${found.length} fake heading(s) — generic elements styled to look like headings instead of <h1>-<h6> tags.`,
      expected,
      foundSummary,
      recommendation,
    );
  }
}
