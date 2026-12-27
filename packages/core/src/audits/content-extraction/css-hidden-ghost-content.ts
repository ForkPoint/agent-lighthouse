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
  REFERENCE_WIDTHS,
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
/**
 * Class-hidden text above this absolute size is called large in the warning.
 * It does not fail: no source ties a fixed size to a cost, and on a long page
 * this much hidden text can be under 1% of what an extractor reads.
 */
const HIDDEN_TOKEN_FLOOR = 1000;
/** The sr-only clip idiom is legitimate assistive text below this length. */
const SR_ONLY_CHARS = 120;

/** Shorter hidden text is a label or a button, not a parallel copy of content. */
const MIN_DUPLICATE_CHARS = SR_ONLY_CHARS;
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

/** Index of the desktop width in `REFERENCE_WIDTHS`: the reference for duplicates. */
const DESKTOP = REFERENCE_WIDTHS.indexOf(ReferenceViewport.Desktop);

/** One member of a rule's selector list, with what the rule declares. */
interface SelectorRule {
  selector: string;
  /** The rule's selector list, verbatim, reported as evidence. */
  reported: string;
  specificity: Specificity;
  /** Position in document order, so a later rule beats an earlier equal one. */
  order: number;
  /** Declared inside `@layer`, which unlayered declarations beat. */
  layered: boolean;
  /** The rule's `display` declaration, if it has one. */
  display: Declaration | undefined;
  /** A non-`display` hiding declaration, by label, if it has one. */
  technique: string | undefined;
  /** Whether the rule's at-rule conditions hold, per width in `REFERENCE_WIDTHS`. */
  holds: boolean[];
}

/**
 * Every selector that declares `display` or another hiding property, with the
 * widths its at-rules hold at. A rule under a media feature this module does
 * not model holds at none, so it neither hides nor shows anything.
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
    const holds = REFERENCE_WIDTHS.map(
      (width) => atRulesHold(atRules, width) === true,
    );
    if (!holds.includes(true)) return;
    const layered = atRules.some((prelude) => /^layer\b/i.test(prelude));
    for (const selector of splitTopLevel(rule.selector)) {
      out.push({
        selector,
        reported: rule.selector,
        specificity: specificity(selector),
        order,
        layered,
        display,
        technique,
        holds,
      });
    }
  });
  return out;
}

/** Bucket key for a selector: its rightmost id, class or type, or `*`. */
function ruleKey(selector: string): string {
  // The rightmost compound, outside any parentheses or brackets.
  let depth = 0;
  let start = 0;
  for (let i = 0; i < selector.length; i += 1) {
    const ch = selector[i];
    if (ch === "(" || ch === "[") depth += 1;
    else if (ch === ")" || ch === "]") depth -= 1;
    else if (depth === 0 && /[\s>+~]/.test(ch!)) start = i + 1;
  }
  const compound = selector
    .slice(start)
    .replace(/\([^)]*\)|\[[^\]]*\]/g, "")
    .replace(/::?[\w-]+/g, "");
  // An escape can hide a separator; such a selector is tested everywhere.
  if (compound.includes("\\")) return "*";
  const id = /#([\w-]+)/.exec(compound);
  if (id) return `#${id[1]}`;
  const cls = /\.([\w-]+)/.exec(compound);
  if (cls) return `.${cls[1]}`;
  const type = /^([a-z][\w-]*)/i.exec(compound);
  if (type) return type[1]!.toLowerCase();
  return "*";
}

/** The bucket keys an element can match: its id, each class, its type, and `*`. */
function elementKeys(page: PageContext, el: unknown): string[] {
  const $e = $el(page.$, el);
  const keys = ["*"];
  const tag = (el as { tagName?: string }).tagName?.toLowerCase();
  if (tag) keys.push(tag);
  const id = $e.attr("id");
  if (id) keys.push(`#${id}`);
  for (const name of ($e.attr("class") ?? "").split(/\s+/))
    if (name) keys.push(`.${name}`);
  return keys;
}

/** Elements a selector matches in the document, or none when cheerio cannot compile it. */
function matching($: PageContext["$"], selector: string): unknown[] {
  try {
    return $(selector).toArray();
  } catch {
    // A selector cheerio cannot compile, such as `:hover`, matches nothing
    // rather than throwing the whole audit away.
    return [];
  }
}

