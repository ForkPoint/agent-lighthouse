---
audit: answer-readiness/text-fragment-addressability
category: answer-readiness
source_file: packages/core/src/audits/answer-readiness/text-fragment-addressability.ts
slug: text-fragment-addressability
evidence_grade: A
tier: scored
disposition: "new in v2 — graduated from proposal 2026-08-22"
reviewed: 2026-12-26
graduated: 2026-08-22
sources:
  - webdev-text-fragments
  - google-featured-snippets
  - wicg-text-fragments-source
---

# Text-Fragment Citation Addressability

> Shipped in v2. Evidence grade **A** · scored tier · unique · implementation: `static-fetch`

## What it checks

Determines whether a citing surface can construct a working `#:~:text=` deep link to the page's actual answer sentences. Warns on the documented `Document-Policy: force-load-at-top` opt-out header. It then simulates the spec's matching algorithm over the parsed DOM. Each candidate answer span must be in rendered text, either inside one block-level element or reachable as a `start,end` range whose start and end terms each sit inside one block. Outputs the working fragment URLs as a fix artifact.

## Claimed mechanism (falsifiable)

Google Search auto-generates text-fragment URLs to land users on the exact featured-snippet text [google-featured-snippets] [webdev-text-fragments], and the spec requires each of prefix/start/end/suffix to match within a single block-level element, while a `start,end` range may cross blocks [wicg-text-fragments-source]. When an answer sits only in text the page does not render, or the header opt-out is set, the fragment fails and the link lands at page-top [google-featured-snippets]. Falsifiable and directly testable: take the citing surface's own generated URL, load it, and observe whether the browser scrolls and highlights.

## Evidence

