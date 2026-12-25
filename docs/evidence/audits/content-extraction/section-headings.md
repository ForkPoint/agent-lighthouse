---
audit: content-extraction/section-headings
category: content-extraction
source_file: packages/core/src/audits/content-extraction/section-headings.ts
slug: section-headings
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
public_extra:
  - Browser view
---

# section-headings (`6.7`)

> semantic-html · source `section-headings.ts` · review verdict **fix** · evidence grade **B** · disposition: **keep — fix required**

## What it checks

Every non-empty `<section>` on the sampled pages is checked for a label: an `h1`–`h6` inside it, an `aria-label` or an `aria-labelledby`. All labeled passes, a strict majority warns, and half or fewer fails.

Heading-aware RAG splitters such as LangChain's `HTMLHeaderTextSplitter` segment on real heading elements and attach them to each chunk as metadata [langchain-html-splitters]. Accessibility snapshots list headings with their level [playwright-mcp-snapshots], and HTML-AAM exposes a named `<section>` as a `region` [w3c-html-aam]. The splitter evidence names heading elements, not the `<section>` that contains them. No cited consumer reads whether a heading sits inside a `<section>`.

## Evidence

### Signal: Heading hierarchy (h1–h6) for LLM parsing and chunking — grade B (semantic-dom-a11y)

**Mechanism:** Real h1–h6 elements are the boundary markers that heading-aware chunkers and accessibility-tree serializers use to segment a page; visually-styled div, span or p pseudo-headings are not. LangChain's HTMLHeaderTextSplitter and HTMLSectionSplitter split on header tags, and attach the enclosing header chain as chunk metadata. Readability scores h2–h6, and uses a lone h1 to recover the article title. a11y snapshots emit heading nodes with an explicit level. If a page has no true heading elements, these consumers produce either one undifferentiated blob (no heading metadata to attach) or fall back to guessing (HTMLSectionSplitter infers sections from font size).

**Grade: B** — Documented consumer behaviour, on the retrieval side rather than the vendor side. LangChain's `HTMLHeaderTextSplitter` operates on `<h1>`, `<h2>` and `<h3>` and "adds metadata for each header 'relevant' to any given chunk", with the stated goal of "keeping related text grouped (more or less) semantically". A named library acting on the element is real evidence; a library in someone's pipeline is not a vendor statement, and no measurement attaches a magnitude — hence B, not A. The claim the grade covers is the narrow one this audit makes: sections need real heading elements to be segmented on.

**Evidence:** Consumer behaviour on the RAG side is documented. LangChain's splitter docs state that it operates on <h1>, <h2> and <h3>, and 'adds metadata for each header "relevant" to any given chunk'. The stated goal is 'keeping related text grouped (more or less) semantically and preserving context-rich information encoded in document structures' [langchain-html-splitters]. On the agent side, HTML-AAM maps h1–h6 to the heading role with aria-level [w3c-html-aam], and Playwright MCP snapshots explicitly include 'headings with levels' [playwright-mcp-snapshots]; Anthropic's read_page returns the same tree [anthropic-browser-use-tool]. On the extraction side, Readability scores section, h2 to h6, p, td and pre when it looks for the article body, and prefers the single h1 as the title when <title> is ambiguous [mozilla-readability-source]. Cloudflare's markdown conversion maps headings to '##', costing ~3 tokens vs 12-15 for the HTML form [cloudflare-markdown-for-agents]. Baseline: 59% of mobile sites pass the ordered-headings audit [web-almanac-2025-accessibility].

**Counter-evidence:** The falsifiable claim that survives is 'headings must exist and be real elements'. The stricter claim audited by sequential-headings is that levels must never skip, as in h2 to h4. That claim has no documented consumer. Every splitter and snapshot cited tolerates skipped levels, and simply records whatever level it finds. No vendor doc or study shows a measured penalty for skipped levels in LLM parsing. Google's guide for its generative AI features says perfectly semantic HTML is not required, though it calls semantic markup generally a good idea [google-ai-features-docs] (verified 2026-12-24). No AI-search vendor makes heading structure an extraction or ranking requirement. LangChain is a library used by site owners' own pipelines, not a public crawler of third-party sites — treat it as mechanism evidence, not proof that ChatGPT chunks your page this way.

## Implementation deviations

- Browser snapshots provide serialized markup observations only. The browser assessment is informative with weight 0. Truncated, redacted and still-loading captures produce missing-evidence records rather than verdicts.
- A `<section>` with no text outside scripts and styles, and no image, video, audio, iframe, SVG, canvas, object or embed, is an empty layout slot. It is skipped and counted in `found`.
- No `<section>`, or only empty slots, returns `notApplicable`. `<div>` plus `<h2>` carries the same structure.
- All labeled passes, a majority warns, the rest fails. No source sets another threshold.

## Deferred

- First-child heading test. A heading at any depth is accepted.
- Label validation. A whitespace-only `aria-label` and an `aria-labelledby` pointing at a missing id are accepted.
- A heading inside a nested `<section>` also labels every ancestor `<section>`. The test does not stop at a nested section boundary.
- Hidden sections and sections inside site chrome, such as a body-level `<footer>`, are counted like any other.
- `role="heading"` with `aria-level` is not read as a heading.

## Browser view

Playwright MCP "uses accessibility snapshots instead of screenshots", and its snapshot examples list headings with their level and name (verified 2026-10-20). A section's heading is how that snapshot labels the section for the agent.

The snapshot path reuses this audit on each complete, unredacted, non-loading DOM capture that carries readable text. It reports the original static verdict as an unscored browser finding. It does not prove HTTP delivery, computed appearance, a complete accessibility tree, live form state, or action success. The source and page URL accompany every finding. Existing implementation limits still apply.

The individual evidence review and limits appear in [Browser-rendered snapshot assessment](../../../architecture/browser-snapshots.md#supported-audit-inventory). The explicit eligibility record lives in `packages/core/src/snapshot-eligibility.ts`. Original crawler grades, tiers, and weights stay unchanged.
