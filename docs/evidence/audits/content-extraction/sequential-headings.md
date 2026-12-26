---
audit: content-extraction/sequential-headings
category: content-extraction
source_file: packages/core/src/audits/content-extraction/sequential-headings.ts
slug: sequential-headings
evidence_grade: C
tier: informative
disposition: "informative on 2026-12-26"
reviewed: 2026-12-26
recommended_tier: informative
consumers:
  - LangChain HTMLHeaderTextSplitter / HTMLSectionSplitter
  - Playwright MCP browser_snapshot
  - Chrome DevTools MCP take_snapshot
  - Anthropic browser use / Claude-in-Chrome read_page
  - Mozilla Readability (Firefox Reader Mode and derived reader pipelines)
  - Cloudflare Markdown for Agents
signals:
  - name: Heading hierarchy (h1–h6) for LLM parsing and chunking
    grade: C
    domain: semantic-dom-a11y
sources:
  - langchain-html-splitters
  - playwright-mcp-snapshots
  - anthropic-browser-use-tool
  - w3c-html-aam
  - cloudflare-markdown-for-agents
  - web-almanac-2025-accessibility
  - mozilla-readability-source
  - google-ai-features-docs
---

# sequential-headings (`6.2`)

> semantic-html · source `sequential-headings.ts` · evidence grade **C** · informative tier

## What it checks

On each sampled page, of any type, the `h1`–`h6` elements are read in document order. A heading more than one level deeper than the heading before it, such as `h2` then `h4`, is a skip. No page with a skip passes. Half the pages or fewer with a skip warns; more than half fails.

**Grade C.** No consumer documents treating a skipped level differently, and the search-consumer policy does not change that. Google Search says the opposite of a strict rule: "While it's not required to have perfectly semantic HTML (the web in general is not valid HTML, and Google can understand it), it's generally a good idea to try to use semantic HTML when possible, as it helps other types of users, such as screen readers" ([AI optimization guide](https://developers.google.com/search/docs/fundamentals/ai-optimization-guide), verified 2026-12-26).

Accessibility snapshots and heading-aware splitters record each heading's level [playwright-mcp-snapshots] [langchain-html-splitters]. No cited source documents a consumer that misreads a page's structure because a level was skipped; see the counter-evidence below.

## Evidence

### Signal: Heading hierarchy (h1–h6) for LLM parsing and chunking — grade C (semantic-dom-a11y)

**Mechanism:** Real h1–h6 elements are the boundary markers that heading-aware chunkers and accessibility-tree serializers use to segment a page; visually-styled div, span or p pseudo-headings are not. LangChain's HTMLHeaderTextSplitter and HTMLSectionSplitter split on header tags, and attach the enclosing header chain as chunk metadata. Readability scores h2–h6, and uses a lone h1 to recover the article title. a11y snapshots emit heading nodes with an explicit level. If a page has no true heading elements, these consumers produce either one undifferentiated blob (no heading metadata to attach) or fall back to guessing (HTMLSectionSplitter infers sections from font size).

**Grade: C** — The evidence supports one claim: real `h1`–`h6` elements are what heading-aware chunkers such as LangChain's `HTMLHeaderTextSplitter` segment on. This audit checks a stricter claim, that levels never skip. No documented consumer cares whether levels skip. LangChain's splitter page states no rule about sequential levels; its only structural assumption is that "headers are always at nodes 'above' associated text" [langchain-html-splitters] (verified 2026-12-26). Playwright MCP's snapshot page shows a heading node as `heading "todos" [level=1]` and says nothing about level order [playwright-mcp-snapshots] (verified 2026-12-26). No vendor document or study shows a measurable cost. A convention with no documented consumer is grade C, so the audit is informative with weight 0.

**Evidence:** Consumer behaviour on the RAG side is documented. LangChain's splitter docs state that it operates on <h1>, <h2> and <h3>, and 'adds metadata for each header "relevant" to any given chunk'. The stated goal is 'keeping related text grouped (more or less) semantically and preserving context-rich information encoded in document structures' [langchain-html-splitters]. On the agent side, HTML-AAM maps h1–h6 to the heading role with aria-level [w3c-html-aam], and Playwright MCP snapshots explicitly include 'headings with levels' [playwright-mcp-snapshots]; Anthropic's read_page returns the same tree [anthropic-browser-use-tool]. On the extraction side, Readability scores section, h2 to h6, p, td and pre when it looks for the article body, and prefers the single h1 as the title when <title> is ambiguous [mozilla-readability-source]. Cloudflare's markdown conversion maps headings to '##', costing ~3 tokens vs 12-15 for the HTML form [cloudflare-markdown-for-agents]. Baseline: 59% of mobile sites pass the ordered-headings audit [web-almanac-2025-accessibility].

**Counter-evidence:** The falsifiable claim that survives is 'headings must exist and be real elements'. The stricter claim audited here is that levels must never skip, as in h2 to h4. That claim has no documented consumer. Every splitter and snapshot cited tolerates skipped levels, and simply records whatever level it finds. No vendor doc or study shows a measured penalty for skipped levels in LLM parsing. Google's guide for its generative AI features says perfectly semantic HTML is not required, though it calls semantic markup generally a good idea [google-ai-features-docs] (verified 2026-12-24). No AI-search vendor makes heading structure an extraction or ranking requirement. LangChain is a library used by site owners' own pipelines, not a public crawler of third-party sites — treat it as mechanism evidence, not proof that ChatGPT chunks your page this way.

## How it scores

Informative, weight 0. The verdict is shown in the report and never moves a score. No page with a skip passes. Half the pages or fewer with a skip warns; more than half fails.

## Implementation deviations

- When no sampled page has two or more headings, the audit returns `warn` ("cannot evaluate"), not `notApplicable`. This is an informative warn for the absence of the thing the audit judges.
- Pages with fewer than two headings still count in the denominator as pages without a skip, so they move a site from fail towards warn.
- Only the first skip on each page is recorded, and `found` lists at most three.
- The first heading on a page may be any level. Going back up, such as `h4` then `h2`, is never a skip.

## Deferred

- Hidden, `<template>` and site-chrome headings are read like any other, so a footer `h4` after a body `h2` is a skip.
- `role="heading"` with `aria-level` is not read.

## Review history

- 2026-12-26 — grade B to C, tier scored to informative. The dossier's own counter-evidence already said no consumer uses the no-skip rule. Re-fetched LangChain's HTML splitter page and Playwright MCP's snapshot page: neither states a rule about skipped levels. Removed `readability-src` (Readability's visibility test, unrelated to headings) and `google-ai-features-trust` (a duplicate record of the Google page the text cites as `google-ai-features-docs`).
- 2026-12-26: re-reviewed under the policy change that counts documented Google Search and Bing consumers toward a grade (`docs/evidence/policy.md`, "Search engines count as consumers"). Grade C holds. Google says perfectly semantic HTML is "not required" and that "Google can understand" invalid HTML (https://developers.google.com/search/docs/fundamentals/ai-optimization-guide, verified 2026-12-26). No search engine documents reading heading-level order.
