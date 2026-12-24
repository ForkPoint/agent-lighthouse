---
audit: content-extraction/single-h1
category: content-extraction
source_file: packages/core/src/audits/content-extraction/single-h1.ts
slug: single-h1
evidence_grade: B
disposition: "keep — fix required"
reviewed: 2026-12-24
recommended_tier: scored
consumers:
  - LangChain HTMLHeaderTextSplitter / HTMLSectionSplitter
  - Playwright MCP browser_snapshot
  - Chrome DevTools MCP take_snapshot
  - Anthropic browser use / Claude-in-Chrome read_page
  - Mozilla Readability (Firefox Reader Mode and derived reader pipelines)
  - Cloudflare Markdown for Agents
signals:
  - name: Heading hierarchy (h1–h6) for LLM parsing and chunking
    grade: B
    domain: semantic-dom-a11y
sources:
  - langchain-html-splitters
  - playwright-mcp-snapshots
  - anthropic-browser-use-tool
  - w3c-html-aam
  - readability-src
  - cloudflare-markdown-for-agents
  - web-almanac-2025-accessibility
  - google-ai-features-trust
  - mozilla-readability-source
  - google-ai-features-docs
---

# single-h1 (`6.1`)

> semantic-html · source `single-h1.ts` · review verdict **fix** · evidence grade **B** · disposition: **keep — fix required**

## What it checks

Each sampled page, of any type, is checked for exactly one `<h1>` element. Zero or several on any page fail, at high priority; the verdict is binary.

Readability uses the single `<h1>` as the article title when `<title>` is ambiguous [mozilla-readability-source], and LangChain's `HTMLHeaderTextSplitter` splits on `<h1>` [langchain-html-splitters]. No cited source documents an AI agent that treats the `<h1>` as the page's authoritative title, or that conflates topics when a page has several.

## Evidence

### Signal: Heading hierarchy (h1–h6) for LLM parsing and chunking — grade B (semantic-dom-a11y)

**Mechanism:** Real h1–h6 elements are the boundary markers that heading-aware chunkers and accessibility-tree serializers use to segment a page; visually-styled div, span or p pseudo-headings are not. LangChain's HTMLHeaderTextSplitter and HTMLSectionSplitter split on header tags, and attach the enclosing header chain as chunk metadata. Readability scores h2–h6, and uses a lone h1 to recover the article title. a11y snapshots emit heading nodes with an explicit level. If a page has no true heading elements, these consumers produce either one undifferentiated blob (no heading metadata to attach) or fall back to guessing (HTMLSectionSplitter infers sections from font size).

**Grade: B** — The evidence is for real heading elements as chunk boundaries: LangChain's `HTMLHeaderTextSplitter` splits on `<h1>`, `<h2>` and `<h3>` and attaches the enclosing header chain as chunk metadata. That covers the part of this audit which asks for an `h1` to exist and to be a real element. The single-`h1` half is a convention rather than a documented requirement. HTML5 permits several, and no cited splitter or snapshot fails on the second one. The audit therefore reports extra `h1` elements as an ambiguity in the page's top-level label, not as a parsing failure. Readability's title recovery is the one cited consumer that depends on there being a single `h1` [mozilla-readability-source]. The verdict for several `h1` elements is still a binary fail at high priority; see Deferred.

**Evidence:** Documented consumer behaviour on the RAG side. LangChain's splitter docs state it operates on <h1>, <h2> and <h3>, and 'adds metadata for each header "relevant" to any given chunk'. The stated goal is 'keeping related text grouped (more or less) semantically and preserving context-rich information encoded in document structures' [langchain-html-splitters]. On the agent side, HTML-AAM maps h1–h6 to the heading role with aria-level [w3c-html-aam]. Playwright MCP snapshots explicitly include 'headings with levels' [playwright-mcp-snapshots], and Anthropic's read_page returns the same tree [anthropic-browser-use-tool]. On the extraction side, Readability scores section, h2 to h6, p, td and pre when it looks for the article body, and prefers the single h1 as the title when <title> is ambiguous [mozilla-readability-source]. Cloudflare's markdown conversion maps headings to '##', costing about 3 tokens against 12-15 for the HTML form [cloudflare-markdown-for-agents]. As a baseline, 59% of mobile sites pass the ordered-headings audit [web-almanac-2025-accessibility].

**Counter-evidence:** The falsifiable claim that survives is 'headings must exist and be real elements'. The stricter claim audited by sequential-headings is that levels must never skip, as in h2 to h4. That claim has no documented consumer. Every splitter and snapshot cited tolerates skipped levels, and simply records whatever level it finds. No vendor doc or study shows a measured penalty for skipped levels in LLM parsing. Google's guide for its generative AI features says perfectly semantic HTML is not required, though it calls semantic markup generally a good idea [google-ai-features-docs] (verified 2026-12-24). No AI-search vendor makes heading structure an extraction or ranking requirement. LangChain is a library used by site owners' own pipelines, not a public crawler of third-party sites — treat it as mechanism evidence, not proof that ChatGPT chunks your page this way.

## Implementation deviations

- Every sampled page is judged through `judgePages`. Affected URLs are listed with their `<h1>` counts.

## Deferred

- Multiple `<h1>` elements fail. Grading that case as a warning is open; the verdict stays binary.
- Hidden and `<template>` headings are still counted, and so is an `<h1>` inside site chrome such as a logo in the page `<header>`.
- `role="heading"` with `aria-level="1"` is not read as an `<h1>`.
