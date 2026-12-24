/**
 * The two pieces of the CSS cascade a non-rendering audit needs to say whether
 * a stylesheet hides an element from a human: whether a rule's at-rule
 * conditions hold at a given viewport width, and how two matching selectors
 * rank. Neither is a full engine. Media evaluation reads only the media type
 * and width features; anything else is reported as unknown so a caller can
 * leave the rule out rather than guess.
 */

/** Viewport widths, in CSS pixels, at which a stylesheet is resolved. */
export const ReferenceViewport = {
  /** A common phone width. */
  Mobile: 375,
  /** A common laptop width, and the one browsing agents typically render at. */
  Desktop: 1280,
} as const;

export type ReferenceViewport =
  (typeof ReferenceViewport)[keyof typeof ReferenceViewport];

/** CSS pixels per `em` or `rem` in a media query, which resolve against the initial font size. */
const PX_PER_EM = 16;

/** A media condition that holds, does not hold, or uses a feature not modelled here. */
type Tri = boolean | undefined;

function and(values: Tri[]): Tri {
  if (values.includes(false)) return false;
  if (values.includes(undefined)) return undefined;
  return true;
}

function or(values: Tri[]): Tri {
  if (values.includes(true)) return true;
  if (values.includes(undefined)) return undefined;
  return false;
}

/** Split on commas that are not inside parentheses or brackets. */
export function splitTopLevel(list: string, separator = ","): string[] {
  const out: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < list.length; i += 1) {
    const ch = list[i];
    if (ch === "(" || ch === "[") depth += 1;
    else if (ch === ")" || ch === "]") depth -= 1;
    else if (ch === separator && depth === 0) {
      out.push(list.slice(start, i).trim());
      start = i + 1;
    }
  }
  out.push(list.slice(start).trim());
  return out.filter(Boolean);
}

function lengthPx(raw: string): number | undefined {
  const match = /^(-?\d*\.?\d+)(px|em|rem)?$/.exec(raw.trim());
  if (!match) return undefined;
  const value = Number(match[1]);
  if (match[2] === "em" || match[2] === "rem") return value * PX_PER_EM;
  // A unitless length is only valid as zero.
  if (match[2] === undefined && value !== 0) return undefined;
  return value;
}

function compare(left: number, op: string, right: number): Tri {
  switch (op) {
    case "<":
      return left < right;
    case "<=":
      return left <= right;
    case ">":
      return left > right;
    case ">=":
      return left >= right;
    case "=":
      return left === right;
    default:
      return undefined;
  }
}

/** One parenthesised media feature, such as `(min-width: 768px)` or `(400px <= width < 900px)`. */
function featureMatches(feature: string, width: number): Tri {
  const body = feature
    .trim()
    .replace(/^\(|\)$/g, "")
    .trim();
  const colon = /^(min-width|max-width|width)\s*:\s*(.+)$/.exec(body);
  if (colon) {
    const px = lengthPx(colon[2]!);
    if (px === undefined) return undefined;
    if (colon[1] === "min-width") return width >= px;
    if (colon[1] === "max-width") return width <= px;
    return width === px;
  }
  // Range syntax, with `width` on either side or between two bounds.
  const parts = body.split(/\s*(<=|>=|<|>|=)\s*/);
  if (parts.length === 3) {
    const [a, op, b] = parts as [string, string, string];
    if (a === "width") {
      const px = lengthPx(b);
      return px === undefined ? undefined : compare(width, op, px);
    }
    if (b === "width") {
      const px = lengthPx(a);
      return px === undefined ? undefined : compare(px, op, width);
    }
    return undefined;
  }
  if (parts.length === 5 && parts[2] === "width") {
    const low = lengthPx(parts[0]!);
    const high = lengthPx(parts[4]!);
    if (low === undefined || high === undefined) return undefined;
    return and([
      compare(low, parts[1]!, width),
      compare(width, parts[3]!, high),
    ]);
  }
  return undefined;
}

/** One media query from a comma-separated list. */
function queryMatches(query: string, width: number): Tri {
  let text = query.trim().toLowerCase();
  let negate = false;
  if (text.startsWith("not ")) {
    negate = true;
    text = text.slice(4).trim();
  }
  if (text.startsWith("only ")) text = text.slice(5).trim();
  // Level 4 `or` between features is not modelled.
  if (/\)\s+or\s+\(/.test(text)) return undefined;

  const terms = text.split(/\s+and\s+/);
  const results: Tri[] = terms.map((term) => {
    if (term.startsWith("(")) return featureMatches(term, width);
    if (term === "all" || term === "screen") return true;
    // print, speech and the deprecated types never describe a screen reader's page.
    return false;
  });
  const result = and(results);
  return negate && result !== undefined ? !result : result;
}

