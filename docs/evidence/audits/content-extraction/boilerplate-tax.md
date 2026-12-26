---
audit: content-extraction/boilerplate-tax
category: content-extraction
source_file: packages/core/src/audits/content-extraction/boilerplate-tax.ts
slug: boilerplate-tax
evidence_grade: C
tier: informative
disposition: "informative on 2026-12-15"
reviewed: 2026-12-24
graduated: 2026-08-23
sources:
  - vercel-rise-of-ai-crawler
  - llmstxt-spec-link
  - trafilatura-eval
  - tiktoken
  - almanac-markup-2024
---

# Boilerplate tax across the crawl (unique tokens per fetch)

> Evidence grade **C** · informative tier · implementation: `multi-page`

## What it checks

Extracts the main text of each sampled page, finds five-word text windows that repeat on at least 80% of the sample, and estimates the share of raw HTML tokens occupied by the extracted text that does not repeat. Reports median distinct tokens per page alongside the share.

The repeated windows are found in the extracted text only. Navigation, headers and footers that the extractor already drops never count as repeated windows. They lower the share through the raw HTML token count instead.

## Claimed mechanism (falsifiable)

An agent answering a question rarely fetches one page; it fetches several and pays for the site's nav, footer, cookie banner, promo rail and legal boilerplate once per fetch. Per-fetch yield is already the binding constraint for these clients. Measured crawler traffic shows roughly a third of AI-crawler fetches landing on 404s, an order of magnitude worse than Googlebot. A site whose useful payload is a thin slice of each response multiplies an existing efficiency problem. The falsifiable claim: repeated shingles are mechanically identifiable across a sample, and the tokens they occupy are, by construction, information the agent already has after the first fetch. This check is also what makes the Markdown-alternate recommendation quantitative rather than fashionable: it measures how much of each fetch an alternate could save.

## Evidence

- **[The rise of the AI crawler](https://vercel.com/blog/the-rise-of-the-ai-crawler)** — Vercel (study, URL verified 2026-08-20)
  - None of the major AI crawlers measured (OpenAI, Anthropic, Meta, ByteDance, Perplexity) render JavaScript, though they do fetch JS files as text (ChatGPT 11.50%, Claude 23.84% of requests). ChatGPT spends 34.82% and Claude 34.16% of fetches on 404s vs Googlebot's 8.22%. Establishes that (a) what these crawlers ingest is the HTML as served, with no JavaScript executed, and (b) per-fetch yield is already poor, so wasted tokens per fetch compound.
- **[The /llms.txt file](https://llmstxt.org/)** — Answer.AI (Jeremy Howard) (draft-spec, URL verified 2026-08-20)
  - Recommends a per-page Markdown mirror, linked as `rel="alternate"; type="text/markdown"`. That mirror is the alternate whose saving this audit measures. The page defines no `llms-full.txt` and no `text/plain` relation.
- **[Trafilatura — evaluation of web content extractors](https://trafilatura.readthedocs.io/en/latest/evaluation.html)** — Adrien Barbaresi / trafilatura docs (study, URL verified 2026-08-20)
  - Benchmark over 990 documents (results table dated 2026-10-02): trafilatura 2.3.0 F=0.926 (P 0.906 / R 0.946), magic-html F=0.889, readability-lxml 0.9 F=0.853, news-please F=0.836, goose3 F=0.810 with precision 0.936 but recall 0.713, inscriptis recall 0.991 with precision 0.534. Extractors disagree massively on what the main content of a page is — quantified spread that justifies an extractor-agreement metric.
- **[openai/tiktoken](https://github.com/openai/tiktoken)** — OpenAI (repo, URL verified 2026-08-20)
  - Fast BPE tokenizer with cl100k_base and o200k_base encodings and encoding_for_model(); counts tokens fully offline, 3-6x faster than comparable tokenizers. Makes every token metric in this domain deterministic, reproducible and CI-friendly with no network or model call.
- **[Web Almanac 2024 — Markup](https://almanac.httparchive.org/en/2024/markup)** — HTTP Archive (dataset, URL verified 2026-08-20)
  - The median mobile page carries 594 elements, and the 90th percentile 1,716. Median HTML transfer size is 33 kB on desktop and 32 kB on mobile, and 10.5% of mobile pages serve HTML uncompressed. 86% of mobile pages contain at least one HTML comment, and 26% still ship IE conditional comments. SVG is present on 51.6% of pages. Population baseline for calibrating per-page token budgets and for the claim that dead markup ships at scale.

## Example finding

Five sampled pages deliver 26,000 HTML tokens. The audit estimates that 5,500 of them are distinct extracted text, a 21% share, with a median of 1,100 distinct tokens per page.

## How it scores

**Grade C, informative.** The sources document crawler fetch patterns, extractor performance and token counting. They do not establish that a specific distinct-token share or token count predicts an outcome for a named consumer. The measurement carries zero score weight.

Grade C holds under the search-consumer policy. Google Search asks for pages that make it "easy for people to distinguish your main content from other elements on the page" ([AI optimization guide](https://developers.google.com/search/docs/fundamentals/ai-optimization-guide), verified 2026-12-26). That is advice for readers. No Google Search or Bing page found documents measuring repeated boilerplate per fetch or a distinct-token share.

## Implementation deviations

- The sample is the scan's existing crawl. The audit fetches nothing.
- Stratification is by URL path depth, capped at 5 pages per depth. The proposal asked for template detection. Depth is a cheap, stable stand-in that keeps one large template from defining boilerplate for the whole site.
- Per-page unique tokens are the extracted-content tokens scaled by the share of five-word windows that are not site-wide boilerplate. Counting tokens per shingle would double-count overlapping words.
- Removed the proposal's 20% and 300-token fail cutoffs and the implementation's 35% warn cutoff. The distinct share and median remain descriptive measurements.
- Fewer than 3 pages with extractable content returns `notApplicable`. A page whose extracted text is empty is dropped from the sample after stratification, so it still uses one of its depth's 5 slots.
- Repeated windows are found in the extracted text, Readability first and the semantic-text fallback second. Chrome the extractor already removes never becomes a repeated window; it only raises the raw HTML token count.
- Windows are counted as a set per page. Text repeated within one page counts once.
- On an even sample the median is the upper of the two middle values.

## Deferred

- A dollar figure at a user-supplied per-million rate. `ScanOptions` carries no such rate.
- Template detection by structural fingerprint.
- Cross-run trending. The scanner reports one run.

## Review history

- 2026-12-26: re-reviewed under the policy change that counts documented Google Search and Bing consumers toward a grade (`docs/evidence/policy.md`, "Search engines count as consumers"). Grade C holds. Google's page-experience advice to make it "easy for people to distinguish your main content from other elements on the page" (https://developers.google.com/search/docs/fundamentals/ai-optimization-guide, verified 2026-12-26) is about readers, not a per-fetch token share. Removed `openai-crawlers-user-agents` and `openai-searchbot-ips` and the OpenAI bots bullet: user-agent and IP lists say nothing about boilerplate.
