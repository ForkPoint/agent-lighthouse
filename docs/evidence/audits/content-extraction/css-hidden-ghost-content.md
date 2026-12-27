---
audit: content-extraction/css-hidden-ghost-content
category: content-extraction
source_file: packages/core/src/audits/content-extraction/css-hidden-ghost-content.ts
slug: css-hidden-ghost-content
evidence_grade: A
tier: scored
disposition: "new in v2 — graduated from proposal 2026-08-22"
reviewed: 2026-12-27
graduated: 2026-08-22
sources:
  - readability-src
  - vercel-rise-of-ai-crawler
  - distracted-irrelevant
  - google-sd-policy
  - readability-repo
---

# Ghost content: CSS-hidden text ingested as visible

> Shipped in v2. Evidence grade **A** · scored tier · unique · implementation: `static-fetch`

## What it checks

Find text that is hidden from human readers by an external stylesheet class but is invisible-as-hidden to every extractor an agent uses, and size it in tokens. Fail if class-hidden text exceeds 15% of the page's total text tokens; warn below that; separately fail on near-duplicate hidden blocks (a mobile nav or tab-panel set duplicating visible content). Report contradiction risk when hidden text contains prices, availability, or dated claims.

Hidden means hidden at every reference width: 375, 768, 1024, 1280, 1440 and 1920 pixels, which straddle the breakpoints of Bootstrap and Tailwind. Text a media query shows at any of them is a responsive variant some human does see. It counts only when it is hidden at desktop width (1280px) and repeats text visible there, which is the mobile copy of a navigation.

## Claimed mechanism (falsifiable)

This is provable from source, not inferred. Readability's visibility test consults only node.style.display, node.style.visibility, the hidden attribute and aria-hidden — it explicitly does not evaluate class-based CSS rules from stylesheets. AI crawlers do not render, so no cascade is ever computed. Therefore any subtree hidden by `.mobile-only{display:none}`, `.tab-panel:not(.active){display:none}` or `[data-state=closed]{display:none}` reaches the model as ordinary body text with full weight. Consequence is not just cost: the agent sees three parallel copies of a nav, both the collapsed and expanded FAQ answers, and often stale price text from a hidden variant block, and irrelevant/contradictory context measurably degrades answers.

## Evidence

