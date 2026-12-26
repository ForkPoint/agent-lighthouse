---
audit: content-extraction/content-depth
category: content-extraction
source_file: packages/core/src/audits/content-extraction/content-depth.ts
slug: content-depth
evidence_grade: C
tier: informative
disposition: "informative on 2026-12-26"
reviewed: 2026-12-26
recommended_tier: informative
consumers:
  - Cloudflare Markdown for Agents
  - trafilatura
  - Mozilla Readability
  - Anthropic read_page / get_page_text (50k char cap)
  - web-agent observation pipelines
signals:
  - name: Content depth and text-to-boilerplate token ratio
    grade: C
    domain: semantic-dom-a11y
sources:
  - cloudflare-markdown-for-agents
  - observation-reduction-paper
  - trafilatura-corefunctions
  - anthropic-browser-use-tool
  - mozilla-readability-source
  - google-ai-features-docs
---

# content-depth (`6.14`)

> semantic-html · source `content-depth.ts` · evidence grade **C** · informative tier

## What it checks

Counts the words in each sampled page's main content and compares each count with a fixed floor of 300 words. A page passes when it has more than 300 words, so exactly 300 is thin. The audit passes when every page clears the floor. It warns when more than half the pages clear it, or when the first page (the homepage) clears it whatever the others do. Otherwise it fails. The message names the lowest count. A scan with no sampled pages is not applicable.

Words are whitespace-separated runs. A run in a script written without spaces (Chinese, Japanese, Thai, Lao, Khmer, Myanmar) is split into words by ICU word segmentation (`Intl.Segmenter`). Block elements such as `<p>`, `<li>` and `<td>` end a word even when minified markup puts no whitespace between them.

## Limits

- No cited source supports a word-count floor. The ratio evidence below measures the text-to-boilerplate ratio. Its own counter-evidence states that word-count minimums have no support in any source found for this domain. The 300-word floor, and the claim that shorter pages produce weak embeddings and are excluded from AI answers, are not documented by any source this dossier cites.
- Segmentation of spaceless scripts follows the runtime's ICU dictionary. A Japanese word count is therefore an estimate, and the same 300 floor is applied to it as to English.
- Inline elements still join without a separator, as a browser renders them. `<span>a</span><span>b</span>` counts as one word.
- The floor applies to every page type. A contact page or a product page with a short description is judged by the same 300 words as an article.

## How it scores

Informative, weight 0. The verdict is shown in the report and never moves a score. Every page above 300 words passes; more than half, or the homepage, warns; otherwise fail.

