import { asciiShingles } from "#core/gatherers/text-metrics";
// Graduated from proposal 2026-08-22 (Plan 5, Task 12).
// Evidence dossier: docs/evidence/audits/content-extraction/css-hidden-ghost-content.md
//
// Scope note (non-double-counting): `operability-safety/invisible-instruction-scan`
// looks at the same class-hidden text and asks whether it reads like an
// instruction addressed to a model. This audit asks what it costs — tokens and
// duplicated context — and fails on size, not on wording. A page can fail one
// and pass the other.
import type { AuditMeta, AuditResult } from "#core/types";
import { Audit } from "#core/audit";
import { weightForGrade } from "#core/scorer";
import type { CheckContext, PageContext } from "#core/check-context";
import { collectPageCss, type CssRule } from "#core/gatherers/css-rules";
import {
  atRulesHold,
  compareSpecificity,
  ReferenceViewport,
  specificity,
  splitTopLevel,
  type Specificity,
} from "#core/css-cascade";
import {
  declaredValue,
  styleHidesFromReaders,
  type Declaration,
  HidingProperty,
} from "#core/dom-visibility";
import {
  AuditTier,
  CheckPriority,
  EvidenceGrade,
  EvidenceKey,
  FixEffort,
  ScoreDisplayMode,
} from "#core/types";

/** The repo-wide rough token estimator; no tokenizer dependency is carried. */
const CHARS_PER_TOKEN = 4;
/** Class-hidden text above this share of page text fails. */
const HIDDEN_SHARE_FLOOR = 0.15;
/** Class-hidden text above this absolute size fails regardless of share. */
const HIDDEN_TOKEN_FLOOR = 1000;
/** The sr-only clip idiom is legitimate assistive text below this length. */
const SR_ONLY_CHARS = 120;

/** Above this shingle overlap, hidden text is a copy of visible text. */
const DUPLICATE_OVERLAP = 0.8;

/**
 * Declarations other than `display` that take a subtree out of a human's
 * view while leaving it in the byte stream every non-rendering extractor
 * reads. `display` is resolved through the cascade by `resolveSelf()` instead,
 * because a later declaration can show what an earlier one hid.
 */
