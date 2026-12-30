---
audit: content-extraction/fake-headings
category: content-extraction
source_file: packages/core/src/audits/content-extraction/fake-headings.ts
slug: fake-headings
evidence_grade: B
disposition: "keep — fix required"
reviewed: 2026-12-28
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

# fake-headings (`6.20`)

> semantic-html · source `fake-headings.ts` · review verdict **fix** · evidence grade **B** · disposition: **keep — fix required**

## What it checks

Looks for generic elements that are styled like a heading but are not one. It
reads every `div`, `span`, `p`, `b` and `strong` on each sampled page. An
element counts as a fake heading when all of these hold:

- Its text is 1 to 120 characters, holds a letter and is not a reading time.
- It holds no real heading and no block-level child.
- It does not sit inside navigation, header, footer, aside, a link, a button,
  a label, a caption, a summary or a dialog, and it is not hidden from readers.
- It is not inside a `section` or `article` that already has a real heading.
- Its class matches a heading-like pattern (`text-xl` to `text-5xl`,
  `font-bold`, `font-semibold`, `font-extrabold`, `heading`, `headline`), or
  its inline style sets `font-size` of 20px or more, or `font-weight` of 600,
  `bold` or `bolder`.
- A class that names the text beside a title (an eyebrow, a subtitle, a counter
  or a button) does not count as heading-like. A subheading does not count when
  it directly follows a title.
- When boldness is the only sign, a `span`, `b` or `strong` in one line with
  other text is an emphasised part of that line, not a title.

The count runs across the whole sample. No finding passes. One to four
findings warn. Five or more fail. A sample that served no readable text is
not applicable.

The reason is the consumer evidence below. Heading-aware chunkers and
accessibility-tree snapshots act on real `<h1>`–`<h6>` elements. A styled
`<div>` is body text to them. This check is distinct from
`content-extraction/sequential-headings`, which checks the order of real
headings.

## Evidence

### Signal: Heading hierarchy (h1–h6) for LLM parsing and chunking — grade B (semantic-dom-a11y)

**Mechanism:** Real h1–h6 elements are the boundary markers that heading-aware chunkers and accessibility-tree serializers use to segment a page; visually-styled div, span or p pseudo-headings are not. LangChain's HTMLHeaderTextSplitter and HTMLSectionSplitter split on header tags, and attach the enclosing header chain as chunk metadata. Readability scores h2–h6, and can fall back to a lone h1 for the article title. a11y snapshots emit heading nodes with an explicit level. If a page has no true heading elements, these consumers produce either one undifferentiated blob (no heading metadata to attach) or fall back to other cues (HTMLSectionSplitter also considers font sizes to determine sections).

**Grade: B** — Documented consumer behaviour exists on the retrieval side. LangChain's `HTMLHeaderTextSplitter` operates on `<h1>`, `<h2>` and `<h3>`, and "adds metadata for each header 'relevant' to any given chunk". A real heading element is therefore what a chunker segments on, and a styled `<div>` is not. That is a named consumer acting on the element, but the consumer is a library in a pipeline rather than an AI vendor's own documented behaviour, and no measurement attaches a magnitude — grade B. The falsifiable claim that survives is narrow: headings must exist and be real elements. The stricter claim that levels must never skip has no documented consumer at all; every splitter and snapshot cited records whatever level it finds.

**Evidence:** Consumer behaviour on the RAG side is documented. LangChain's splitter docs state that it operates on <h1>, <h2> and <h3>, and 'adds metadata for each header "relevant" to any given chunk'. The stated goal is 'keeping related text grouped (more or less) semantically and preserving context-rich information encoded in document structures' [langchain-html-splitters]. On the agent side, HTML-AAM maps h1–h6 to the heading role with aria-level [w3c-html-aam], and Playwright MCP snapshots explicitly include 'headings with levels' [playwright-mcp-snapshots]; Anthropic's read_page returns the same tree [anthropic-browser-use-tool]. On the extraction side, Readability scores section, h2 to h6, p, td and pre when it looks for the article body, and can fall back to a single h1 when the <title> looks unusable [mozilla-readability-source]. Cloudflare's markdown conversion maps headings to '##', costing ~3 tokens vs 12-15 for the HTML form [cloudflare-markdown-for-agents]. Baseline: 59% of mobile sites pass the ordered-headings audit [web-almanac-2025-accessibility].

**Counter-evidence:** The falsifiable claim that survives is 'headings must exist and be real elements'. The stricter claim audited by sequential-headings is that levels must never skip, as in h2 to h4. That claim has no documented consumer. Every splitter and snapshot cited tolerates skipped levels, and simply records whatever level it finds. No vendor doc or study shows a measured penalty for skipped levels in LLM parsing. Google's guide for its generative AI features says perfectly semantic HTML is not required, though it calls semantic markup generally a good idea [google-ai-features-docs] (verified 2026-12-24). No AI-search vendor makes heading structure an extraction or ranking requirement. LangChain is a library used by site owners' own pipelines, not a public crawler of third-party sites — treat it as mechanism evidence, not proof that ChatGPT chunks your page this way.

## Implementation deviations

- `text-xl-left`, `text-xl-center` and similar classes set text alignment at the `xl` breakpoint in Bootstrap. They do not set a size and are not heading-like (2026-12-30).
- With no findings, the audit consults `scanReadPageText()`. A page that served no readable text returns `notApplicable`, not a pass.
- Text without a letter other than a multiplying "x" (a statistic, a rating, a price, a bullet, "10x") is a value or a separator, not a title, and is skipped. So is a reading time such as "7 min read" (2026-12-28).
- Excluded ancestors: `nav`, `footer`, `header`, `aside`, `button`, `a`, `label`, `figcaption`, `summary`, `dialog`, `[role=dialog]`, `[role=navigation]`, `[role=banner]`.
- Subtrees hidden from readers are skipped through the shared `hiddenFromReaders()` helper.
- Bold text inside a `section` or `article` that already has a real heading is emphasis, and is skipped.

## Deferred

- Whole-token class matching. `FAKE_HEADING_CLASS` still matches substrings.
- A wider class vocabulary for heading impersonators.
- A per-page threshold. Five findings across the whole sample fail.
- Stylesheet CSS. Only class names and inline `style` are read, so a class-free element styled from a stylesheet is missed.
- Relative font sizes. Only `px` values are read; `rem`, `em` and keywords are ignored.
