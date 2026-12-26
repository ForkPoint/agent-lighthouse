---
audit: content-extraction/preamble-tax
category: content-extraction
source_file: packages/core/src/audits/content-extraction/preamble-tax.ts
slug: preamble-tax
evidence_grade: C
tier: informative
disposition: "new in v2 — graduated from proposal 2026-08-23"
reviewed: 2026-12-26
graduated: 2026-08-23
sources:
  - lost-in-the-middle-arxiv
  - vercel-rise-of-ai-crawler
  - tiktoken
  - readability-repo
---

# Preamble Tax (tokens before the first content token)

> Shipped in v2. Evidence grade **C** · informative tier · unique · implementation: `static-fetch`

## What it checks

Measure the token offset, within the raw response body, at which the main content actually begins — i.e. how many tokens an agent must stream past before the first sentence of the answer appears. Pass at 2,000 tokens or fewer; warn above 2,000 up to 10,000; fail above 10,000. Also reports the offset as a fraction of total document tokens and names the largest inline block ahead of the content. Only the entry page is measured.

## Claimed mechanism (falsifiable)

Non-rendering agents ingest the document as a linear byte stream, so DOM order equals context order. Model accuracy is position-sensitive: relevant information at the beginning or end of a context is retrieved far more reliably than information buried in the middle. A page that inlines a 40k-token critical-CSS block and a serialized state blob ahead of <main> therefore does two things at once. It pushes the answer into the low-recall middle of whatever context window it lands in. And it guarantees the answer is what gets cut when the fetching harness truncates to a byte or token cap. Falsifiable: locate the first 200 normalized characters of the extracted main content inside the raw body, count tokens before that byte offset, and the number is deterministic.

## Evidence