- **[Text fragments](https://web.dev/articles/text-fragments)** — Google / web.dev (vendor-doc, verified 2026-12-26)
  - Names the consumer and the technology: "Clicking a featured snippet takes the user directly to the featured snippet text on the source web page. This works thanks to automatically created Text Fragments URLs." Restates the boundary rule: "Each of `prefix-`, `start`, `end`, and `-suffix` can only match text within a single block-level element." Documents the opt-out header `Document-Policy: force-load-at-top`. Support: Chrome 89, Edge 89, Firefox 131, Safari 18.2.
- **[Featured snippets and your website](https://developers.google.com/search/docs/appearance/featured-snippets)** — Google Search Central (vendor-doc, verified 2026-12-26)
  - "Clicking a featured snippet takes the user directly to the section of the page that appeared in the featured snippet." "Scrolling to the position that appeared in the snippet happens automatically, without any additional annotation by the site." When "our systems can't confidently determine exactly where within a page to direct a click", the user lands at the top of the page.
- **[Text Fragments specification](https://wicg.github.io/scroll-to-text-fragment/)** — WICG (draft-spec, verified 2026-12-26)
  - A Draft Community Group Report, "not a W3C Standard nor is it on the W3C Standards Track". Defines the matching rule: "each of prefix, start, end, and suffix will only match text within a single block". `force-load-at-top` is "used to prevent all types of scrolling when loading a new document, including but not limited to text directives."

## Example failure

A FAQ page keeps every answer inside a collapsed panel marked `hidden`. The matcher searches only rendered text, so no fragment reaches any answer, and a featured-snippet click lands at the top of the page. Switching the panels to `hidden="until-found"` or `<details>` keeps them collapsed and reachable. A site that sends `Document-Policy: force-load-at-top` gets a warning: the header turns off fragment scrolling for the whole document.

## How it scores

Scored, grade A, weight 1.0, on the first sampled page. The opt-out header warns: the site sets it on purpose, and no source documents a cost beyond landing at page-top. Any candidate answer span that no text fragment can reach fails. No candidate spans is not applicable.

**Grade A.** Google documents a shipped consumer by name. Featured-snippet clicks scroll to the snippet text "automatically, without any additional annotation by the site" [google-featured-snippets], and web.dev names the mechanism as "automatically created Text Fragments URLs" [webdev-text-fragments] (verified 2026-12-26). The spec states the single-block rule this audit simulates [wicg-text-fragments-source]. A vendor documenting that a named surface reads the signal is grade A. The evidence policy counts a documented search-engine consumer, and featured snippets are a Google Search surface.

**Counter-evidence:** The documented consumer is Google Search's featured snippet, not an AI assistant. No Google page documents text fragments on AI Overviews or AI Mode links, and no other AI vendor documents generating them. A site's cost is also bounded: Google says a link it cannot place lands at the top of the page, so the answer is still reachable. The specification is a community-group draft, though four browser engines ship it. Two commercial studies of AI Mode citation links disagree, one measuring fragment links on about half of them and the other on none since May 2026, so neither is cited for the grade.

## Implementation deviations

- Each text node belongs to its nearest block ancestor. The run of text nodes sharing one is a block, broken at every block-level child. A span inside one run is addressed whole. A span that crosses runs is addressed as a `start,end` range: the first five words of its part in the first run, and the last five words of its part in the last run. Headless Chromium landed on such a range on 2026-12-26, and did not land on a single term that crossed two blocks.
- Block-level means the spec's element list. CSS `display` overrides are not consulted, so no layout engine is needed.
- The matcher searches rendered text only (`notRendered`). `hidden`, inline `display:none` or `visibility:hidden`, a closed `<dialog>` and `<template>` hide text. `hidden="until-found"` and `aria-hidden` content stay searchable. A FAQPage answer found only in hidden text fails with that reason.
- Duplicate inline `display` and `visibility` declarations resolve as a browser would: the last valid one at the winning `!important` priority wins. `visibility` can be set back by a descendant. A value with `var()` never counts as hiding.
- Ambiguity is counted over the same block runs. A repeated span uses same-block context: a prefix when the block has text before the span, otherwise a suffix. Emitted URLs use at most five words of context. A repeated span with no context still passes: the browser scrolls to the first match, which carries the same text.
- Soft hyphens, zero-width characters and curly quotes are not findings. Headless Chromium matched a fragment written without them, and with straight quotes, against text that held them (checked 2026-12-26).
- Terms percent-encode `-` and `,` so they cannot read as the fragment's own delimiters.
- Spans over 300 characters use the `start,end` form, first and last five words.
- A heading that follows a heading introduces no span. A following element with no block descendant gives its first sentence. A wrapper with block descendants gives the sentence its leaf blocks finish within three blocks. A wrapper that finishes none is a grid, carousel or menu and is skipped.
- A block that ends no sentence, followed by one that opens with a capital letter, is a label. The sentence starts at the second block. A sentence split across sibling blocks continues in lower case and is addressed as a range.
- Spans under three words are labels and are skipped.
- Candidate spans and heading labels leave out the text of `<script>`, `<style>`, `<noscript>` and `<template>` children. CSS-in-JS libraries place a `<style>` inside the element they style, and its CSS is never rendered.
- `Document-Policy` is read from the response header only. A `<meta http-equiv>` neither sets the policy nor proves it is set.

## Deferred

- A headless variant against the post-JS DOM, to catch injected answers and `::before`/`::after` text.
- The character and range checks were run in headless Chromium only. Firefox and Safari matching was not tested.
- Bare text beside block children inside the element after a heading is matched but not taken as the span.
- A list after a heading is not split into one candidate per item.

## Review history

- 2026-12-26 — grade A held, sources repaired. Three of four `sources:` ids were unrelated: `playwright-actionability` (click actionability checks) and `mcp-spec-2026-07-28-versioning` and `mcp-spec-2026-07-28-tools` (MCP specification pages). Removed. Added the existing records `google-featured-snippets` and `wicg-text-fragments-source`, which the "(S12)" and "(S2, S3)" references in the mechanism meant. Re-fetched all three. The published grade reasoning and counter-evidence are new.
- 2026-12-26 (14.0.0) — grade A held under the policy's search-consumer rule: featured snippets are a Google Search surface. Three false findings removed. A span split across blocks is now addressed as a `start,end` range, which the spec allows and Chromium lands on. A repeated span with no context passes, because the browser takes the first match. The soft-hyphen, zero-width and smart-quote warning is gone: Chromium's matcher ignores the first two and matches straight quotes against curly ones. The `force-load-at-top` header warns instead of failing.
