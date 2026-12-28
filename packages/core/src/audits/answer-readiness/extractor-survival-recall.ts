import { isTag, isText, type AnyNode, type Element } from "domhandler";
import type { CheerioAPI } from "cheerio";
import type { AuditMeta, AuditResult } from "#core/types";
import { Audit } from "#core/audit";
import type { CheckContext, PageContext } from "#core/check-context";
import { weightForGrade } from "#core/scorer";
import {
  readabilityArticle,
  isAggressiveDropTarget,
} from "#core/gatherers/extraction";
import { normalizeText, sentences } from "#core/gatherers/text-metrics";
import { parseHtml, allJsonLdNodes } from "#core/parser";
import { hiddenFromReaders, readerText } from "#core/dom-visibility";
import { inPageChrome, OVERLAY_SELECTOR } from "#core/page-chrome";
import {
  AuditTier,
  CheckPriority,
  EvidenceGrade,
  EvidenceKey,
  FixEffort,
  ScoreDisplayMode,
} from "#core/types";

/** Below this share of key spans surviving, an agent reads a different page. */
const RECALL_FLOOR = 0.9;

/** Between the two, some facts are lost depending on the pipeline. */
const WARN_FLOOR = 0.97;

/** Below this share of the page's text kept, the extractor is over-stripping. */
const OVER_STRIP_RATIO = 0.25;

/** Above it, chrome is leaking into what an agent embeds as the page. */
const LEAKAGE_RATIO = 0.85;

/** Words of a span compared for survival. Enough to be unique, short enough to survive reflow. */
const SPAN_WORDS = 8;

/** Chrome the aggressive extractors drop before anything else. */
const AGGRESSIVE_TAGS =
  "script, style, noscript, template, nav, aside, header, footer, form, iframe";

/** The same tags, for testing one element. */
const AGGRESSIVE_TAG_SET = new Set(
  AGGRESSIVE_TAGS.split(",").map((tag) => tag.trim()),
);

/**
 * Elements Readability deletes from the article it kept, with everything
 * inside them (`_prepArticle` in `@mozilla/readability`). Copy inside a
 * `<button>` is the case a site rarely expects: a tab or accordion header
 * that carries a sentence of description loses that sentence.
 */
const READABILITY_STRIP_TAGS = new Set([
  "button",
  "input",
  "textarea",
  "select",
  "footer",
  "aside",
  "object",
  "embed",
  "iframe",
]);

/** Groups of lost spans named in the evidence before the rest are counted. */
const MAX_GROUPS = 6;

/** Characters of a span quoted as an example. */
const EXAMPLE_CHARS = 70;

/** How a span is named to a reader of the report. */
const KIND_LABEL: Record<string, string> = {
  h1: "the h1",
  "section-opener": "a section opening",
  caption: "a table caption",
  dt: "a definition term",
  th: "a table header",
  "json-ld": "a structured-data string",
};

/**
 * Share of the page's text above which a matched element is the page itself.
 *
 * A drop rule that would delete most of the page has matched the page's own
 * wrapper, not a widget. Firecrawl guards the same way: an excluded element
 * that contains its main-content markers is kept.
 */
const MOST_OF_PAGE = 0.5;

/** Elements whose contents are code, not text on the page. */
const CODE_TAGS = new Set(["script", "style", "noscript", "template"]);

/** Elements that hold a link or a control. */
const CONTROL_TAGS = new Set(["a", "button", "select", "option", "label"]);

/** Words in the longest link or button text that is still only a label. */
const LABEL_WORDS = 6;

/** An element's text the way extractor output reads: code dropped, blocks fused. */
function proseText(el: AnyNode): string {
  if (isText(el)) return el.data;
  if (!isTag(el) || CODE_TAGS.has(el.tagName)) return "";
  return el.children.map(proseText).join("");
}

/**
 * Whether the elements hold only short link and control labels: a menu, not a
 * statement. A sentence inside a link or a button is still a fact.
 */
