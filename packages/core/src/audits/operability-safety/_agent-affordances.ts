import type { Element } from "domhandler";
import type { CheerioAPI } from "cheerio";
import type { CssRule } from "#core/gatherers/css-rules";

/**
 * Shared signal sets for the agent-operability audits.
 *
 * Three audits in this category each need the same two answers — "does this
 * element look clickable?" and "does this class name carry state?" — and one
 * needs accessible-name resolution. Written once so the patterns cannot drift
 * apart between them.
 */

/** Tags that carry an interactive role with no ARIA attribute needed. */
export const NATIVE_INTERACTIVE: ReadonlySet<string> = new Set([
  "a",
  "button",
  "input",
  "select",
  "textarea",
  "summary",
  "details",
  "option",
  "label",
]);

/** Class and data-attribute names that advertise a click target. */
export const CLICKABILITY_CLASS_RE =
  /(^|[-_])(btn|button|cta|link|clickable|tile|card-link|toggle)([-_]|$)/;

/** Class names that carry a control's state in CSS rather than in ARIA. */
export const STATE_CLASS_RE =
  /(^|[-_])(is-)?(active|selected|on|off|open|expanded|checked|current|enabled)([-_]|$)/;

/** Inline handler attributes that make a non-interactive tag clickable. */
const INLINE_HANDLERS = [
  "onclick",
  "onmousedown",
  "onkeydown",
  "onmouseup",
  "onkeypress",
];

/** Whether the element carries an inline handler attribute of its own. */
export function hasInlineHandler(el: Element): boolean {
  const attribs = el.attribs ?? {};
  return INLINE_HANDLERS.some((handler) => Boolean(attribs[handler]));
}

/** Calls that keep a click from reaching the enclosing element. */
const STOPS_PROPAGATION =
  /\b(stopPropagation|stopImmediatePropagation|cancelBubble)\b/;

/**
 * Whether one of the element's inline handlers stops the event there. Only
 * then is its action independent of an enclosing control: any other handler,
 * such as an analytics call, runs and lets the click reach the control.
 */
export function stopsPropagation(el: Element): boolean {
  const attribs = el.attribs ?? {};
  return INLINE_HANDLERS.some((handler) =>
    STOPS_PROPAGATION.test(attribs[handler] ?? ""),
  );
}

/** A declaration block that sets the hand cursor, whatever else it carries. */
const CURSOR_POINTER = /(^|;)\s*cursor\s*:\s*pointer\b/;
const SIMPLE_CLASS_SELECTOR = /^\.(-?[a-zA-Z_][a-zA-Z0-9_-]*)$/;

/**
 * Prepare an element predicate for one page survey with fixed CSS input.
 *
 * Three independent signals, any one of which is enough: an inline handler
 * attribute, a class or `data-*` name from the clickability vocabulary, or a
 * stylesheet rule that gives it the hand cursor. The CSS arm is why the
 * caller passes the rules the css-rules gatherer collected.
 */
export function createClickSignalMatcher(
  $: CheerioAPI,
  rules: readonly CssRule[] = [],
): (el: Element) => boolean {
  // One fixed stylesheet per survey. Index ordinary single-class selectors,
  // but leave complex or context-sensitive selectors to Cheerio's .is().
  const classes = new Set<string>();
  const selectors = new Set<string>();
  const options = $.root().options;
  for (const rule of rules) {
    if (!CURSOR_POINTER.test(rule.declarations)) continue;
    const simpleClass = options.quirksMode
      ? undefined
      : SIMPLE_CLASS_SELECTOR.exec(rule.selector)?.[1];
    if (simpleClass) classes.add(simpleClass);
    else selectors.add(rule.selector);
  }

  return (el: Element): boolean => {
    const attribs = el.attribs ?? {};

    if (hasInlineHandler(el)) return true;

    for (const token of (attribs["class"] ?? "").split(/\s+/)) {
      if (classes.has(token) || CLICKABILITY_CLASS_RE.test(token)) return true;
    }
    for (const name of Object.keys(attribs)) {
      if (
        name.startsWith("data-") &&
        name.split(/\s+/).some((token) => CLICKABILITY_CLASS_RE.test(token))
      )
        return true;
    }

    if (selectors.size === 0) return false;
    const element = $(el);
    for (const selector of selectors) {
      // A stylesheet may carry selectors cheerio cannot parse (vendor
      // pseudo-elements, `:has()` in older builds). One of those must not take
      // the audit down, so an unparseable selector is skipped, not fatal.
      try {
        if (element.is(selector)) return true;
      } catch {
        continue;
      }
    }

    return false;
  };
}

/** Collapse whitespace and trim, the way an accessible name is computed. */
function flatten(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

/**
 * The element's accessible name, resolved in accname order.
 *
 * `aria-labelledby` wins over `aria-label`, which wins over the element's own
 * text, then `title`, then a child image's `alt`, then a child SVG's `<title>`.
 * Returns an empty string when nothing resolves — which is exactly the state
 * that keeps an element out of an agent's snapshot.
 */
export function accessibleName(el: Element, $: CheerioAPI): string {
  const attribs = el.attribs ?? {};

  const labelledBy = attribs["aria-labelledby"];
  if (labelledBy) {
    const parts = labelledBy
      .split(/\s+/)
      .filter(Boolean)
      // Resolved by attribute rather than by an `#id` selector: an id is
      // author-controlled and may carry characters a selector cannot hold,
      // and `CSS.escape` is a browser global this package does not have.
      .map((id) =>
        flatten(
          $("[id]")
            .filter((_i, e) => e.attribs["id"] === id)
            .first()
            .text(),
        ),
      )
      .filter(Boolean);
    if (parts.length > 0) return parts.join(" ");
  }

  const label = flatten(attribs["aria-label"] ?? "");
  if (label) return label;

  const own = flatten($(el).text());
  if (own) return own;

  const title = flatten(attribs["title"] ?? "");
  if (title) return title;

  const alt = flatten($(el).find("img[alt]").first().attr("alt") ?? "");
  if (alt) return alt;

  const svgTitle = flatten($(el).find("svg > title").first().text());
  if (svgTitle) return svgTitle;

  return "";
}

/**
 * A selector matching one element by id, whatever characters the id uses.
 *
 * `#${id}` is not safe: an id is any non-whitespace string, and frameworks emit
 * ids the CSS identifier grammar cannot express. React's `useId` produces
 * `:r0:`, which parses as a pseudo-class and makes the selector engine throw —
 * a live storefront killed a whole audit with `Unknown pseudo-class :-tab-0`.
 * An attribute selector sidesteps the identifier grammar entirely, so only the
 * quote and the backslash need escaping.
 */
export function idSelector(id: string): string {
  return `[id="${id.replace(/["\\]/g, "\\$&")}"]`;
}

/** A stable, compact element label for a finding. */
export function hintFor(tag: string, attribs: Record<string, string>): string {
  const id = attribs["id"] ? `#${attribs["id"]}` : "";
  const cls = attribs["class"]
    ? `.${attribs["class"].split(/\s+/).filter(Boolean).join(".")}`
    : "";
  const role = attribs["role"] ? ` role="${attribs["role"]}"` : "";
  return `<${tag}${id}${cls}${role}>`;
}

export { isElement } from "#core/dom-visibility";
