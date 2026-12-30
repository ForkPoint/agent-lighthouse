---
audit: content-extraction/token-ratio
category: content-extraction
source_file: packages/core/src/audits/content-extraction/token-ratio.ts
slug: token-ratio
evidence_grade: B
disposition: "keep — fix required"
reviewed: 2026-12-24
recommended_tier: informative
consumers:
  - "Anthropic read_page (50,000-char cap, depth 15 default)"
  - Playwright MCP snapshot
  - Chrome DevTools MCP
  - browser-use DOM serializer
  - Cloudflare Markdown for Agents
signals:
  - name: Content depth and text-to-boilerplate token ratio
    grade: B
    domain: semantic-dom-a11y
  - name: Inline SVG and DOM bloat consuming LLM context
    grade: B
    domain: semantic-dom-a11y
sources:
  - cloudflare-markdown-for-agents
  - observation-reduction-paper
  - trafilatura-corefunctions
  - readability-src
  - anthropic-browser-use-tool
  - dom-downsampling-paper
  - google-ai-features-trust
  - playwright-mcp-snapshots
  - browser-use-clickable-elements
  - vercel-rise-of-ai-crawler
  - cf-tomarkdown-rest
  - distracted-irrelevant
  - tiktoken
  - mozilla-readability-source
  - google-ai-features-docs
---

# token-ratio (`6.19`)

> semantic-html · source `token-ratio.ts` · review verdict **fix** · evidence grade **B** · disposition: **keep — fix required**

## What it checks

Measures the extracted main-content tokens relative to the tokens in the delivered HTML on the first sampled page. It also shows estimated script, style, comment, content and structure token counts.

## Limits

The ratio describes this HTML and the extractor named in the finding. Readers that use another input format, such as a browser snapshot or server-delivered Markdown, may see different costs. Separately tokenizing substrings makes the bucket breakdown an estimate.

The truncation cap cited below belongs to Anthropic's `read_page`, which returns the accessibility tree, not raw HTML. Anthropic's guidance is to build page reads from what the page renders, not from the raw DOM source. That cap shows page size forces partial reads; it does not show that a raw-HTML token count reaches that reader.

## How it scores

The measurement is advisory and has zero score weight. Evidence shows that extraction can change token cost. It establishes no general pass threshold or link between one ratio and successful agent use.

## Evidence

### Signal: Content depth and text-to-boilerplate token ratio — grade B (semantic-dom-a11y)

**Mechanism:** Chrome is everything that is not main content: nav, repeated headers and footers, wrapper divs, inline scripts. The larger its share of a page's serialized bytes and tokens, the smaller the fraction of the page that survives extraction into the model's context — and the more likely a fixed truncation cap severs real content. Conversely a page with too little actual content relative to its scaffolding gives an extractor nothing substantive to return.

**Grade: B** — Quantified from three independent directions rather than asserted. Cloudflare measured one real blog post at 16,180 HTML tokens against 3,150 in markdown, an 80% reduction. It attributed the delta to "the `<div>` wrappers, nav bars, and script tags that pad every real web page and have zero semantic value". Strong empirical evidence of an effect, with no vendor stating a requirement, is grade B. The grade deliberately does not carry the stronger claim that less boilerplate is always better. The same study found high-capability models performed _better_ on the fuller HTML: Claude Sonnet 4.6 by 14.6pp, GPT-5.1 by 17.5pp. They exploit layout for action grounding.

**Evidence:** Quantified from three independent directions. Cloudflare measured a real blog post at 16,180 HTML tokens against 3,150 in markdown — an 80% reduction. It attributed the delta explicitly to 'the <div> wrappers, nav bars, and script tags that pad every real web page and have zero semantic value'. The response ships an x-markdown-tokens header with the markdown token count [cloudflare-markdown-for-agents]. The 2026 observation study measured HTML at about 56,653 input tokens per agent step, against about 6,720 for the accessibility tree. That is a gap of roughly 8.4x [observation-reduction-paper]. trafilatura's stated purpose is to 'remove the noise consisting of recurring elements (headers and footers, ads, links/blogroll)' [trafilatura-corefunctions]. Readability does the same job, scoring candidates and deleting subtrees whose class, id or ARIA role marks them as navigation, menus or sidebars [mozilla-readability-source]. Truncation is real and first-party: Anthropic's read_page caps output at 50,000 characters and truncates at a line boundary [anthropic-browser-use-tool].