function onlyLabels(nodes: AnyNode[]): boolean {
  return nodes.every((node) => {
    if (isText(node)) return node.data.trim() === "";
    if (!isTag(node) || CODE_TAGS.has(node.tagName)) return true;
    if (!CONTROL_TAGS.has(node.tagName)) return onlyLabels(node.children);
    const words = proseText(node).trim().split(/\s+/);
    return words.length <= LABEL_WORDS;
  });
}

/** The body's text without script, style, noscript or template contents. */
function visibleText($: CheerioAPI): string {
  const body = $("body").clone();
  body.find("script, style, noscript, template").remove();
  return body.text();
}

interface KeySpan {
  kind: string;
  /** The span as a reader sees it, block boundaries kept as spaces. */
  text: string;
  needle: string;
  /** Ancestor chain, outermost first, kept in `details` for tooling. */
  chain: string;
  /** The element the span was read from, for naming what dropped it. */
  el: Element;
}

/** `tag.class#id` for one element, as a fix would name it. */
function describe(el: Element): string {
  const cls = (el.attribs?.["class"] ?? "").split(/\s+/).filter(Boolean)[0];
  const id = el.attribs?.["id"];
  return `${el.tagName}${cls ? `.${cls}` : ""}${id ? `#${id}` : ""}`;
}

/** The chain of ancestors above an element, outermost first. */
function chainOf($: CheerioAPI, el: Element): string {
  const parents = $(el)
    .parents()
    .toArray()
    .filter((parent) => !["html", "body"].includes(parent.tagName))
    .reverse()
    .map(describe);
  return [...parents, describe(el)].join(" > ");
}

/**
 * The last element, in document order, whose text carries `text`.
 *
 * Page content is not a selector. This was `$(':contains("…")')` with a JSON-LD
 * string interpolated into it, and gov.uk publishes the service name "Register
 * your vehicle as off the road (SORN)" — truncated to 40 characters the
 * closing bracket is gone, css-what threw "Parenthesis not matched", and the
 * whole audit reported `scan-error` for a page it had already measured. Any
 * string a site publishes can carry a bracket, a quote or a backslash, so the
 * lookup does not build a selector at all.
 *
 * Reverse order matches what `.last()` returned and lets the common case stop
 * at the first hit instead of testing every element on the page.
 */
function lastElementContaining(
  $: CheerioAPI,
  text: string,
): Element | undefined {
  const all = $("*").toArray() as Element[];
  for (let i = all.length - 1; i >= 0; i--) {
    if ($(all[i]).text().includes(text)) return all[i];
  }
  return undefined;
}

/** The comparison form of a span: its first few words, normalized. */
function needleOf(text: string): string {
  return normalizeText(text).split(" ").slice(0, SPAN_WORDS).join(" ");
}

/**
 * The spans that carry the page's facts.
 *
 * Not "the content" — the specific strings an answer would quote: the title,
 * the opening of each section, table and definition headers, captions, and the
 * structured-data strings that also appear in the prose. Recall is measured
 * against these because losing a `<th>` loses a fact, while losing a paragraph
 * of marketing copy loses nothing.
 */