- **[Readability.js source — \_isProbablyVisible](https://raw.githubusercontent.com/mozilla/readability/main/Readability.js)** — Mozilla (repo, URL verified 2026-08-20)
  - Visibility test is literally: node.style.display != "none" && node.style.visibility != "hidden" && !node.hasAttribute("hidden") && aria-hidden!="true". Only inline styles and attributes are consulted — "It does not evaluate class-based CSS rules from stylesheets." Proof that content hidden by an external stylesheet class is ingested as if visible by the most widely deployed extractor.
- **[The rise of the AI crawler](https://vercel.com/blog/the-rise-of-the-ai-crawler)** — Vercel (study, URL verified 2026-08-20)
  - "none of the major AI crawlers currently render JavaScript" — explicitly GPTBot, ChatGPT-User, OAI-SearchBot, ClaudeBot — though they do fetch JS files as text (ChatGPT 11.50%, Claude 23.84% of requests). ChatGPT spends 34.82% and Claude 34.16% of fetches on 404s vs Googlebot's 8.22%. Establishes that (a) what an AI crawler ingests is the raw HTML byte stream with no CSS/JS applied, and (b) per-fetch yield is already terrible, so wasted tokens per fetch compound.
- **[Large Language Models Can Be Easily Distracted by Irrelevant Context](https://arxiv.org/abs/2302.00093)** — Shi et al., ICML 2023 (arXiv 2302.00093) (study, URL verified 2026-08-20)
  - Introduces GSM-IC; finds "the model performance is dramatically decreased when irrelevant information is included" in the prompt, mitigated only partially by self-consistency and explicit ignore-instructions. Grounds the claim that boilerplate/duplicate/hidden text in an ingested page degrades answer quality, not just cost.
- **[Structured data general guidelines](https://developers.google.com/search/docs/appearance/structured-data/sd-policies)** — Google (vendor-doc, URL verified 2026-08-20)
  - "Don't mark up content that is not visible to readers of the page"; "Your structured data must be a true representation of the page content"; hidden content is listed as a reason rich results fail. Constrains the JSON-LD bloat check: the fix is never "delete schema", it is "stop shipping the entire body twice".
- **[mozilla/readability](https://github.com/mozilla/readability)** — Mozilla (repo, URL verified 2026-08-20)
  - parse() returns title, content, textContent, length, excerpt, byline, dir, siteName, lang, publishedTime; charThreshold default 500 chars below which no article is returned; isProbablyReaderable uses minContentLength 140 and minScore 20. Gives concrete pass/fail hooks (null result, length, title) for an extractability check.

## Example failure

A SaaS pricing page ships desktop nav, mobile nav and a hidden search-overlay menu. It also ships all four collapsed FAQ answers, and a `.legacy-pricing` block kept in the DOM behind display:none. 3,900 of the page's 5,600 text tokens are never seen by a human. An agent asked 'how much is the Pro plan' reads the legacy $29 from the hidden block alongside the live $49, and reports the wrong price with confidence.

## Scoring

Tier per evidence policy: **scored** — grade A meets the A/B bar required for scored audits.

## Implementation deviations

- The 15% share is this audit's own threshold. The evidence documents the mechanism, not a cut-off. The 1,000-token count only changes the wording of the warning.
- No `postcss`, `linkedom` or `css-select`. Stylesheets are read by the local `gatherers/css-rules.ts` scanner, and selectors are matched with cheerio.
- No tokenizer. Token counts are `characters / 4`, labelled `est. tokens`.
- `display` follows a small cascade in `packages/core/src/css-cascade.ts`: `!important` first, then cascade layer (unlayered rules beat `@layer` rules, and the reverse for `!important`), then selector specificity, then document order. An inline `display` beats every plain rule, and an inline `!important` beats every rule. Layer order between named layers is not modelled. Declaration-only at-rules (`@font-face`, `@keyframes`, `@page`) are skipped. Statement at-rules (`@import`, `@charset`, `@layer a, b;`) are dropped. The matched selector is reported so a human can adjudicate.
- Media queries are evaluated at the six reference widths, on media type and width only. `print` never holds. A rule under any other feature, such as `hover` or `prefers-color-scheme`, under `@supports not (...)`, or under `@container`, holds at no width, so it neither hides nor shows. Any other `@supports` holds, since the reader's browser is unknown. `em` and `rem` resolve at 16px. A show rule that holds only between two reference widths is missed.
- Desktop width is the reference for duplicates, because browsing agents typically render there. A block shown at desktop width never counts.
- A rule that needs state the scan cannot see does not match. `.panel{display:none}` stays counted when only `.panel.open{display:block}` would show it, and `:hover` rules are ignored, so a hover menu counts as hidden.
- `visibility`, `content-visibility` and the clip idiom are read as written, per width, with no cascade between them.
- Inline `<style>` blocks and linked same-origin sheets keep document order. At most five sheets are read.
- A `<template>` and everything in it is never counted. Its contents are an inert fragment in every HTML parser, whatever the stylesheet says.
- A hidden block counts as a duplicate only from 120 characters, the same line the clip idiom uses. A repeated button label is not a second copy of the page's content.
- Cross-origin stylesheets are never fetched. Their count is appended to the `found` string.
- Elements with an inline hidden marker (`hidden`, `aria-hidden="true"`, a resolved inline `display:none` or `visibility:hidden`) are excluded. Readability already drops them. Inline styles use the same resolver as `dom-visibility.ts`.
- Rules are bucketed by the rightmost id, class or type of each selector, and a selector made only of those is matched by reading attributes. This keeps a utility stylesheet of thousands of rules cheap.
- Each text counts once, through the outermost block that counts it. A collapsed submenu inside a counted mobile-only copy is part of that copy. Inside a mobile-only copy that repeats nothing, it counts on its own.
- Contradiction risk (prices, availability, dated claims in hidden text) is reported as a signal, not adjudicated against the visible copy.

- A rule on `html` or `body` is not counted. It is an anti-flicker guard that a script lifts at load, so a visitor reads the page. Hidden blocks inside that page still count.

## Deferred

- Exact resolution through `getComputedStyle` in a headless browser. It would replace the scanner.
- `operability-safety/invisible-instruction-scan` still matches `display:none` anywhere in a block.

## Review history

- 2026-12-27: a rule that hides the whole page no longer counts. Eight sites in a 684-site run were reported with up to 100% of their text hidden because of an anti-flicker rule on `body`.
- 2026-12-27: hidden text above 1,000 tokens warns instead of failing when it is at most 15% of the page text. No source ties a fixed token count to a cost, and the cited study is about irrelevant context relative to the rest. In a 684-site run, 158 of 260 failures rested on that count alone, some at under 1% of the page text. The 15% share and the duplicate rule still fail.
- 2026-12-26 (13.1.1): two false findings removed. `<template>` contents no longer count as hidden text, and a hidden label under 120 characters no longer fails as a duplicate. In a 40-site scan, one page failed on 27 tokens because of a single repeated label.
