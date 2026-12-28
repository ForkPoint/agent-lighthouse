---
audit: answer-readiness/extractor-survival-recall
category: answer-readiness
source_file: packages/core/src/audits/answer-readiness/extractor-survival-recall.ts
slug: extractor-survival-recall
evidence_grade: B
tier: scored
disposition: "new in v2 — graduated from proposal 2026-08-23"
reviewed: 2026-12-26
graduated: 2026-08-23
sources:
  - firecrawl-scrape-api
  - jina-reader
  - mozilla-readability-source
  - anthropic-browser-use-tool
---

# Extractor Survival Recall

> Shipped in v2. Evidence grade **B** · scored tier · unique · implementation: `static-fetch`

## What it checks

Runs the boilerplate-stripping, HTML-to-markdown pipeline that agent readers actually run, then measures what fraction of the page's load-bearing spans survived it. Reports, by name, every key span that was dropped and the container that swallowed it. Also reports the extracted/total text ratio in both directions: over-stripping (answers living in stripped containers) and under-stripping (nav and footer boilerplate diluting the page's embedding).

## Claimed mechanism (falsifiable)

Answer engines and agent readers do not embed raw HTML. They strip boilerplate and convert main content to markdown. Firecrawl's scrape endpoint defaults `onlyMainContent` to true, to "Only return the main content of the page excluding headers, navs, footers, etc." [firecrawl-scrape-api]. Jina Reader "converts a URL or PDF to clean Markdown" [jina-reader]. Readability deletes `aside` and `footer` from the article it keeps [mozilla-readability-source]. These extractors use structural and class-name heuristics. Content placed in <aside>, <footer>, a role=complementary region, or a container whose class matches a stripper blocklist is deleted before embedding, so it can never be retrieved or cited regardless of its quality. Falsifiable and cheap to verify: fetch the same URL through r.jina.ai and check whether the fact is present in the returned markdown.

## Evidence