function keySpans(page: PageContext): KeySpan[] {
  const $ = page.$;
  const spans: KeySpan[] = [];
  const push = (
    kind: string,
    el: Element,
    text: string,
    shown: string = text,
  ): void => {
    // A hidden panel is not on the page a reader sees, and Readability drops
    // it before scoring, so its text is not a fact an extractor lost.
    if (hiddenFromReaders($, el)) return;
    // The same menu and footer stand on every page of the site, and extractors
    // drop them on purpose. The title and the strings the page's own markup
    // repeats are facts wherever they sit.
    if (
      kind !== "h1" &&
      kind !== "json-ld" &&
      (inPageChrome($, el) || $(el).closest(OVERLAY_SELECTOR).length > 0)
    )
      return;
    const clean = text.replace(/\s+/g, " ").trim();
    const needle = needleOf(clean);
    // Two words is the floor for prose, where a single word matches by accident.
    // A header cell is allowed to be one word — "Capacity" is the fact.
    const singleWordKinds = ["caption", "dt", "th"];
    const minWords = singleWordKinds.includes(kind) ? 1 : 2;
    if (needle.split(" ").filter(Boolean).length < minWords) return;
    if (minWords === 1 && needle.length < 4) return;
    if (spans.some((span) => span.needle === needle)) return;
    spans.push({
      kind,
      text: shown.replace(/\s+/g, " ").trim(),
      needle,
      chain: chainOf($, el),
      el,
    });
  };

  const h1 = $("h1").first();
  if (h1.length) push("h1", h1[0] as Element, proseText(h1[0] as Element));

  for (const heading of $("h2, h3").toArray()) {
    const following = $(heading).nextUntil("h1, h2, h3").toArray();
    // The needle is matched against extractor output read with `.text()`,
    // which fuses adjacent blocks, so it is built the same way. The quoted
    // example keeps block boundaries: "+180%Social media" is not on the page.
    if (onlyLabels(following)) continue;
    const body = following.map((el) => proseText(el)).join(" ");
    const opener = sentences(body).slice(0, 2).join(" ");
    const shown = sentences(following.map((el) => readerText($, el)).join(" "))
      .slice(0, 2)
      .join(" ");
    if (opener.trim() !== "")
      push("section-opener", heading, opener, shown || opener);
  }

  for (const selector of ["caption", "dt", "th"]) {
    for (const el of $(selector).toArray() as Element[])
      push(selector, el, proseText(el));
  }

  // Script contents are not prose: a JSON-LD URL is in `.text()` only because
  // the block itself sits in the body.
  const bodyText = normalizeText(visibleText($));
  for (const node of allJsonLdNodes(page.jsonLd)) {
    const walk = (value: unknown): void => {
      if (typeof value === "string") {
        const needle = needleOf(value);
        // Only strings the prose also carries: the rest is machine-only data,
        // which no extractor is expected to keep.
        if (needle.split(" ").length >= 3 && bodyText.includes(needle)) {
          const host = lastElementContaining($, value.slice(0, 40));
          push("json-ld", host ?? ($("body")[0] as Element), value);
        }
        return;
      }
      if (Array.isArray(value)) value.forEach(walk);
      else if (value && typeof value === "object")
        Object.values(value).forEach(walk);
    };
    walk(node);
  }

  return spans;
}

/** A span cut to `max` characters at a word boundary. */
function clip(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const space = cut.lastIndexOf(" ");
  return `${(space > max / 2 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

/**
 * The nearest place on the page a reader can find: the id or heading of the
 * section that holds the element. A CSS chain names every wrapper on the way
 * and reads as noise; one landmark is enough to find the block.
 */
function placeOf($: CheerioAPI, el: Element): string {
  let firstId: string | undefined;
  for (const node of [el, ...$(el).parents().toArray()]) {
    const tag = node.tagName;
    if (tag === "main" || tag === "body" || tag === "html") break;
    const id = node.attribs?.["id"];
    if (
      ["section", "article", "footer", "header", "nav", "aside"].includes(tag)
    ) {
      if (id) return `#${id}`;
      const heading = $(node)
        .find("h2, h3")
        .first()
        .text()
        .replace(/\s+/g, " ")
        .trim();
      if (heading) return `the section headed "${clip(heading, 40)}"`;
      return firstId ? `#${firstId}` : `the <${tag}>`;
    }
    if (id && node !== el) firstId ??= id;
  }
  return firstId ? `#${firstId}` : "the page body";
}

/** Why a span was dropped, grouped by `key` and told to the reader as `label`. */
interface Cause {
  key: string;
  label: string;
  /** What the "What to change" text should say about this cause. */
  fix: string;
}

const BUTTON_TAGS = new Set(["button", "input", "textarea", "select"]);

/** Page landmarks, named by tag rather than by their utility classes. */
const LANDMARK_TAGS = new Set(["footer", "header", "nav", "form"]);

const FIX_BUTTON =
  "Move descriptive copy out of <button> elements: keep the button as a short label and put the sentence in an element next to it.";
const FIX_CONTAINER =
  "Move the facts out of footers, asides and blocks named promo, related or sidebar, or repeat them in the main content.";
const FIX_OUTSIDE =
  "Readability keeps one block of the page and drops the rest. Keep the facts an answer should quote inside one <main> or <article>, or repeat them in the block that holds most of the prose.";