- **[Lost in the Middle: How Language Models Use Long Contexts](https://arxiv.org/abs/2307.03172)** — Liu et al. (arXiv 2307.03172) (study, verified 2026-12-26)
  - "performance is often highest when relevant information occurs at the beginning or end of the input context, and significantly degrades when models must access relevant information in the middle of long contexts", including for explicitly long-context models. Scope: the paper measures position within the model's input context, not position within a publisher's HTML page. It grounds this check only for an agent that places the raw page in context.
- **[The rise of the AI crawler](https://vercel.com/blog/the-rise-of-the-ai-crawler)** — Vercel (study, verified 2026-12-26)
  - None of the major AI crawlers measured (OpenAI, Anthropic, Meta, ByteDance, Perplexity) render JavaScript, though they do fetch JS files as text (ChatGPT 11.50%, Claude 23.84% of requests). ChatGPT spends 34.82% and Claude 34.16% of fetches on 404s vs Googlebot's 8.22%. Establishes that (a) what these crawlers ingest is the HTML as served, with no JavaScript executed, and (b) per-fetch yield is already poor, so wasted tokens per fetch compound.
- **[openai/tiktoken](https://github.com/openai/tiktoken)** — OpenAI (repo, URL verified 2026-08-20)
  - Fast BPE tokenizer with cl100k_base and o200k_base encodings and encoding_for_model(); counts tokens fully offline, 3-6x faster than comparable tokenizers. Makes every token metric in this domain deterministic, reproducible and CI-friendly with no network or model call.
- **[mozilla/readability](https://github.com/mozilla/readability)** — Mozilla (repo, URL verified 2026-08-20)
  - parse() returns title, content, textContent, length, excerpt, byline, dir, siteName, lang, publishedTime; charThreshold default 500 chars below which no article is returned; isProbablyReaderable uses minContentLength 140 and minScore 20. Gives concrete pass/fail hooks (null result, length, title) for an extractability check.

## Limits

- No cited source documents that a named agent places the raw HTML, inline `<style>` and `<script>` included, in its model context. An agent that converts HTML to text first drops those blocks, and for it the measured offset overstates the cost.
- No cited source documents a fetch truncation cap for a named agent. The truncation case in the example is illustrative.
- Content is located by its first 200 non-whitespace characters. Numeric and named character references (`&#8217;`, `&#x201C;`, `&mdash;`) are decoded, and a `<` not followed by a tag name is read as text, as the HTML tokenizer does. A named reference without its closing `;` is not decoded, and a mismatch between the extractor's text and the served text still returns `notApplicable`.

## Example failure

A news article inlines critical CSS plus an ad-stack config object plus a consent-vendor list in <head>, then renders a nav mega-menu, before the first paragraph appears at token 34,000 of a 41,000-token document. A harness that truncates the fetch at 32k tokens gives the model a page with zero article text; the model answers from the nav labels and the site gets misquoted.

## How it scores

Informative, weight 0. The verdict is shown in the report and never moves a score. At most 2,000 tokens before the content passes, up to 10,000 warns, more than 10,000 fails.

**Grade C.** The audit's mechanism needs an agent that reads the served HTML, inline `<style>` and `<script>` included, as a linear stream. No cited source documents one. Lost in the Middle finds that "performance can degrade significantly when changing the position of relevant information" [lost-in-the-middle-arxiv] (verified 2026-12-26), but it measures position inside a model's input, not inside a publisher's page. An agent that converts HTML to text first drops the blocks this audit counts. Vercel's study shows the crawlers it measured do not run JavaScript [vercel-rise-of-ai-crawler] (verified 2026-12-26); it does not show what they keep of the HTML. No source names an agent with a fetch truncation cap measured in raw tokens. A plausible inference with no documented consumer is grade C.

## Implementation deviations

- The offset is found by projecting the raw body onto its visible characters, keeping each character's byte offset, and locating the first 200 characters of the extracted content there.
- Whitespace is removed from both sides, not collapsed. Extractors disagree about whether a tag boundary separates words.
- Content that cannot be located returns `notApplicable`. The sketch's position-tracking parser fallback was not built, because a guessed offset would invent the finding.
- Fewer than 200 characters of extractable content returns `notApplicable`. Readability often returns a nav-sized stub.
- The offset is also reported as a share of the whole document.
- The largest opaque block ahead of the content (`<script>`, `<style>`, `<template>`, `<svg>`, `<noscript>` or a comment) is named with its token cost and line number.
- The `whether the content is split across a mid-document state island` report in the original proposal was not built. See Deferred.
- Text inside `<svg>` is not skipped when locating the content, because SVG `<text>` is visible. It is still named as an opaque block.

## Deferred

- Mid-document content islands. Content interrupted later by a state blob belongs in its own check.
- Per-page sampling. Only the entry page is measured.

## Review history

2026-12-26: Location corrected, no grade, tier or source change. The body
projection decoded only seven entities, so a page whose first 200 content
characters held `&#8217;`, `&mdash;` or a bare `<` returned a false
`notApplicable`. That covers most pages that render curly quotes as
references. Every numeric and named reference is now decoded, and a bare
`<` is text. The `expected` text said "Fewer than 2000 tokens" while exactly
2000 passes; it now says "At most". The grade concern (scored B on an
inference about raw-HTML ingestion that no cited source makes) is open and
would be a major change.

- **2026-12-26 (review):** Review of the combined fix: the decoded-name cache stores only names the parser knows, and each projection gets a budget of 256 unknown-name tries. A page of invented names can no longer stop later scans from decoding real ones.
- **2026-12-26 (grade):** grade B to C, tier scored to informative. The B rested on raw-HTML ingestion, which no cited source documents. Re-fetched Lost in the Middle and Vercel's crawler study. Removed `openai-crawlers-user-agents` and `openai-searchbot-ips`: they list OpenAI's user agents and IP ranges and say nothing about where content sits in a page.
- 2026-12-26: re-reviewed under the policy change that counts documented Google Search and Bing consumers toward a grade (`docs/evidence/policy.md`, "Search engines count as consumers"). Grade C holds. No Google Search or Bing page found documents reading served HTML as a linear stream or a cost for markup before the main content. The 2,000 and 10,000 token thresholds have no source.