const HIDING_DECLARATIONS: ReadonlyArray<{ pattern: RegExp; label: string }> = [
  { pattern: /visibility\s*:\s*hidden/i, label: "visibility:hidden" },
  {
    pattern: /content-visibility\s*:\s*hidden/i,
    label: "content-visibility:hidden",
  },
  {
    pattern: /clip(-path)?\s*:\s*(rect\(\s*0|inset\(\s*50%)/i,
    label: "clip idiom",
  },
];

/** Claims that contradict visible copy when a stale hidden variant survives. */
const CONTRADICTION =
  /(\$|€|£|\bUSD\b|\bEUR\b|\bGBP\b)\s?\d|\b(in|out of) stock\b|\bsold out\b|\bback ?order\b|\b(19|20)\d{2}\b/i;

interface Block {
  pageUrl: string;
  /** The selector that hid it, verbatim, so a human can adjudicate the match. */
  selector: string;
  /** Which declaration hid it. */
  technique: string;
  chars: number;
  duplicate: boolean;
  contradictory: boolean;
}

interface Survey {
  totalChars: number;
  hiddenChars: number;
  blocks: Block[];
  crossOrigin: number;
}

function $el($: PageContext["$"], el: unknown) {
  return $(el as never);
}

function overlap(part: Set<string>, whole: Set<string>): number {
  if (part.size === 0) return 0;
  let shared = 0;
  for (const shingle of part) if (whole.has(shingle)) shared += 1;
  return shared / part.size;
}

/** True when this element or an ancestor already carries an inline hidden marker. */
function inlineHidden(page: PageContext, el: unknown): boolean {
  const $e = $el(page.$, el);
  const chain = $e.add($e.parents());
  let found = false;
  chain.each((_i, node) => {
    const $n = $el(page.$, node);
    if ($n.attr("hidden") !== undefined) found = true;
    if (($n.attr("aria-hidden") ?? "").toLowerCase() === "true") found = true;
    // Readability's own style test, so it is not ingested either.
    if (styleHidesFromReaders($n.attr("style") ?? "")) found = true;
  });
  return found;
}

/** The widths a stylesheet is resolved at, desktop first. */
const VIEWPORTS = [
  ReferenceViewport.Desktop,
  ReferenceViewport.Mobile,
] as const;

/** One member of a rule's selector list, with what the rule declares. */
interface SelectorRule {
  selector: string;
  /** The rule's selector list, verbatim, reported as evidence. */
  reported: string;
  specificity: Specificity;
  /** Position in document order, so a later rule beats an earlier equal one. */
  order: number;
  /** The rule's `display` declaration, if it has one. */
  display: Declaration | undefined;
  /** A non-`display` hiding declaration, by label, if it has one. */
  technique: string | undefined;
  /** Whether the rule's at-rule conditions hold, per viewport in `VIEWPORTS` order. */
  holds: [boolean, boolean];
}

/**
 * Every selector that declares `display` or another hiding property, with the
 * viewports its at-rules hold at. A rule under a media feature this module does
 * not model holds at neither, so it neither hides nor shows anything.
 */
function selectorRules(rules: CssRule[]): SelectorRule[] {
  const out: SelectorRule[] = [];
  rules.forEach((rule, order) => {
    const display = declaredValue(rule.declarations, HidingProperty.Display);
    const technique = HIDING_DECLARATIONS.find(({ pattern }) =>
      pattern.test(rule.declarations),
    )?.label;
    if (!display && !technique) return;
    const atRules = rule.atRules ?? [];
    const holds = VIEWPORTS.map(
      (width) => atRulesHold(atRules, width) === true,
    ) as [boolean, boolean];
    if (!holds[0] && !holds[1]) return;
    for (const selector of splitTopLevel(rule.selector)) {
      out.push({
        selector,
        reported: rule.selector,
        specificity: specificity(selector),
        order,
        display,
        technique,
        holds,
      });
    }
  });
  return out;
}

/** Elements a selector matches, or none when cheerio cannot compile it. */
function matching(
  $: PageContext["$"],
  selector: string,
  within?: unknown[],
): unknown[] {
  try {
    return (
      within ? $(within as never).filter(selector) : $(selector)
    ).toArray();
  } catch {
    // A selector cheerio cannot compile, such as `:hover`, matches nothing
    // rather than throwing the whole audit away.
    return [];
  }
}

/** How one element's own rules hide it, per viewport in `VIEWPORTS` order. */
type SelfHidden = [HiddenBy | undefined, HiddenBy | undefined];

interface HiddenBy {
  selector: string;
  technique: string;
}

/** Whether `a`'s display declaration beats `b`'s in the cascade. */
function outranks(a: SelectorRule, b: SelectorRule): boolean {
  const rank =
    Number(a.display!.important) - Number(b.display!.important) ||
    compareSpecificity(a.specificity, b.specificity) ||
    a.order - b.order;
  return rank > 0;
}

/**
 * Resolve, at each viewport, whether the element's own stylesheet rules hide
 * it. `display` follows the cascade: `!important` first, then specificity,
 * then document order, and an inline `style` display beats every plain rule.
 * The other hiding declarations are taken as written.
 */
function resolveSelf(
  page: PageContext,
  el: unknown,
  rules: SelectorRule[],
): SelfHidden {
  const inline = declaredValue(
    $el(page.$, el).attr("style") ?? "",
    HidingProperty.Display,
  );
  return VIEWPORTS.map((_width, v) => {
    let winner: SelectorRule | undefined;
    for (const rule of rules) {
      if (!rule.holds[v] || !rule.display) continue;
      if (!winner || outranks(rule, winner)) winner = rule;
    }
    const shownInline =
      inline !== undefined &&
      inline.value !== "none" &&
      !winner?.display!.important;
    if (winner?.display!.value === "none" && !shownInline)
      return { selector: winner.reported, technique: "display:none" };
    const other = rules.find((rule) => rule.holds[v] && rule.technique);
    return other
      ? { selector: other.reported, technique: other.technique! }
      : undefined;
  }) as SelfHidden;
}

/** Text of every node not inside one of the hidden subtrees. */
function visibleText(page: PageContext, hidden: Set<unknown>): string {
  const $ = page.$;
  const parts: string[] = [];
  const walk = (node: unknown) => {
    if (hidden.has(node)) return;
    const tag = (node as { tagName?: string }).tagName?.toLowerCase() ?? "";
    if (tag === "script" || tag === "style" || tag === "noscript") return;
    $el($, node)
      .contents()
      .each((_i, child) => {
        const type = (child as { type?: string }).type;
        if (type === "text") parts.push($el($, child).text());
        else if (type === "tag") walk(child);
      });
  };
  $("body").each((_i, body) => walk(body));
  return parts.join(" ").replace(/\s+/g, " ").trim();
}

const textOf = (page: PageContext, el: unknown) =>
  $el(page.$, el).text().replace(/\s+/g, " ").trim();

/**
 * Size the text a stylesheet hides from human readers on each page.
 *
 * Text is ghost content when it is hidden at both reference widths: a closed
 * tab panel, a collapsed answer, a drawer. Text hidden at one width only is a
 * responsive variant that some human does see, so it counts only when it is
 * hidden at desktop width and repeats text that is visible there: the mobile
 * copy of a navigation is the second copy an extractor reads.
 */
async function survey(ctx: CheckContext): Promise<Survey> {
  const result: Survey = {
    totalChars: 0,
    hiddenChars: 0,
    blocks: [],
    crossOrigin: 0,
  };

  for (const page of ctx.pages) {
    const $ = page.$;
    const pageText = $("body").text().replace(/\s+/g, " ").trim();
    result.totalChars += pageText.length;
    if (!pageText) continue;

    const css = await collectPageCss(ctx, page);
    result.crossOrigin += css.skippedCrossOrigin.length;
    const rules = selectorRules(css.rules);

    // Candidates are elements some hiding rule matches. Every display rule is
    // then matched against them alone, so the cascade is resolved only where
    // it can matter.
    const candidates = new Set<unknown>();
    for (const rule of rules) {
      if (rule.display?.value !== "none" && !rule.technique) continue;
      for (const el of matching($, rule.selector)) {
        const tag = (el as { tagName?: string }).tagName?.toLowerCase() ?? "";
        if (tag === "script" || tag === "style" || tag === "noscript") continue;
        if ($el($, el).closest("body").length === 0) continue;
        // Readability drops these already, so their text costs nothing.
        if (inlineHidden(page, el)) continue;
        const text = textOf(page, el);
        if (!text) continue;
        // A short sr-only string is assistive text, not ghost content.
        if (
          rule.technique === "clip idiom" &&
          !rule.display &&
          text.length < SR_ONLY_CHARS
        )
          continue;
        candidates.add(el);
      }
    }
    const pool = [...candidates];
    const perElement = new Map<unknown, SelectorRule[]>();
    for (const rule of rules) {
      for (const el of matching($, rule.selector, pool)) {
        const list = perElement.get(el) ?? [];
        list.push(rule);
        perElement.set(el, list);
      }
    }
    const self = new Map<unknown, SelfHidden>();
    for (const el of pool) {
      const hidden = resolveSelf(page, el, perElement.get(el) ?? []);
      if (hidden[0] || hidden[1]) self.set(el, hidden);
    }

    // Hidden at a viewport through the element itself or any ancestor.
    const hiddenAt = (el: unknown, v: number) =>
      [el, ...$el($, el).parents().toArray()].some(
        (node) => self.get(node)?.[v] !== undefined,
      );
    const ghost = new Set<unknown>();
    const desktopOnly = new Set<unknown>();
    for (const el of self.keys()) {
      const desktop = hiddenAt(el, 0);
      const mobile = hiddenAt(el, 1);
      if (desktop && mobile) ghost.add(el);
      else if (desktop) desktopOnly.add(el);
    }
    const outermost = (set: Set<unknown>, also: Set<unknown>) =>
      [...set].filter(
        (el) =>
          !$el($, el)
            .parents()
            .toArray()
            .some((parent) => set.has(parent) || also.has(parent)),
      );

    const hiddenOnDesktop = new Set(
      [...self].filter(([, h]) => h[0] !== undefined).map(([el]) => el),
    );
    const visible = asciiShingles(visibleText(page, hiddenOnDesktop));
    const add = (el: unknown, variant: boolean) => {
      const by = self.get(el)?.[0] ?? self.get(el)?.[1];
      const text = textOf(page, el);
      const duplicate =
        overlap(asciiShingles(text), visible) > DUPLICATE_OVERLAP;
      if (variant && !duplicate) return;
      result.hiddenChars += text.length;
      result.blocks.push({
        pageUrl: page.url,
        selector: by?.selector ?? "",
        technique: variant
          ? `${by?.technique ?? "display:none"} at desktop width`
          : (by?.technique ?? "display:none"),
        chars: text.length,
        duplicate,
        contradictory: CONTRADICTION.test(text),
      });
    };
    for (const el of outermost(ghost, new Set())) add(el, false);
    for (const el of outermost(desktopOnly, ghost)) add(el, true);
  }

  result.blocks.sort((a, b) => b.chars - a.chars);
  return result;
}

const EXPECTED =
  "No text hidden by a stylesheet class, or so little of it that an extractor which cannot evaluate CSS still reads the page a human sees";

const SAMPLE = `<!-- Do not ship parallel copies behind display:none. Render one copy and
     let CSS reposition it, or load the alternate view on demand. -->
<nav class="site-nav">...</nav>
<!-- Not: -->
<nav class="site-nav desktop-only">...</nav>
<nav class="site-nav mobile-only">...</nav>   <!-- .mobile-only{display:none} -->`;

export class CssHiddenGhostContentAudit extends Audit {
  static override meta: AuditMeta = {
    id: "content-extraction/css-hidden-ghost-content",
    category: "content-extraction",
    title: "Ghost content: CSS-hidden text ingested as visible",
    failureTitle: "Ghost content: CSS-hidden text ingested as visible",
    description:
      "Find text that is hidden from human readers by an external stylesheet class but is invisible-as-hidden to every extractor an agent uses, and size it in tokens. Fail if class-hidden text exceeds 15% of the page's total text tokens or 1,000 tokens absolute; separately fail on near-duplicate hidden blocks (a mobile nav or tab-panel set duplicating visible content). Report contradiction risk when hidden text contains prices, availability, or dated claims.",
    scoreDisplayMode: ScoreDisplayMode.Ternary,
    weight: weightForGrade(EvidenceGrade.A, AuditTier.Scored),
    evidenceGrade: EvidenceGrade.A,
    tier: AuditTier.Scored,
    dossier:
      "docs/evidence/audits/content-extraction/css-hidden-ghost-content.md",
    requires: [
      EvidenceKey.OriginReachable,
      EvidenceKey.UnblockedFetches,
      EvidenceKey.RenderedBody,
      EvidenceKey.SampleAdequate,
    ],
    defaultPriority: CheckPriority.Medium,
    guidance: {
      impact:
        "This is provable from source, not inferred. Readability's visibility test consults only node.style.display, node.style.visibility, the hidden attribute and aria-hidden — it explicitly does not evaluate class-based CSS rules from stylesheets. AI crawlers do not render, so no cascade is ever computed. Therefore any subtree hidden by `.mobile-only{display:none}`, `.tab-panel:not(.active){display:none}` or `[data-state=closed]{display:none}` reaches the model as ordinary body text with full weight. Consequence is not just cost: the agent sees three parallel copies of a nav, both the collapsed and expanded FAQ answers, and often stale price text from a hidden variant block, and irrelevant/contradictory context measurably degrades answers.",
      fix: "Stop shipping parallel copies of the same content behind a hiding class. Render one copy and let CSS reposition or restyle it, or load the alternate view on demand. Where a hidden block must stay in the markup — a collapsed tab panel, an off-canvas menu — add the `hidden` attribute or an inline `display:none` alongside the class, because those are the markers a non-rendering extractor does honour. Keep the visually-hidden idiom for short assistive strings only.",
      code: SAMPLE,
      effort: FixEffort.Moderate,
      docsUrl:
        "https://forkpoint.github.io/agent-lighthouse/audits/content-extraction/css-hidden-ghost-content/",
      tags: ["token-economics", "extraction", "ghost-content", "duplication"],
    },
  };

  private recommendation() {
    return {
      priority: CheckPriority.Medium,
      description: CssHiddenGhostContentAudit.meta.description,
      code: SAMPLE,
    };
  }

  async audit(ctx: CheckContext): Promise<AuditResult> {
    const s = await survey(ctx);
    const partial =
      s.crossOrigin > 0
        ? `; ${s.crossOrigin} cross-origin stylesheet not fetched`
        : "";

    if (s.totalChars === 0) {
      return this.notApplicable(
        "No body text on the scanned pages, so there is no ghost content to size.",
        EXPECTED,
        `No body text on the scanned pages${partial}`,
      );
    }

    if (s.blocks.length === 0) {
      return this.pass(
        "No text is hidden by a stylesheet rule an extractor cannot evaluate.",
        EXPECTED,
        `0 est. tokens hidden by CSS class${partial}`,
        ctx.pages[0]?.url,
      );
    }

    const hiddenTokens = Math.round(s.hiddenChars / CHARS_PER_TOKEN);
    const share = s.hiddenChars / s.totalChars;
    const pct = `${(share * 100).toFixed(1)}%`;
    const worst = s.blocks[0]!;
    const duplicates = s.blocks.filter((b) => b.duplicate);
    const contradictory = s.blocks.filter((b) => b.contradictory);
    const found = `${hiddenTokens} est. tokens hidden by CSS class across ${s.blocks.length} block(s), ${pct} of page text${partial}`;

    const detail = `Largest: "${worst.selector}" (${worst.technique}).`;
    const dupeClause =
      duplicates.length > 0
        ? ` ${duplicates.length} block(s) duplicate text that is already visible, so the agent reads the same copy twice.`
        : "";
    const riskClause =
      contradictory.length > 0
        ? ` ${contradictory.length} block(s) carry prices, availability or dated claims that can contradict the visible copy.`
        : "";

    if (
      duplicates.length > 0 ||
      hiddenTokens > HIDDEN_TOKEN_FLOOR ||
      share > HIDDEN_SHARE_FLOOR
    ) {
      return this.fail(
        `${hiddenTokens} est. tokens (${pct} of page text) are hidden only by stylesheet rules, which no non-rendering extractor evaluates. ${detail}${dupeClause}${riskClause}`,
        EXPECTED,
        found,
        this.recommendation(),
        worst.pageUrl,
      );
    }

    return this.warn(
      `${hiddenTokens} est. tokens (${pct} of page text) are hidden only by stylesheet rules, below the 15% and ${HIDDEN_TOKEN_FLOOR}-token thresholds but still ingested. ${detail}${riskClause}`,
      EXPECTED,
      found,
      this.recommendation(),
      worst.pageUrl,
    );
  }
}