const FIX_CLEANUP =
  "Write the facts as sentences in a paragraph of their section, not only in tabs, cards, badges or other widgets: Readability's clean-up keeps paragraphs and removes blocks made mostly of links, images or controls.";
const FIX_DECLINED =
  "Give the page one block of continuous prose, so Readability has an article to keep.";

/**
 * Share of an element's words above which Readability kept the element.
 * Readability's clean-up removes some blocks inside the article it keeps, so
 * a kept element still misses a few words.
 */
const KEPT_SHARE = 0.5;

/** Words shorter than this are too common to show that an element survived. */
const SHARE_WORD_MIN = 4;

/** Where a span Readability lost sat, relative to the article it kept. */
enum Placement {
  /** Inside the kept article; the clean-up pass removed its block. */
  Cleanup = "cleanup",
  /** Outside the one block Readability kept. */
  Outside = "outside",
}

/**
 * Where a span Readability lost sat relative to the article Readability kept.
 *
 * Readability picks one block as the article, then its clean-up pass
 * (`_cleanConditionally`) removes blocks inside that article with little
 * running prose: tab strips, cards, badges, link lists. Telling the two apart
 * matters for the fix. A span outside the kept block needs moving; a span
 * removed by the clean-up needs writing as prose where it already is.
 */
function readabilityPlacement(
  $: CheerioAPI,
  el: Element,
  readabilityText: string,
  cache: Map<Element, number>,
): Placement {
  const share = (node: Element): number => {
    const known = cache.get(node);
    if (known !== undefined) return known;
    const words = normalizeText(readerText($, node))
      .split(" ")
      .filter((word) => word.length >= SHARE_WORD_MIN);
    const value =
      words.length === 0
        ? 0
        : words.filter((word) => readabilityText.includes(word)).length /
          words.length;
    cache.set(node, value);
    return value;
  };
  for (const node of $(el).parents().toArray()) {
    if (node.tagName === "html") break;
    if (share(node) >= KEPT_SHARE) return Placement.Cleanup;
  }
  return Placement.Outside;
}

/** The element an extractor deletes outright that holds `el`, if any. */
function strippingAncestor(
  $: CheerioAPI,
  el: Element,
  readability: boolean,
  pageChars: number,
): Element | undefined {
  for (const node of [el, ...$(el).parents().toArray()]) {
    const tag = node.tagName;
    if (readability) {
      if (READABILITY_STRIP_TAGS.has(tag)) return node;
      continue;
    }
    if (AGGRESSIVE_TAG_SET.has(tag)) return node;
    if (
      isAggressiveDropTarget(node) &&
      $(node).text().replace(/\s+/g, "").length <= pageChars * MOST_OF_PAGE
    )
      return node;
  }
  return undefined;
}

/** A cause that names the element that deleted the span. */
function elementCause(culprit: Element, who: string): Cause {
  if (BUTTON_TAGS.has(culprit.tagName)) {
    return {
      key: `tag:${culprit.tagName}`,
      label: `inside <${culprit.tagName}> elements, which ${who} with their contents`,
      fix: FIX_BUTTON,
    };
  }
  // A landmark is named by its tag: "footer.relative" tells a reader nothing
  // "<footer>" does not. A block dropped for its name is named by that name.
  const named =
    LANDMARK_TAGS.has(culprit.tagName) ||
    !(culprit.attribs?.["class"] || culprit.attribs?.["id"])
      ? `the <${culprit.tagName}>`
      : describe(culprit);
  return {
    key: `el:${named}`,
    label: `inside ${named}, which ${who}`,
    fix: FIX_CONTAINER,
  };
}

/**
 * Why a span was dropped. A span both extractors lose is told by the element
 * that deletes it, when one does: that element is what a fix moves the fact
 * out of. Readability's own choice of article is the cause only when nothing
 * deleted the span outright.
 */