**Grade C.** Google Search documents the opposite of a word floor: "There's no ideal page length, and in the end, make pages for your audience, not just for generative AI search" ([AI optimization guide](https://developers.google.com/search/docs/fundamentals/ai-optimization-guide), verified 2026-12-26). The search-consumer policy does not move the grade: the 300-word number has no source, from a search engine or anyone else.

## Implementation deviations

- Words are counted in the `<main>` that holds the most text, via `getMainContentText`. A `<main>` inside a `<template>` is ignored. Storefronts often ship an empty first `<main>` stub.
- When no `<main>` holds text, the count falls back to the whole `<body>`, page chrome included.

## Evidence

### Signal: Content depth and text-to-boilerplate token ratio — grade C (semantic-dom-a11y)

**Mechanism:** Chrome is everything that is not main content: nav, repeated headers and footers, wrapper divs, inline scripts. The larger its share of a page's serialized bytes and tokens, the smaller the fraction of the page that survives extraction into the model's context — and the more likely a fixed truncation cap severs real content. Conversely a page with too little actual content relative to its scaffolding gives an extractor nothing substantive to return.

**Grade: C** — The audit counts words against a 300-word floor. No source documents a consumer that reads a word count or sets a floor. Google's guide for its generative AI features says the opposite: "There's no ideal page length, and in the end, make pages for your audience, not just for generative AI search" [google-ai-features-docs] (verified 2026-12-26). A thin-content floor is a community convention with no documented consumer, which is grade C, so the audit is informative with weight 0.

**Ratio audits' evidence, not this audit's grade.** The measurements below support a different claim, the cost of boilerplate relative to main content, and that claim is graded separately by the ratio audits. They were quantified from three independent directions rather than asserted. Cloudflare measured one real blog post at 16,180 HTML tokens against 3,150 in markdown, an 80% reduction. It attributed the delta to "the `<div>` wrappers, nav bars, and script tags that pad every real web page and have zero semantic value". For the ratio audits, strong empirical evidence of an effect with no vendor stating a requirement is grade B. This audit stays grade C. The ratio evidence does not carry the stronger claim that less boilerplate is always better. The same study found high-capability models performed _better_ on the fuller HTML: Claude Sonnet 4.6 by 14.6pp, GPT-5.1 by 17.5pp. They exploit layout for action grounding.

**Evidence:** Quantified from three independent directions. Cloudflare measured a real blog post at 16,180 HTML tokens against 3,150 in markdown — an 80% reduction. It attributed the delta explicitly to 'the <div> wrappers, nav bars, and script tags that pad every real web page and have zero semantic value'. The response ships an x-markdown-tokens header with the markdown token count [cloudflare-markdown-for-agents]. The 2026 observation study measured HTML at about 56,653 input tokens per agent step, against about 6,720 for the accessibility tree. That is a gap of roughly 8.4x [observation-reduction-paper]. trafilatura's stated purpose is to 'remove the noise consisting of recurring elements (headers and footers, ads, links/blogroll)' [trafilatura-corefunctions]. Readability does the same job, via link-density and text-density scoring [mozilla-readability-source]. Truncation is real and first-party: Anthropic's read_page caps output at 50,000 characters and truncates at a line boundary [anthropic-browser-use-tool].

**Counter-evidence:** Do not treat 'less boilerplate is always better' as proven. The same study that quantifies the token gap found high-capability models perform better on the fuller HTML observation: Claude Sonnet 4.6 by 14.6pp, GPT-5.1 by 17.5pp. They exploit layout information for action grounding. Only weaker models degrade under long inputs [observation-reduction-paper]. No published source defines an acceptable text-to-boilerplate threshold; any specific number an audit uses (e.g. 'main content must be >40% of tokens') is invented and must be presented as a heuristic, not as a standard. Google's guide for its generative AI features names no content-ratio or length requirement: "There's no ideal page length" and "sometimes shorter (or longer!) pages can work well depending on your audience and subject matter" [google-ai-features-docs] (verified 2026-12-26). Word-count style 'content depth' minimums in particular have no support in any source found for this domain — score the RATIO with a documented mechanism, not an arbitrary length floor.

## Review history

2026-12-26: Word count corrected, no grade, tier or source change. A
6,600-character Japanese page counted as one word and failed; runs in
spaceless scripts are now segmented with `Intl.Segmenter`. Minified markup
such as `<p>one</p><p>two</p>` counted as one word; the shared `readableText`
in `parser.ts` now puts a space after each block element, which also affects
every audit that reads `getMainContentText` or `getRenderedText`. A scan with
no pages now returns `notApplicable` instead of a pass. The description and
guidance no longer claim weak embeddings or exclusion from AI answers, which
no cited source documents, and the fix text says "more than 300 words" to
match the rule. The grade concern (a word floor no source supports, scored B)
is open and would be a major change.

2026-12-26: grade B to C, tier scored to informative. The B in this dossier was earned for the text-to-boilerplate ratio, not for a word count. Re-fetched Google's AI features guide: "There's no ideal page length". Removed `readability-src` (Readability's visibility test; the text cites `mozilla-readability-source`), `dom-downsampling-paper` (never cited in the text) and `google-ai-features-trust` (a duplicate record of `google-ai-features-docs`).

- 2026-12-26: re-reviewed under the policy change that counts documented Google Search and Bing consumers toward a grade (`docs/evidence/policy.md`, "Search engines count as consumers"). Grade C holds. Google says "There's no ideal page length" (https://developers.google.com/search/docs/fundamentals/ai-optimization-guide, verified 2026-12-26), so no search engine supports the 300-word floor.
