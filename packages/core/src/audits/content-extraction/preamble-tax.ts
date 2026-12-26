import type { AuditMeta, AuditResult } from "#core/types";
import { Audit } from "#core/audit";
import type { CheckContext } from "#core/check-context";
import { weightForGrade } from "#core/scorer";
import * as cheerio from "cheerio";
import { countTokens } from "#core/gatherers/tokens";
import { readabilityArticle, semanticText } from "#core/gatherers/extraction";
import {
  AuditTier,
  CheckPriority,
  EvidenceGrade,
  EvidenceKey,
  FixEffort,
  ScoreDisplayMode,
} from "#core/types";

/** Below this the page has no main content to locate, so nothing is measured. */
const MIN_CONTENT_CHARS = 200;

/** How much of the extracted content is used as the search needle. */
const NEEDLE_CHARS = 200;

/** Under this many tokens ahead of the content, the preamble is not a problem. */
const WARN_TOKENS = 2000;

/** Above this, the answer is in the low-recall middle and first to be truncated. */
const FAIL_TOKENS = 10_000;

/**
 * A character reference at the start of the string: numeric (`&#8217;`,
 * `&#x201C;`) or named (`&mdash;`). The extractor sees decoded text, so the
 * projection has to decode every reference the browser would, not a short
 * list. WordPress writes curly quotes and dashes this way on most pages.
 */
const CHAR_REF =
  /^&(#[0-9]{1,7}|#[xX][0-9a-fA-F]{1,6}|[A-Za-z][A-Za-z0-9]{1,31});/;

/**
 * Real named references decoded so far. Only names the parser knows are
 * stored, so the cache is bounded by HTML's own table (about 2,200 names)
 * and one page's invented names cannot crowd out another scan's real ones.
 */
const namedRefCache = new Map<string, string>();

/**
 * Unknown names one projection may try to decode. Each try parses a tiny
 * document; past this budget a page is inventing names, and the rest stay
 * literal text.
 */
const UNKNOWN_REF_BUDGET = 256;

/** Unknown-name tries left in the current projection. */
let unknownRefBudget = UNKNOWN_REF_BUDGET;

/** The decoded text of a reference, or undefined when it is not one. */
function decodeCharRef(ref: string): string | undefined {
  if (ref.startsWith("#")) {
    const code =
      ref[1] === "x" || ref[1] === "X"
        ? parseInt(ref.slice(2), 16)
        : parseInt(ref.slice(1), 10);
    // The HTML parser maps NUL, surrogates and out-of-range values to U+FFFD.
    if (code === 0 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff))
      return "\ufffd";
    return String.fromCodePoint(code);
  }
  const cached = namedRefCache.get(ref);
  if (cached !== undefined) return cached;
  if (unknownRefBudget <= 0) return undefined;
  // Let the same HTML parser that built the page decode the name, so the
  // full named-reference table applies. An unknown name stays literal text.
  const literal = `&${ref};`;
  const decoded = cheerio.load(`<p>${literal}</p>`)("p").text();
  if (decoded === literal) {
    unknownRefBudget -= 1;
    return undefined;
  }
  namedRefCache.set(ref, decoded);
  return decoded;
}

/** Blocks whose whole text is invisible to a reader but streamed to an agent. */
const OPAQUE_BLOCK =
  /<(script|style|template|svg|noscript)\b[\s\S]*?<\/\1>|<!--[\s\S]*?-->/gi;

interface Projection {
  /** Visible text of the document with every whitespace character removed. */
  text: string;
  /** For each character of `text`, its offset in the raw body. */
  offsets: number[];
}

/**
 * Project the raw body onto its visible text, keeping a byte offset per character.
 *
 * This is what makes the measurement deterministic rather than a guess: the
 * extracted content is a string with no markup in it, and the question is where
 * that string starts inside a document that is mostly markup. Walking the body
 * once and remembering where each surviving character came from answers it
 * exactly, including when tags sit between two words of a sentence.
 *
 * Whitespace is dropped on both sides of the comparison rather than collapsed.
 * Extractors disagree about whether a tag boundary is a word separator —
 * readability concatenates `<h1>Mugs</h1><p>Sentence` into `MugsSentence` — so
 * any rule about spaces would match one extractor and miss another.
 */