function causeOf(
  $: CheerioAPI,
  span: KeySpan,
  lostByReadability: boolean,
  lostByAggressive: boolean,
  readabilityDeclined: boolean,
  pageChars: number,
  placement: () => Placement,
): Cause {
  const readabilityCulprit = lostByReadability
    ? strippingAncestor($, span.el, true, pageChars)
    : undefined;
  const aggressiveCulprit = lostByAggressive
    ? strippingAncestor($, span.el, false, pageChars)
    : undefined;
  if (readabilityCulprit) {
    const both =
      aggressiveCulprit !== undefined &&
      AGGRESSIVE_TAG_SET.has(readabilityCulprit.tagName);
    return elementCause(
      readabilityCulprit,
      both ? "both extractors delete" : "Readability deletes",
    );
  }
  if (aggressiveCulprit) {
    return elementCause(aggressiveCulprit, "the aggressive extractor deletes");
  }
  if (lostByReadability && readabilityDeclined) {
    return {
      key: "declined",
      label: "Readability declines the page and returns no article at all",
      fix: FIX_DECLINED,
    };
  }
  if (lostByReadability && placement() === Placement.Cleanup) {
    return {
      key: "cleanup",
      label:
        "in a block with little running prose, which Readability's clean-up removes from the article it keeps",
      fix: FIX_CLEANUP,
    };
  }
  if (lostByReadability) {
    return {
      key: "outside",
      label: "outside the one block Readability kept as the article",
      fix: FIX_OUTSIDE,
    };
  }
  return {
    key: "dropped",
    label: "dropped by the aggressive extractor",
    fix: FIX_CONTAINER,
  };
}

/** What a Firecrawl/Jina-style extractor keeps: chrome and promo blocks dropped. */
function aggressiveText(html: string): string {
  const $ = parseHtml(html);
  $(AGGRESSIVE_TAGS).remove();
  const total = $("body").text().replace(/\s+/g, "").length;
  $("[class], [id]").each((_i, el) => {
    const element = el;
    if (!isAggressiveDropTarget(element)) return;
    const own = $(element).text().replace(/\s+/g, "").length;
    if (own > total * MOST_OF_PAGE) return;
    $(element).remove();
  });
  return $("body").text();
}

export class ExtractorSurvivalRecallAudit extends Audit {
  static override meta: AuditMeta = {
    id: "answer-readiness/extractor-survival-recall",
    category: "answer-readiness",
    title: "Extractor survival recall",
    failureTitle:
      "Facts on this page do not survive the extractors that read it",
    description:
      "Names the spans that carry the page's facts — the `h1`, each section's opening sentences, every `caption`, `dt` and `th`, and the structured-data strings the prose repeats — then runs the page through `@mozilla/readability` and through a Firecrawl/Jina-style stripper and reports which spans did not survive, and what dropped them.",
    scoreDisplayMode: ScoreDisplayMode.Ternary,
    tier: AuditTier.Scored,
    evidenceGrade: EvidenceGrade.B,
    weight: weightForGrade(EvidenceGrade.B, AuditTier.Scored),
    defaultPriority: CheckPriority.High,
    dossier:
      "docs/evidence/audits/answer-readiness/extractor-survival-recall.md",
    requires: [
      EvidenceKey.OriginReachable,
      EvidenceKey.UnblockedFetches,
      EvidenceKey.RenderedBody,
      EvidenceKey.SampleAdequate,
    ],
    guidance: {
      impact:
        'An answer engine never sees the page; it sees whatever its extractor kept. For example, a specification table inside `<aside class="related-specs">` is invisible to every pipeline that strips asides, and the answer about that product gets written without it. The loss is silent: the page looks complete to its author and to every human reviewer.',
      fix: 'Put facts inside the main content container, not in an aside, a footer, or a block whose class says "related" or "promo". Where a table must sit outside the article, repeat its facts in the prose so at least one copy survives.',
      effort: FixEffort.Moderate,
      docsUrl:
        "https://forkpoint.github.io/agent-lighthouse/audits/answer-readiness/extractor-survival-recall/",
      tags: ["retrieval", "extraction", "content", "answer-engines"],
    },
  };

