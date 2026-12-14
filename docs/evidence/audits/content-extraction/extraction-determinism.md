---
audit: content-extraction/extraction-determinism
category: content-extraction
source_file: packages/core/src/audits/content-extraction/extraction-determinism.ts
slug: extraction-determinism
evidence_grade: B
tier: informative
disposition: "new in v2 — graduated from proposal 2026-08-23"
reviewed: 2026-08-20
graduated: 2026-08-23
sources:
  - trafilatura-eval
  - readability-repo
  - readability-src
  - jina-reader
  - firecrawl-scrape-api
  - almanac-markup-2024
---

# Extraction determinism (multi-extractor agreement)

> Shipped in v2. Evidence grade **B** · informative tier · implementation: `static-fetch`

## What it checks

Runs three main-content extractors against the same HTML. For outputs with comparable words, it reports the lowest pairwise Jaccard similarity over five-word shingles and shows examples of text each extractor kept. It names any extractor that returned no comparable words.

## Claimed mechanism (falsifiable)

There is no single 'the content of this page'; there is whatever the fetching agent's extractor decided. Benchmarked over 990 documents, open-source extractors span recall 0.714 to 0.991 and precision 0.534 to 0.936, and the major commercial readers each apply their own undisclosed pipeline. A page whose DOM makes the main region unambiguous (a real <main>/<article>, one dominant text block, low link density) yields near-identical text from all of them. A page built from sibling divs, sectioned card grids, or a content region interleaved with promo blocks yields materially different text per extractor. ChatGPT, Claude and Perplexity are then each answering from a different version of your page. Low-precision extractors additionally carry nav and promo text into the model's context. Falsifiable and stable: same HTML in, same agreement number out.

## Evidence

- **[Trafilatura — evaluation of web content extractors](https://trafilatura.readthedocs.io/en/latest/evaluation.html)** — Adrien Barbaresi / trafilatura docs (study, URL verified 2026-08-20)
  - Benchmark over 990 documents (run dated 2026-08-04): trafilatura 2.2.0 F=0.924 (P 0.906 / R 0.943), magic-html F=0.889, news-please F=0.836, readability-lxml F=0.826, goose3 F=0.810 with precision 0.936 but recall 0.714, inscriptis recall 0.991 with precision 0.534. Extractors disagree massively on what the main content of a page is — quantified spread that justifies an extractor-agreement metric.
- **[mozilla/readability](https://github.com/mozilla/readability)** — Mozilla (repo, URL verified 2026-08-20)
  - parse() returns title, content, textContent, length, excerpt, byline, dir, siteName, lang, publishedTime; charThreshold default 500 chars below which no article is returned; isProbablyReaderable uses minContentLength 140 and minScore 20. Gives concrete pass/fail hooks (null result, length, title) for an extractability check.
- **[Readability.js source — \_isProbablyVisible](https://raw.githubusercontent.com/mozilla/readability/main/Readability.js)** — Mozilla (repo, URL verified 2026-08-20)
  - Visibility test is literally: node.style.display != "none" && node.style.visibility != "hidden" && !node.hasAttribute("hidden") && aria-hidden!="true". Only inline styles and attributes are consulted — "It does not evaluate class-based CSS rules from stylesheets." Proof that content hidden by an external stylesheet class is ingested as if visible by the most widely deployed extractor.
- **[Jina Reader (r.jina.ai)](https://jina.ai/reader/)** — Jina AI (vendor-doc, URL verified 2026-08-20)
  - Converts URLs to "clean, LLM-ready" markdown because "raw HTML is cluttered with extraneous elements". Documents X-Target-Selector ("Only extract content matching these CSS selectors"), X-Remove-Selector ("Remove these elements before extraction"), X-Retain-Images ("Strip all images from the output" to reduce token usage), X-Return-Format, X-With-Images-Summary. Token cost of images/boilerplate is an explicit product knob.
- **[Scrape endpoint API reference](https://docs.firecrawl.dev/api-reference/endpoint/scrape)** — Firecrawl (vendor-doc, URL verified 2026-08-20)
  - onlyMainContent default: true (excludes headers, navs, footers via HTML-level filtering, no LLM); removeBase64Images default: true ("Removes all base 64 images from the markdown output"); blockAds default: true; the cleaned html format "Removes <script>, <style>, <noscript>, <meta>, and <head> tags". A commercial extraction vendor defaults to deleting base64 images and chrome — direct evidence these are treated as pure token waste.
- **[Web Almanac 2024 — Markup](https://almanac.httparchive.org/en/2024/markup)** — HTTP Archive (dataset, URL verified 2026-08-20)
  - The median mobile page carries 594 elements, and the 90th percentile 1,716. Median HTML transfer size is 33 kB on desktop and 32 kB on mobile, and 10.5% of mobile pages serve HTML uncompressed. 86% of mobile pages contain at least one HTML comment, and 26% still ship IE conditional comments. SVG is present on 51.6% of pages. Population baseline for calibrating per-page token budgets and for the claim that dead markup ships at scale.

## Example finding

A product page has its description and recommendations in sibling blocks. The report shows a lowest pairwise overlap of 0.21 and examples of the words each extractor kept. Review the examples to see whether either output missed important product facts.

## How it scores

This grade-B measurement is informative and has zero score weight. Extractors can disagree, and the published benchmarks do not establish a minimum acceptable overlap for different page purposes or for these particular extractors.

## Implementation deviations

- The three extractors are `@mozilla/readability` over jsdom, a semantic-container selector, and a text-density scorer written in place. The proposal named `linkedom` and `defuddle`. jsdom was already a dependency.
- The semantic selector takes the first non-empty `main` or `[role=main]`. For `article` it takes the element with the most chrome-stripped text, and only when that holds at least 20% of the body's text. Otherwise it falls back to the body.
- The density extractor removes scripts and other chrome from the body fallback, just as it does from a selected content block.
- Any Readability result carrying comparable words is included, even below 500 characters. A decline is reported alongside the other extractors' results.
- Agreement is pairwise Jaccard over five-word shingles. Only pairs with words in both outputs are compared. Fewer than two comparable outputs returns not applicable.
- Removed the former 0.6 and 0.8 scoring cutoffs and the 200-character applicability floor.
- Only the entry page is compared.

## Deferred

- Hidden text in the heuristic extractors. Readability drops `hidden` and `aria-hidden` subtrees; the semantic and density extractors remove only chrome. Changing the shared extractors moves six audits, and no source documents what the products they stand in for do with hidden text.
- Per-template sampling. It needs template detection.