**Counter-evidence:** Do not treat 'less boilerplate is always better' as proven. The same study that quantifies the token gap found high-capability models perform better on the fuller HTML observation: Claude Sonnet 4.6 by 14.6pp, GPT-5.1 by 17.5pp. They exploit layout information for action grounding. Only weaker models degrade under long inputs [observation-reduction-paper]. No published source defines an acceptable text-to-boilerplate threshold; any specific number an audit uses (e.g. 'main content must be >40% of tokens') is invented and must be presented as a heuristic, not as a standard. Google's guide for its generative AI features names no content-ratio or length requirement, and says perfectly semantic HTML is not required [google-ai-features-docs] (verified 2026-12-24). Word-count style 'content depth' minimums in particular have no support in any source found for this domain — score the RATIO with a documented mechanism, not an arbitrary length floor.

### Signal: Inline SVG and DOM bloat consuming LLM context — grade B (semantic-dom-a11y)

**Mechanism:** Deeply nested DOM and large inline SVG inflate the serialized page representation an agent receives, pushing it against fixed truncation caps and depth limits so content below the cut is never seen. The general DOM-size claim is well supported; the SVG-specific claim is that inline path data is pure token cost with no semantic payload, since it carries no accessible name and contributes nothing an LLM can reason about.

**Grade: B** — The truncation half is documented first-party. Anthropic's `read_page` caps output at 50,000 characters, and truncates at a line boundary. It offers a depth limit, default 15, and ref-scoping as the remedy. That is an explicit admission that page size forces partial reads. Real DOMs are reported to exceed model context windows outright. That is a documented consumer with a stated limit but no measured effect on answer quality, which is grade B. The SVG-specific half is weaker, and the audit treats it that way. No vendor document, specification or study singles out inline SVG. Mechanically, an `<svg>` with no title and no `aria-label` collapses to one unnamed node in the accessibility tree. Its path data therefore costs nothing in a tree-based snapshot, and costs a great deal only in raw-HTML pipelines.

**Evidence:** Truncation is documented first-party: Anthropic's read_page caps output at 50,000 characters, truncates at a line boundary, and offers depth (default 15) and ref-scoping as the remedy — an explicit admission that page size forces partial reads [anthropic-browser-use-tool]. The scale of the problem is measured: 'Some real world DOMs surpass the size of a megabyte', roughly 1e6 tokens, against 1e3 to 1e4 after downsampling. The D2Snap ablation found DOM hierarchy 'the strongest among those features' for LLM performance. Its attribute filter keeps attributes by a relevance score; `aria-*` (score 0.6) survives only when the filter threshold sits below that score [dom-downsampling-paper] (verified 2026-12-24). Token magnitudes corroborated at ~56,653 HTML tokens per step [observation-reduction-paper] and by Cloudflare's 80% markdown reduction attributed to semantically empty wrappers and scripts [cloudflare-markdown-for-agents].

**Counter-evidence:** The SVG-specific half is materially weaker than the DOM-size half and should be graded C on its own. No vendor doc, spec or study located for this dossier singles out inline SVG as an agent problem. Mechanically the cost is asymmetric. An inline <svg> without a title or aria-label collapses to a single unnamed node in the accessibility tree, or is omitted from it. Its bloat therefore lands on raw-HTML and markdown consumers, not on the a11y-tree agents that dominate this domain. An SVG-bloat audit is really a payload-weight audit, not an agent-perception audit. And bigger is not uniformly worse: strong models gained double-digit points from the larger HTML observation [observation-reduction-paper]. Recommend scoring total serialized DOM size / node depth with the truncation cap as the documented anchor, and demoting the SVG-specific rule to an informative sub-check unless the SVG is also unnamed where it acts as a control.

## Implementation deviations

- Text that spells a tokenizer control token, such as `<|endoftext|>`, is counted as ordinary characters. Before 2026-12-30 it stopped every token count on the page with an error.
- This audit absorbed the Signal Density Index proposal, which measured the same quantity. Its record is in [merged/content-extraction/signal-density-index-content-tokens-delivered-tokens.md](../../merged/content-extraction/signal-density-index-content-tokens-delivered-tokens.md).
- The ratio is `o200k_base` tokens, not characters. Base64, minified script and SVG path data tokenize far worse than prose.
- The numerator is `@mozilla/readability`, falling back to the semantic container when Readability declines. `details.extractor` names which one produced the number.
- `details` estimates the `script`, `style`, `comment`, `text` and `structure` token buckets. Inline spans do not overlap. The structure estimate is the residual, so the buckets sum to the delivered count.
- Removed the former 5% and 15% cutoffs. The grade-B evidence supports the measurement. The informative tier keeps it available without treating those cutoffs as readiness requirements.
- Only the entry page is measured.
- An empty or whitespace-only body returns `notApplicable`. A body the extractors return no text for also returns `notApplicable`, and that result still carries the token buckets in `details`.
- The `text` bucket is reserved first, then each inline span takes what remains of the residual. When script, style and comment spans together exceed the residual, the later spans are capped, so their buckets undercount.