function project(body: string): Projection {
  unknownRefBudget = UNKNOWN_REF_BUDGET;
  const text: string[] = [];
  const offsets: number[] = [];
  let i = 0;

  while (i < body.length) {
    if (body.startsWith("<!--", i)) {
      const end = body.indexOf("-->", i);
      i = end === -1 ? body.length : end + 3;
      continue;
    }
    // A "<" not followed by a tag name, "/", "!" or "?" is text to the HTML
    // tokenizer, as in "3 < 4". Treating it as a tag would swallow the prose
    // up to the next ">" and break the match.
    if (body[i] === "<" && /[a-zA-Z/!?]/.test(body[i + 1] ?? "")) {
      const tagMatch = /^<\s*(\/?)([a-zA-Z][\w:-]*)/.exec(
        body.slice(i, i + 32),
      );
      const end = body.indexOf(">", i);
      const name = tagMatch?.[2]?.toLowerCase();
      const closing = tagMatch?.[1] === "/";
      if (end === -1) break;
      if (
        !closing &&
        name &&
        ["script", "style", "template", "noscript"].includes(name)
      ) {
        const close = body.toLowerCase().indexOf(`</${name}`, end);
        i = close === -1 ? body.length : close;
        continue;
      }
      i = end + 1;
      continue;
    }
    if (body[i] === "&") {
      const ref = CHAR_REF.exec(body.slice(i, i + 40));
      const decoded = ref?.[1] ? decodeCharRef(ref[1]) : undefined;
      if (ref && decoded !== undefined) {
        // Push UTF-16 units, as for raw text, so `offsets` stays aligned
        // with indices into the joined string for astral characters too.
        const visible = decoded.replace(/\s/g, "");
        for (let k = 0; k < visible.length; k++) {
          text.push(visible[k] as string);
          offsets.push(i);
        }
        i += ref[0].length;
        continue;
      }
    }
    const char = body[i] as string;
    if (!/\s/.test(char)) {
      text.push(char);
      offsets.push(i);
    }
    i += 1;
  }

  return { text: text.join(""), offsets };
}

/** The heaviest opaque block ahead of the content, with its line number. */
function largestPreambleNode(
  preamble: string,
): { label: string; tokens: number; line: number } | undefined {
  let best: { label: string; tokens: number; line: number } | undefined;
  for (const match of preamble.matchAll(OPAQUE_BLOCK)) {
    const tokens = countTokens(match[0]);
    if (best && tokens <= best.tokens) continue;
    const index = match.index ?? 0;
    const label = match[1] ? `<${match[1].toLowerCase()}>` : "comment";
    best = { label, tokens, line: preamble.slice(0, index).split("\n").length };
  }
  return best;
}

export class PreambleTaxTokensBeforeTheFirstContentTokenAudit extends Audit {
  static override meta: AuditMeta = {
    id: "content-extraction/preamble-tax",
    category: "content-extraction",
    title: "Preamble tax: tokens before the first content token",
    failureTitle: "The answer sits behind thousands of tokens of preamble",
    description:
      "Measures how many `o200k_base` tokens an agent must stream past before the first sentence of the main content appears, by locating the extracted content inside the raw response body. Reports the offset in tokens and as a share of the document, and names the single heaviest block sitting in front of the content.",
    // Grade C: Lost in the Middle measures position inside a model's context,
    // not inside a served HTML page. No source documents an agent that places
    // raw HTML in context or truncates a fetch at a stated cap.
    scoreDisplayMode: ScoreDisplayMode.Informative,
    tier: AuditTier.Informative,
    evidenceGrade: EvidenceGrade.C,
    weight: weightForGrade(EvidenceGrade.C, AuditTier.Informative),
    defaultPriority: CheckPriority.Medium,
    dossier: "docs/evidence/audits/content-extraction/preamble-tax.md",
    requires: [
      EvidenceKey.OriginReachable,
      EvidenceKey.UnblockedFetches,
      EvidenceKey.RenderedBody,
      EvidenceKey.SampleAdequate,
    ],
    guidance: {
      impact:
        "An agent that placed the served HTML in context as a linear stream, inline blocks included, would see DOM order as context order. For such an agent, a critical-CSS block and a serialized state blob ahead of the content would push the answer toward the middle of the context window, where retrieval is measurably weakest, and a fetch truncated at a byte or token cap would cut the answer first. No cited source documents an agent that reads raw HTML this way or names its truncation cap, so this is a plausible inference, not a documented cost.",
      fix: "Move inline `<style>` and `<script>` blocks below the main content or into external files, and put `<main>` as early in the body as the layout allows. Where critical CSS must be inline, keep it to the rules that paint the first screen rather than the whole stylesheet.",
      code: `<!-- The answer arrives 40k tokens in -->
<head><style>/* the entire stylesheet */</style></head>
<body><script>window.__STATE__ = { /* 30k tokens */ }</script>
  <main><h1>How to descale a kettle</h1><p>Fill it with...</p></main>
</body>

<!-- The answer arrives first -->
<head><link rel="stylesheet" href="/app.css"></head>
<body><main><h1>How to descale a kettle</h1><p>Fill it with...</p></main>
  <script src="/state.js" defer></script>
</body>`,
      effort: FixEffort.Moderate,
      docsUrl:
        "https://forkpoint.github.io/agent-lighthouse/audits/content-extraction/preamble-tax/",
      tags: ["tokens", "context-window", "content", "truncation"],
    },
  };