/** A selector made only of a type, an id and classes, such as `div.card#x`. */
const SIMPLE_COMPOUND =
  /^(?:[a-z][\w-]*)?(?:[.#][a-z_-][\w-]*)+$|^[a-z][\w-]*$/i;

/**
 * The members of `pool` a selector matches, or none when cheerio cannot
 * compile it. A simple compound, which is most of a utility stylesheet, is
 * matched by reading attributes, without compiling a selector.
 */
function matchingWithin(
  $: PageContext["$"],
  selector: string,
  pool: unknown[],
): unknown[] {
  if (SIMPLE_COMPOUND.test(selector)) {
    const type = /^[a-z][\w-]*/i.exec(selector)?.[0]?.toLowerCase();
    const ids = [...selector.matchAll(/#([\w-]+)/g)].map((m) => m[1]!);
    const classes = [...selector.matchAll(/\.([\w-]+)/g)].map((m) => m[1]!);
    return pool.filter((el) => {
      const node = el as {
        tagName?: string;
        attribs?: Record<string, string>;
      };
      if (type && node.tagName?.toLowerCase() !== type) return false;
      const attribs = node.attribs ?? {};
      if (ids.some((id) => attribs["id"] !== id)) return false;
      const own = new Set((attribs["class"] ?? "").split(/\s+/));
      return classes.every((name) => own.has(name));
    });
  }
  try {
    return $(pool as never)
      .filter(selector)
      .toArray();
  } catch {
    return [];
  }
}

interface HiddenBy {
  selector: string;
  technique: string;
}

/** How one element's own rules hide it, per width in `REFERENCE_WIDTHS`. */
type SelfHidden = Array<HiddenBy | undefined>;

/**
 * Whether `a`'s display declaration beats `b`'s in the cascade: importance,
 * then layer (unlayered beats layered for normal declarations, the reverse
 * for `!important`), then specificity, then document order.
 */
function outranks(a: SelectorRule, b: SelectorRule): boolean {
  const important = a.display!.important;
  const layer = a.layered === b.layered ? 0 : a.layered === important ? 1 : -1;
  const rank =
    Number(important) - Number(b.display!.important) ||
    (important === b.display!.important ? layer : 0) ||
    compareSpecificity(a.specificity, b.specificity) ||
    a.order - b.order;
  return rank > 0;
}

/**
 * Resolve, at each reference width, whether the element's own stylesheet
 * rules hide it. `display` follows the cascade in `outranks`. An inline
 * `display` beats every plain rule, and an inline `!important` beats every
 * rule. The other hiding declarations are taken as written, except the clip
 * idiom on a short string, which is assistive text.
 */
function resolveSelf(
  page: PageContext,
  el: unknown,
  rules: SelectorRule[],
  shortText: boolean,
): SelfHidden {
  const inline = declaredValue(
    $el(page.$, el).attr("style") ?? "",
    HidingProperty.Display,
  );
  return REFERENCE_WIDTHS.map((_width, v) => {
    let winner: SelectorRule | undefined;
    for (const rule of rules) {
      if (!rule.holds[v] || !rule.display) continue;
      if (!winner || outranks(rule, winner)) winner = rule;
    }
    const inlineWins =
      inline !== undefined && (inline.important || !winner?.display!.important);
    const hiddenByDisplay = inlineWins
      ? inline.value === "none"
      : winner?.display!.value === "none";
    if (hiddenByDisplay && winner && !inlineWins)
      return { selector: winner.reported, technique: "display:none" };
    const other = rules.find(
      (rule) =>
        rule.holds[v] &&
        rule.technique &&
        !(rule.technique === "clip idiom" && shortText),
    );
    return other
      ? { selector: other.reported, technique: other.technique! }
      : undefined;
  });
}

/** Text of every node not inside one of the hidden subtrees. */
function visibleText(page: PageContext, hidden: Set<unknown>): string {
  const $ = page.$;
  const parts: string[] = [];
  const walk = (node: unknown) => {
    if (hidden.has(node)) return;
    const tag = (node as { tagName?: string }).tagName?.toLowerCase() ?? "";
    if (
      tag === "script" ||
      tag === "style" ||
      tag === "noscript" ||
      tag === "template"
    )
      return;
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
 * Text is ghost content when it is hidden at every reference width: a closed
 * tab panel, a collapsed answer, a drawer. Text a media query shows at some
 * width is a responsive variant some human does see, so it counts only when
 * it is hidden at desktop width and repeats text visible there: the mobile
 * copy of a navigation is the second copy an extractor reads. Each text is
 * counted once, through the outermost block that counts it.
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
    const buckets = new Map<string, SelectorRule[]>();
    for (const rule of rules) {
      const key = ruleKey(rule.selector);
      const list = buckets.get(key) ?? [];
      list.push(rule);
      buckets.set(key, list);
    }

    // Candidates are elements some hiding rule matches, each checked once.
    const text = new Map<unknown, string>();
    const rejected = new Set<unknown>();
    // A selector repeated across rules or breakpoints is matched once.
    const hidingSelectors = new Set(
      rules
        .filter((rule) => rule.display?.value === "none" || rule.technique)
        .map((rule) => rule.selector),
    );
    for (const selector of hidingSelectors) {
      for (const el of matching($, selector)) {
        if (text.has(el) || rejected.has(el)) continue;
        const tag = (el as { tagName?: string }).tagName?.toLowerCase() ?? "";
        const content =
          tag === "script" ||
          tag === "style" ||
          tag === "noscript" ||
          // A rule that hides the whole page is an anti-flicker guard a script
          // lifts at load. A visitor reads this text, so it is not hidden.
          tag === "html" ||
          tag === "body" ||
          // Inert by definition: its contents are a separate fragment, not
          // page text, whatever the stylesheet says about it.
          $el($, el).closest("template").length > 0
            ? ""
            : textOf(page, el);
        // Readability drops inline-hidden nodes already, so their text costs nothing.
        if (
          !content ||
          $el($, el).closest("body").length === 0 ||
          inlineHidden(page, el)
        )
          rejected.add(el);
        else text.set(el, content);
      }
    }

    // Each rule is tested only against the candidates that carry its
    // bucket key, the way a browser hashes its rules, and its selector is
    // compiled once for that whole set.
    const byKey = new Map<string, unknown[]>();
    for (const el of text.keys()) {
      for (const key of elementKeys(page, el)) {
        const list = byKey.get(key) ?? [];
        list.push(el);
        byKey.set(key, list);
      }
    }
    const own = new Map<unknown, SelectorRule[]>();
    for (const [key, list] of buckets) {
      const pool = byKey.get(key);
      if (!pool) continue;
      for (const rule of list) {
        for (const el of matchingWithin($, rule.selector, pool)) {
          const mine = own.get(el) ?? [];
          mine.push(rule);
          own.set(el, mine);
        }
      }
    }
    const self = new Map<unknown, SelfHidden>();
    for (const [el, content] of text) {
      const hidden = resolveSelf(
        page,
        el,
        own.get(el) ?? [],
        content.length < SR_ONLY_CHARS,
      );
      if (hidden.some(Boolean)) self.set(el, hidden);
    }

    // Each element's ancestors, read once, and its hidden state per width
    // through itself or any ancestor.
    const ancestors = new Map<unknown, unknown[]>();
    for (const el of self.keys())
      ancestors.set(el, $el($, el).parents().toArray());
    const hiddenAt = (el: unknown): boolean[] =>
      REFERENCE_WIDTHS.map((_w, v) =>
        [el, ...ancestors.get(el)!].some(
          (node) => self.get(node)?.[v] !== undefined,
        ),
      );
    const hiddenOnDesktop = new Set(
      [...self].filter(([, h]) => h[DESKTOP] !== undefined).map(([el]) => el),
    );

    const visible = asciiShingles(visibleText(page, hiddenOnDesktop));

    // Ancestors before descendants, so an outer counted block covers its
    // contents and a nested block is never counted a second time.
    const ordered = [...self.keys()].sort(
      (a, b) => ancestors.get(a)!.length - ancestors.get(b)!.length,
    );
    const counted = new Set<unknown>();
    for (const el of ordered) {
      if (ancestors.get(el)!.some((parent) => counted.has(parent))) continue;
      const at = hiddenAt(el);
      const everywhere = at.every(Boolean);
      const onDesktop = at[DESKTOP]!;
      if (!everywhere && !onDesktop) continue;
      const content = text.get(el)!;
      // A repeated label is not a second copy of the page's content.
      const duplicate =
        content.length >= MIN_DUPLICATE_CHARS &&
        overlap(asciiShingles(content), visible) > DUPLICATE_OVERLAP;
      // A responsive variant that repeats nothing is a view some human reads.
      if (!everywhere && !duplicate) continue;
      counted.add(el);
      const by = self.get(el)![DESKTOP] ?? self.get(el)!.find(Boolean);
      result.hiddenChars += content.length;
      result.blocks.push({
        pageUrl: page.url,
        selector: by?.selector ?? "",
        technique: everywhere
          ? (by?.technique ?? "display:none")
          : `${by?.technique ?? "display:none"} at desktop width`,
        chars: content.length,
        duplicate,
        contradictory: CONTRADICTION.test(content),
      });
    }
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
      "Find text that is hidden from human readers by an external stylesheet class but is invisible-as-hidden to every extractor an agent uses, and size it in tokens. Fail if class-hidden text exceeds 15% of the page's total text tokens; warn below that; separately fail on near-duplicate hidden blocks (a mobile nav or tab-panel set duplicating visible content). Report contradiction risk when hidden text contains prices, availability, or dated claims.",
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

    if (duplicates.length > 0 || share > HIDDEN_SHARE_FLOOR) {
      return this.fail(
        `${hiddenTokens} est. tokens (${pct} of page text) are hidden only by stylesheet rules, which no non-rendering extractor evaluates. ${detail}${dupeClause}${riskClause}`,
        EXPECTED,
        found,
        this.recommendation(),
        worst.pageUrl,
      );
    }

    return this.warn(
      `${hiddenTokens} est. tokens (${pct} of page text) are hidden only by stylesheet rules, ${hiddenTokens > HIDDEN_TOKEN_FLOOR ? `above ${HIDDEN_TOKEN_FLOOR} tokens but below the 15% share that fails` : `below the 15% share and ${HIDDEN_TOKEN_FLOOR} tokens`}, and still ingested. ${detail}${riskClause}`,
      EXPECTED,
      found,
      this.recommendation(),
      worst.pageUrl,
    );
  }
}