/**
 * Whether a rule's enclosing at-rules hold at a viewport width, outermost
 * first, as `parseCssRules` records them (`media (min-width: 768px)`).
 * `@supports` and `@layer` are taken to hold; `@container` and anything else
 * are unknown.
 */
export function atRulesHold(atRules: readonly string[], width: number): Tri {
  return and(
    atRules.map((prelude) => {
      const name = /^[a-z-]+/i.exec(prelude)?.[0]?.toLowerCase() ?? "";
      if (name === "media") {
        const list = prelude.slice(name.length).trim();
        return or(splitTopLevel(list).map((q) => queryMatches(q, width)));
      }
      if (name === "supports" || name === "layer") return true;
      return undefined;
    }),
  );
}

/** Selector specificity as (ids, classes and attributes and pseudo-classes, types and pseudo-elements). */
export type Specificity = readonly [number, number, number];

/** Pseudo-classes whose specificity is that of their most specific argument. */
const FORWARDING = new Set([
  "not",
  "is",
  "has",
  "matches",
  "-webkit-any",
  "-moz-any",
]);
/** Single-colon spellings that are pseudo-elements. */
const LEGACY_ELEMENTS = new Set([
  "before",
  "after",
  "first-line",
  "first-letter",
]);

function maxSpecificity(list: string): Specificity {
  let best: Specificity = [0, 0, 0];
  for (const member of splitTopLevel(list)) {
    const s = specificity(member);
    if (compareSpecificity(s, best) > 0) best = s;
  }
  return best;
}

/** Index of the `)` closing the `(` at `open`. */
function closing(text: string, open: number): number {
  let depth = 0;
  for (let i = open; i < text.length; i += 1) {
    if (text[i] === "(") depth += 1;
    else if (text[i] === ")") {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return text.length;
}

const IDENT = /[\w\u00a0-\uffff\\-]/;

function readIdent(text: string, from: number): number {
  let i = from;
  while (i < text.length && IDENT.test(text[i]!)) {
    i += text[i] === "\\" ? 2 : 1;
  }
  return i;
}

/** The specificity of one complex selector, per Selectors Level 4. */
export function specificity(selector: string): Specificity {
  let a = 0;
  let b = 0;
  let c = 0;
  let i = 0;
  const text = selector.trim();
  while (i < text.length) {
    const ch = text[i]!;
    if (ch === "#") {
      a += 1;
      i = readIdent(text, i + 1);
    } else if (ch === ".") {
      b += 1;
      i = readIdent(text, i + 1);
    } else if (ch === "[") {
      b += 1;
      const end = text.indexOf("]", i);
      i = end === -1 ? text.length : end + 1;
    } else if (ch === ":") {
      const element = text[i + 1] === ":";
      const start = i + (element ? 2 : 1);
      const end = readIdent(text, start);
      const name = text.slice(start, end).toLowerCase();
      let args = "";
      i = end;
      if (text[i] === "(") {
        const close = closing(text, i);
        args = text.slice(i + 1, close);
        i = close + 1;
      }
      if (element || LEGACY_ELEMENTS.has(name)) c += 1;
      else if (name === "where") {
        // :where() contributes nothing.
      } else if (FORWARDING.has(name)) {
        const [x, y, z] = maxSpecificity(args);
        a += x;
        b += y;
        c += z;
      } else if (/^nth-(last-)?child$/.test(name) && /\sof\s/i.test(args)) {
        const [x, y, z] = maxSpecificity(args.split(/\sof\s/i)[1]!);
        a += x;
        b += y + 1;
        c += z;
      } else b += 1;
    } else if (IDENT.test(ch)) {
      // An identifier no prefix consumed is a type selector.
      c += 1;
      i = readIdent(text, i);
    } else i += 1;
  }
  return [a, b, c];
}

/** Negative, zero or positive as `left` ranks below, equal to or above `right`. */
export function compareSpecificity(
  left: Specificity,
  right: Specificity,
): number {
  return left[0] - right[0] || left[1] - right[1] || left[2] - right[2];
}