  audit(ctx: CheckContext): AuditResult {
    const page = ctx.pages[0];
    if (!page) {
      return this.notApplicable(
        "No page was fetched, so no preamble could be measured.",
        "At least one fetched page",
        "None",
      );
    }

    const html = page.$.html() ?? "";
    const body = page.fetchResult.body ?? "";
    const article = readabilityArticle(html, page.url);
    const extracted = article ?? semanticText(html);

    if (extracted.text.length < MIN_CONTENT_CHARS) {
      return this.notApplicable(
        "No main content long enough to locate in the response body.",
        `At least ${MIN_CONTENT_CHARS} characters of extractable main content`,
        `${extracted.text.length} characters extracted by ${extracted.source}`,
      );
    }

    const projection = project(body);
    const needle = extracted.text.replace(/\s+/g, "").slice(0, NEEDLE_CHARS);
    const at = projection.text.indexOf(needle);

    if (at === -1) {
      // Guessing an offset would invent the finding rather than measure it.
      return this.notApplicable(
        "The extracted main content could not be located in the raw response body, so the preamble was not measured.",
        "Extracted content locatable in the response body",
        `Content extracted by ${extracted.source} does not appear in the served body`,
      );
    }

    const offset = projection.offsets[at] ?? 0;
    const preamble = body.slice(0, offset);
    const preambleTokens = countTokens(preamble);
    const documentTokens = countTokens(body);
    const preambleShare =
      documentTokens === 0 ? 0 : preambleTokens / documentTokens;
    const largest = largestPreambleNode(preamble);

    const culprit = largest
      ? ` Largest block ahead of the content: ${largest.tokens} tokens, ${largest.label} at line ${largest.line}.`
      : "";
    const found = `${preambleTokens} tokens (${(preambleShare * 100).toFixed(1)}% of the document) precede the first content token, extracted by ${extracted.source}.${culprit}`;
    // The rule passes at exactly WARN_TOKENS, so "fewer than" misstated it.
    const expected = `At most ${WARN_TOKENS} tokens before the first content token`;
    const details = {
      preambleTokens,
      documentTokens,
      preambleShare: Number(preambleShare.toFixed(4)),
      extractor: extracted.source,
      largestNodeTokens: largest?.tokens ?? 0,
      largestNode: largest?.label ?? "",
      largestNodeLine: largest?.line ?? 0,
    };

    if (preambleTokens > FAIL_TOKENS) {
      return {
        ...this.fail(
          `An agent streams ${preambleTokens} tokens before reaching your content.`,
          expected,
          found,
          "Move inline style and script blocks below the main content or into external files.",
          page.url,
        ),
        displayValue: `${preambleTokens} tokens of preamble`,
        details,
      };
    }

    if (preambleTokens > WARN_TOKENS) {
      return {
        ...this.warn(
          `An agent streams ${preambleTokens} tokens before reaching your content.`,
          expected,
          found,
          "Move the heaviest inline block below the main content.",
          page.url,
        ),
        displayValue: `${preambleTokens} tokens of preamble`,
        details,
      };
    }

    return {
      ...this.pass(
        `Content starts ${preambleTokens} tokens into the document.`,
        expected,
        found,
        page.url,
      ),
      displayValue: `${preambleTokens} tokens of preamble`,
      details,
    };
  }
}