- **[Scrape endpoint API reference](https://docs.firecrawl.dev/api-reference/endpoint/scrape)** — Firecrawl (vendor-doc, verified 2026-12-26)
  - `onlyMainContent`, default `true`: "Only return the main content of the page excluding headers, navs, footers, etc." The filter runs on the HTML before markdown is made, with no LLM.
- **[Jina Reader](https://jina.ai/reader/)** — Jina AI (vendor-doc, verified 2026-12-26)
  - "Reader converts a URL or PDF to clean Markdown", and "the default pipeline returns cleaned Markdown." `X-Target-Selector` keeps "only the content matching these CSS selectors, for example article, .main-content, #post-body." The page does not list what the default pipeline removes.
- **[Readability.js source](https://raw.githubusercontent.com/mozilla/readability/main/Readability.js)** — Mozilla (vendor-doc, verified 2026-12-26)
  - `_prepArticle` calls `_clean` on `object`, `embed`, `footer`, `link`, `aside`, `iframe`, `input`, `textarea`, `select` and `button`. `UNLIKELY_ROLES` lists `menu`, `menubar`, `complementary`, `navigation`, `alert`, `alertdialog` and `dialog`.
- **[Browser use tool](https://platform.claude.com/docs/en/agents-and-tools/tool-use/browser-use-tool)** — Anthropic (vendor-doc, verified 2026-12-26)
  - `get_page_text`: "Return the page's visible text as plain text, prioritizing the main article content". An agent vendor documents a main-content reader in its tool contract; the extraction itself runs in the developer's handler.

## Example failure

A product page renders its full specification table inside <aside class="product-sidebar">. Readability and every only-main-content extractor drop the aside wholesale. The markdown an answer engine ingests contains marketing prose, and no dimensions, weight or materials. The page can therefore never be cited for the spec questions it is uniquely qualified to answer. A retailer's thinner page that keeps specs in <main> wins the citation instead.

## How it scores

Scored, grade B, weight 0.6, on the first sampled page. Below 90% recall in the aggressive extractor fails. Below 90% in Readability alone, or 90% to 97% in either, warns. The bands are this implementation's own.

**Grade B.** The mechanism is documented behaviour of extraction tools with real adoption, not of a named answer engine. Firecrawl deletes headers, navs and footers by default [firecrawl-scrape-api] (verified 2026-12-26). Readability deletes `aside` and `footer` from its article [mozilla-readability-source] (verified 2026-12-26). Anthropic's `get_page_text` contract asks for "the main article content" [anthropic-browser-use-tool] (verified 2026-12-26). Content in those containers is therefore absent from what these readers return. No AI search vendor documents which extractor it runs, so the grade stops at B.

**Counter-evidence:** Extractors differ. Jina Reader does not document its default removals, and `content-extraction/extraction-determinism` shows three extractors disagreeing on the same page. An answer engine that reads the full DOM or the accessibility tree keeps an `aside`. The 90% and 97% bands come from no source.

## Implementation deviations

- Two extractors run: `@mozilla/readability` and a Firecrawl/Jina-style stripper. They are reported separately, because their disagreement is itself the signal.
- The stripper removes `script`, `style`, `noscript`, `template`, `nav`, `aside`, `header`, `footer`, `form` and `iframe`. It also removes any element with a class token or id that is a whole word from its blocklist (`AGGRESSIVE_DROP_TOKEN_RE` in `gatherers/extraction.ts`). A substring match would hit whole-page wrappers such as `page-content--banner-enabled`.
- A matched element holding more than half the page's text is kept. Such a rule has matched the page, not a widget. Firecrawl guards the same way.
- Recall is the minimum of the two extractors, not the average. A fact that survives only one is lost to half the agents.
- A span survives when its first eight normalized words appear in the output. `caption`, `dt` and `th` spans may be a single word of four characters or more.
- An `h1` survives Readability when the article title contains it. Readability moves a title-repeating `h1` out of the body.
- Section openings and table or definition headers inside the site menu, header or footer (`inPageChrome`) or inside a dialog are not collected. They repeat on every page and extractors drop them on purpose, so their loss is not a loss of this page's facts. An `h1` and a structured-data string count wherever they sit, and so does the footer of an `article`.
- A section that holds only link and control labels of at most six words has no opening to track. A longer text inside a link or a button still counts. Script and style contents are dropped before a span is read.
- Spans inside a hidden subtree are not collected (`hiddenFromReaders`). Readability drops those before scoring.
- JSON-LD strings are key spans only when the visible prose carries them. The prose test and the `textRatio` denominator drop `script`, `style`, `noscript` and `template` first.
- A JSON-LD span's host element is found by walking the DOM in reverse, never by building a `:contains()` selector from page text.
- `textRatio` is reported against its over-strip (0.25) and leakage (0.85) bounds but does not set the status.
- Below 90% recall in the aggressive extractor fails. Below 90% in Readability alone is capped at a warning: Readability extracts one article, and on a page built from sections and widgets, such as a home or landing page, it is expected to drop some of them while main-content pipelines still read the facts. The 90% to 97% warn band is this implementation's own.
- JSON-LD spans are tracked and their losses listed, but recall and the status rest on the other spans. A structured-data string whose visible copy is stripped is still delivered by the JSON-LD to every reader that parses it. When a page has only JSON-LD spans, they set the status.
- The evidence groups lost spans by place and cause, one line each: the section's id or heading, and the element that deleted them. Readability deletes `button`, `input`, `textarea`, `select`, `footer`, `aside`, `object`, `embed` and `iframe` from its article with their contents (`_prepArticle` in `@mozilla/readability`), so copy inside a tab or accordion `<button>` is lost. A span no element deleted is told one of two ways. When an ancestor of the span kept at least half of its words in Readability's output, the span sat inside the article and Readability's clean-up pass (`_cleanConditionally`) removed its block for having little running prose. Otherwise it sat outside the one block Readability kept. The fix text is built from the causes found.
- Quoted examples keep block boundaries as spaces; survival is still matched against `.text()` output, which fuses blocks the same way the extractors do.

## Deferred

- A third extractor. `content-extraction/extraction-determinism` already compares three.
- Per-page assessment. Only `ctx.pages[0]` is measured.
- Exact ancestor chains for JSON-LD spans. The reported chain is the last node whose text contains the string.

## Review history

- 2026-12-26 — grade B held, sources replaced. Neither cited source supported the mechanism: `lh-a11ytree` is Lighthouse's accessibility-tree audit and `websuite-web-agent-failures` measures web-agent task failures. Both removed. The mechanism's "S10" and "S11" meant Jina Reader and Firecrawl; cited now as `jina-reader` and `firecrawl-scrape-api`, with `mozilla-readability-source` and `anthropic-browser-use-tool`. Re-fetched all four. The quote attributed to Jina Reader ("Boilerplate such as navigation, headers, footers, and ads is stripped") is no longer on its page and was replaced.
