---
audit: content-extraction/svg-bloat
category: content-extraction
source_file: packages/core/src/audits/content-extraction/svg-bloat.ts
slug: svg-bloat
evidence_grade: C
tier: informative
disposition: "informative on 2026-12-26"
reviewed: 2026-12-26
recommended_tier: informative
consumers:
  - "Anthropic read_page (50,000-char cap, depth 15 default)"
  - Playwright MCP snapshot
  - Chrome DevTools MCP
  - browser-use DOM serializer
  - Cloudflare Markdown for Agents
signals:
  - name: Inline SVG and DOM bloat consuming LLM context
    grade: C
    domain: semantic-dom-a11y
sources:
  - anthropic-browser-use-tool
  - dom-downsampling-paper
  - observation-reduction-paper
  - cloudflare-markdown-for-agents
  - playwright-mcp-snapshots
---

# svg-bloat (`6.18`)

> semantic-html · source `svg-bloat.ts` · evidence grade **C** · informative tier

## What it checks

Measures two kinds of inline payload across the sampled pages. The first is inline `<svg>` markup: bytes per SVG, total bytes and the token cost of path geometry (`d` and `points`). Only an outermost `<svg>` is measured; an `<svg>` nested inside another is part of its parent's markup. An SVG marked `aria-hidden="true"` or `role="presentation"`, with everything nested in it, is left out of those counts. The second is base64 `data:` URIs anywhere in the raw response body, priced in `o200k_base` tokens. A page whose raw markup is read by an LLM pays for both.

## Limits

- No vendor document, specification or study cited here singles out inline SVG or data URIs as an agent problem. The general DOM-size and truncation evidence below does not reach either.
- The accessibility-tree readers cited (Anthropic `read_page`, Playwright MCP) see an unnamed SVG as one node, so its path data costs them little. Raw-HTML pipelines read an `aria-hidden` SVG's markup in full. The exemption for hidden SVGs therefore matches no cited consumer's cost; it reflects the recommended fix.
- Only base64 `data:` URIs are matched, with or without parameters such as `;charset=utf-8` before `;base64`. A URL-encoded SVG data URI is not counted.

## Evidence

### Signal: Inline SVG and DOM bloat consuming LLM context — grade C (semantic-dom-a11y)

**Mechanism:** Deeply nested DOM and large inline SVG inflate the serialized page representation an agent receives, pushing it against fixed truncation caps and depth limits so content below the cut is never seen. The general DOM-size claim is well supported; the SVG-specific claim is that inline path data is pure token cost with no semantic payload, since it carries no accessible name and contributes nothing an LLM can reason about.

**Grade: C** — The only documented size limit belongs to a reader that never sees the bytes this audit counts. Anthropic's browser use tool documents that `read_page` returns "the page's accessibility tree as text", with `depth` "default 15", and is told to "Cap the output at 50,000 characters" [anthropic-browser-use-tool] (verified 2026-12-26). An accessibility tree carries an element's role and name, not its path geometry or its `src` bytes, and Playwright MCP's snapshots are built the same way [playwright-mcp-snapshots]. The cost lands on raw-HTML pipelines, and no cited source names one with a cap or a measured effect. The dossier's own counter-evidence already graded the SVG half C, and the data-URI half rests on the same raw-HTML path. A plausible mechanism with no documented consumer is grade C, so the audit is informative with weight 0.

**Evidence:** Truncation is documented first-party: Anthropic's read_page caps output at 50,000 characters, truncates at a line boundary, and offers depth (default 15) and ref-scoping as the remedy — an explicit admission that page size forces partial reads [anthropic-browser-use-tool]. The scale of the problem is measured: 'Some real world DOMs surpass the size of a megabyte', roughly 1e6 tokens, against 1e3 to 1e4 after downsampling. The D2Snap ablation found DOM hierarchy 'the strongest among those features' for LLM performance. Its attribute filter keeps attributes by a relevance score; `aria-*` (score 0.6) survives only when the filter threshold sits below that score [dom-downsampling-paper] (verified 2026-12-24). Token magnitudes corroborated at ~56,653 HTML tokens per step [observation-reduction-paper] and by Cloudflare's 80% markdown reduction attributed to semantically empty wrappers and scripts [cloudflare-markdown-for-agents].

**Counter-evidence:** The SVG-specific half is materially weaker than the DOM-size half and should be graded C on its own. No vendor doc, spec or study located for this dossier singles out inline SVG as an agent problem. Mechanically the cost is asymmetric. An inline <svg> without a title or aria-label collapses to a single unnamed node in the accessibility tree, or is omitted from it. Its bloat therefore lands on raw-HTML and markdown consumers, not on the a11y-tree agents that dominate this domain. An SVG-bloat audit is really a payload-weight audit, not an agent-perception audit. And bigger is not uniformly worse: strong models gained double-digit points from the larger HTML observation [observation-reduction-paper]. Recommend scoring total serialized DOM size / node depth with the truncation cap as the documented anchor, and demoting the SVG-specific rule to an informative sub-check unless the SVG is also unnamed where it acts as a control.

## How it scores

Informative, weight 0. The verdict is shown in the report and never moves a score. The thresholds under Implementation deviations still decide pass, warn and fail.

## Implementation deviations

- This audit absorbed the data-URI and inline-SVG proposal, so one SVG is not scored twice. Its record is in [merged/content-extraction/data-uri-and-inline-svg-token-bloat.md](../../merged/content-extraction/data-uri-and-inline-svg-token-bloat.md).
- Base64 `data:` URIs of 200 characters or more are counted in any position, matched against the raw response body. Below 200 characters nothing is counted. Byte-oriented performance advice recommends inlining small assets.
- Data URIs are priced in `o200k_base` tokens. 5,000 tokens or more fails; 1,000 or more warns. The data-URI fail is checked first, so it decides the verdict whatever the SVGs show.
- SVG byte thresholds: more than 2KB (2,048 bytes) per SVG or more than 8KB total warns; more than 10KB per SVG or more than 20KB total fails.
- SVG bytes are measured on the parsed page's serialized markup. Data URIs are matched in the raw body, so one inside a hidden SVG still counts.
- `details` reports the two buckets separately, because the fixes differ.
- The audit is `notApplicable` only when both buckets are empty.

## Review history

2026-12-26: Two counting corrections, no grade, tier or source change. A
nested `<svg>` was measured both inside its parent's markup and on its own,
so three nested 7KB levels read as 21KB and failed. Only the outermost
`<svg>` is now measured, and an SVG inside an `aria-hidden` one is hidden
with it. A base64 data URI with a parameter before `;base64`, such as
`;charset=utf-8`, was missed; RFC 2397 allows it, and it is now counted.
The grade concern (scored B, while the dossier's counter-evidence says the
SVG half should be C) is open and would be a major change.

2026-12-26: grade B to C, tier scored to informative. Re-fetched Anthropic's browser use tool page: `read_page` returns the accessibility tree, capped at 50,000 characters, so the documented cap never meets SVG path data or data URI bytes. Removed `browser-use-clickable-elements` (interactivity detection, unrelated to payload size).