  audit(ctx: CheckContext): AuditResult {
    const page = ctx.pages[0];
    if (!page) {
      return this.notApplicable(
        "No page was fetched, so no extraction could be measured.",
        "At least one fetched page",
        "None",
      );
    }

    const spans = keySpans(page);
    if (spans.length === 0) {
      return this.notApplicable(
        "The page carries no headings, captions, table headers or structured-data strings to track.",
        "Key spans to track through an extractor",
        "None found",
      );
    }

    const html = page.$.html() ?? "";
    const readability = readabilityArticle(html, page.url);
    const readabilityText = normalizeText(readability?.text ?? "");
    // Readability moves an h1 that repeats the title out of the body and into
    // the article title, which every Readability-based pipeline delivers.
    const readabilityTitle = normalizeText(readability?.title ?? "");
    const aggressive = normalizeText(aggressiveText(html));
    const visible = normalizeText(visibleText(page.$));

    const survives = (text: string, span: KeySpan): boolean =>
      text.includes(span.needle);
    const keptByReadability = (span: KeySpan): boolean =>
      survives(readabilityText, span) ||
      (span.kind === "h1" && survives(readabilityTitle, span));

    // A structured-data string is still on the page when its visible copy is
    // stripped: the JSON-LD carries it to every reader that parses it. Its loss
    // is reported, but the status rests on the facts only the prose carries.
    const proseSpans = spans.filter((span) => span.kind !== "json-ld");
    const statusSpans = proseSpans.length > 0 ? proseSpans : spans;
    const readabilityRecall =
      statusSpans.filter(keptByReadability).length / statusSpans.length;
    const aggressiveRecall =
      statusSpans.filter((span) => survives(aggressive, span)).length /
      statusSpans.length;
    const recall = Math.min(readabilityRecall, aggressiveRecall);

    const dropped = spans.filter(
      (span) => !keptByReadability(span) || !survives(aggressive, span),
    );
    const textRatio =
      visible.length === 0
        ? 0
        : Math.min(1, aggressive.length / visible.length);

    const pageChars = visibleText(page.$).replace(/\s+/g, "").length;
    const readabilityDeclined = readability === null;
    const shareCache = new Map<Element, number>();
    const groups = new Map<
      string,
      { who: string; place: string; cause: Cause; spans: KeySpan[] }
    >();
    for (const span of dropped) {
      const lostByReadability = !keptByReadability(span);
      const lostByAggressive = !survives(aggressive, span);
      const cause = causeOf(
        page.$,
        span,
        lostByReadability,
        lostByAggressive,
        readabilityDeclined,
        pageChars,
        () =>
          readabilityPlacement(page.$, span.el, readabilityText, shareCache),
      );
      const who =
        lostByReadability && lostByAggressive
          ? "Both extractors lose"
          : lostByReadability
            ? "Readability loses"
            : "The aggressive extractor loses";
      const place = placeOf(page.$, span.el);
      const key = `${who}|${cause.key}|${cause.key === "declined" ? "" : place}`;
      const group = groups.get(key) ?? { who, place, cause, spans: [] };
      group.spans.push(span);
      groups.set(key, group);
    }
    const ordered = [...groups.values()].sort(
      (a, b) => b.spans.length - a.spans.length,
    );
    const groupLines = ordered.slice(0, MAX_GROUPS).map((group) => {
      const count = group.spans.length;
      const [first] = group.spans;
      const what =
        count === 1
          ? (KIND_LABEL[first?.kind ?? ""] ?? "a span")
          : `${count} spans`;
      // "in the <footer>: inside the <footer>" says it twice.
      const where =
        group.cause.key === "declined" || group.cause.key.startsWith("el:the <")
          ? ""
          : ` in ${group.place}`;
      return `- ${group.who} ${what}${where}: ${group.cause.label}. Example: "${clip(first?.text ?? "", EXAMPLE_CHARS)}"`;
    });
    const rest = ordered.slice(MAX_GROUPS);
    if (rest.length > 0) {
      const restSpans = rest.reduce(
        (sum, group) => sum + group.spans.length,
        0,
      );
      groupLines.push(
        `- ${restSpans} more ${restSpans === 1 ? "span" : "spans"} in ${rest.length} other ${rest.length === 1 ? "place" : "places"}.`,
      );
    }
    const ratioNote =
      textRatio < OVER_STRIP_RATIO
        ? `The aggressive extractor keeps only ${Math.round(textRatio * 100)}% of the page's text, so it may be stripping content along with chrome.`
        : textRatio > LEAKAGE_RATIO
          ? `The aggressive extractor keeps ${Math.round(textRatio * 100)}% of the page's text, so navigation and other chrome reach what an agent embeds.`
          : "";
    const jsonLdLost = dropped.filter((span) => span.kind === "json-ld").length;
    const jsonLdNote =
      jsonLdLost > 0 && proseSpans.length > 0
        ? `Another ${jsonLdLost} lost ${jsonLdLost === 1 ? "span is a structured-data string" : "spans are structured-data strings"} the page's JSON-LD still carries; ${jsonLdLost === 1 ? "it is" : "they are"} listed above but ${jsonLdLost === 1 ? "does" : "do"} not count toward the result.`
        : "";
    // Readability extracts one article. On a page built from sections and
    // widgets, such as a home or landing page, it is expected to drop some of
    // them, and pipelines built on main-content stripping still read the
    // facts. Losing facts to Readability alone is a warning; losing them to
    // the aggressive extractor too is a failure.
    const readabilityOnly =
      readabilityRecall < RECALL_FLOOR && aggressiveRecall >= RECALL_FLOOR;
    const capNote = readabilityOnly
      ? `This is a warning, not a failure: the aggressive extractor keeps ${Math.round(aggressiveRecall * 100)}% of the facts, so only Readability-based pipelines lose them.`
      : "";
    const summary = `Readability keeps ${statusSpans.filter(keptByReadability).length} of ${statusSpans.length} key spans; the aggressive (Firecrawl/Jina-style) extractor keeps ${statusSpans.filter((span) => survives(aggressive, span)).length} of ${statusSpans.length}.`;
    const found = [summary, ...groupLines, jsonLdNote, ratioNote, capNote]
      .filter((line) => line !== "")
      .join("\n");
    const fixes = [...new Set(ordered.map((group) => group.cause.fix))];
    const fix =
      fixes.length > 0
        ? fixes.join(" ")
        : "Move the facts into the main content container, or repeat them in the prose.";
    const lines = dropped.map(
      (span) =>
        `${span.kind} "${span.text.slice(0, 80)}" lost by ${
          keptByReadability(span) ? "the aggressive extractor" : "readability"
        } — it lives in ${span.chain}`,
    );
    const expected = `At least ${RECALL_FLOOR * 100}% of key spans surviving both extractors`;
    const statusDropped = dropped.filter((span) =>
      statusSpans.includes(span),
    ).length;
    const details = {
      keySpans: spans.length,
      spanKinds: [...new Set(spans.map((span) => span.kind))],
      recall: Number(recall.toFixed(3)),
      readabilityRecall: Number(readabilityRecall.toFixed(3)),
      aggressiveRecall: Number(aggressiveRecall.toFixed(3)),
      textRatio: Number(textRatio.toFixed(3)),
      jsonLdSpansLost: jsonLdLost,
      readabilityOnly,
      droppedSpans: lines.slice(0, 100).map((line) => line.slice(0, 1000)),
    };

    if (aggressiveRecall < RECALL_FLOOR) {
      return {
        ...this.fail(
          `${statusDropped} of ${statusSpans.length} key spans do not survive the extractors an agent uses.`,
          expected,
          found,
          fix,
          page.url,
        ),
        displayValue: `${Math.round(recall * 100)}% of facts survive`,
        details,
      };
    }

    if (recall < WARN_FLOOR) {
      return {
        ...this.warn(
          readabilityOnly
            ? `${statusDropped} of ${statusSpans.length} key spans are lost by Readability; the aggressive extractor keeps them.`
            : `${statusDropped} of ${statusSpans.length} key spans are lost by one of the two extractors.`,
          expected,
          found,
          fix,
          page.url,
        ),
        displayValue: `${Math.round(recall * 100)}% of facts survive`,
        details,
      };
    }

    return {
      ...this.pass(
        statusDropped === 0
          ? `All ${statusSpans.length} key spans survive both extractors.`
          : `${statusSpans.length - statusDropped} of ${statusSpans.length} key spans survive both extractors.`,
        expected,
        found,
        page.url,
      ),
      displayValue: `${Math.round(recall * 100)}% of facts survive`,
      details,
    };
  }
}
