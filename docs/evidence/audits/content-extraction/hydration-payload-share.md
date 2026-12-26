---
audit: content-extraction/hydration-payload-share
category: content-extraction
source_file: packages/core/src/audits/content-extraction/hydration-payload-share.ts
slug: hydration-payload-share
evidence_grade: C
tier: informative
disposition: "new in v2 — graduated from proposal 2026-08-22"
reviewed: 2026-12-26
graduated: 2026-08-22
sources:
  - nextjs-large-page-data
  - vercel-rise-of-ai-crawler
  - distracted-irrelevant
  - almanac-page-weight-2024
---

# Inlined hydration-state payload share

> Shipped in v2. Evidence grade **C** · informative tier · unique · implementation: `static-fetch`

## What it checks

Detect and size serialized framework state inlined in the HTML document: <script id="__NEXT_DATA__">, self.__next_f.push( flight chunks, window.**NUXT**, __remixContext, window.**APOLLO_STATE**, window.**INITIAL_STATE**, <script type="application/json"> islands, and Astro/Svelte island props. Three independent failure conditions: (1) any single state payload over 128,000 characters, (2) total state payload over 30% of the document's characters, (3) state payload repeating more than 50% of the main-content five-word windows (content shipped twice in one response). A total share over 15% that trips none of the three warns. A page with no detected state is `notApplicable`.

## Limits

- The 128 kB ceiling is the Next.js warning for `__NEXT_DATA__`. Applying it to RSC flight frames, Nuxt, Remix, Apollo, SvelteKit and Astro state extends it past what the vendor states.
- The 15%, 30% and 50% thresholds come from no cited source.
- No cited source documents that a named agent places inline script JSON in its model context. The Vercel study shows the crawlers do not execute JavaScript; it does not say what they do with inline script text.
- The irrelevant-context study measures distractor sentences in math word problems, not markup or state blobs.
- Duplication compares ASCII words only. Text in a non-Latin script never counts as duplicated, and accented letters split words.

## Claimed mechanism (falsifiable)

These blobs are inlined into every HTML response by design, and the framework vendor itself flags > 128 kB as a defect. A browser parses them and throws them away after hydration; a non-rendering AI crawler cannot — it tokenizes the JSON verbatim, including escaped HTML, CDN image variants, GraphQL type metadata and the full body text a second time. The causal claim is falsifiable per page: strip these script nodes, re-tokenize, and the delta is the exact context cost that carries zero incremental information, since duplicate #3 is byte-identical content the agent already has.

## Evidence

- **[Large Page Data (Next.js error reference)](https://nextjs.org/docs/messages/large-page-data)** — Vercel / Next.js (vendor-doc, verified 2026-12-26)
  - Warns when a Pages Router page ships more than 128 kB of `__NEXT_DATA__`: "The serialized data is inlined in every HTML response, increasing the document size and slowing down the initial page load on slow networks." The stated costs are page weight, slower hydration and client memory. It names no crawler or agent, and says that for the App Router's RSC payload "this check doesn't measure" it.
- **[The rise of the AI crawler](https://vercel.com/blog/the-rise-of-the-ai-crawler)** — Vercel (study, verified 2026-12-26)
  - None of the major AI crawlers measured (OpenAI, Anthropic, Meta, ByteDance, Perplexity) render JavaScript, though they do fetch JS files as text (ChatGPT 11.50%, Claude 23.84% of requests). ChatGPT spends 34.82% and Claude 34.16% of fetches on 404s vs Googlebot's 8.22%. Establishes that (a) what these crawlers ingest is the HTML as served, with no JavaScript executed, and (b) per-fetch yield is already poor, so wasted tokens per fetch compound.
- **[Large Language Models Can Be Easily Distracted by Irrelevant Context](https://arxiv.org/abs/2302.00093)** — Shi et al., ICML 2023 (arXiv 2302.00093) (study, URL verified 2026-08-20)
  - Introduces GSM-IC; finds "the model performance is dramatically decreased when irrelevant information is included" in the prompt, mitigated only partially by self-consistency and explicit ignore-instructions. Grounds the claim that boilerplate/duplicate/hidden text in an ingested page degrades answer quality, not just cost.
- **[Web Almanac 2024 — Page Weight](https://almanac.httparchive.org/en/2024/page-weight)** — HTTP Archive (dataset, URL verified 2026-08-20)
  - Median total page 2,652 kB desktop / 2,311 kB mobile; p90 8,375 kB / 7,680 kB; median desktop homepage loads ~18 kB of HTML against ~1,054 kB images and ~613 kB JS. Useful contrast: for a rendering browser HTML is ~1% of weight, but for a non-rendering AI crawler that HTML document is ~100% of what gets tokenized — so HTML-internal waste is the entire agent-side cost.

## Example failure

A Pages-Router e-commerce category page ships a 410 kB **NEXT_DATA** containing every product's full description, all image CDN variants and the whole nav tree. Tokenized: ~118k tokens of JSON against ~1.4k tokens of visible content, and the top 3 product descriptions appear twice in the agent's context — cost 80x, information gain zero.

## How it scores

Informative, weight 0. The verdict is shown in the report and never moves a score. The three fail conditions and the 15% warn in What it checks still decide the verdict.

**Grade C.** The grade is the strongest proven consumer path, and no source documents one. The only numeric source is a framework's performance warning: Next.js flags more than 128 kB of `__NEXT_DATA__` because it slows "the initial page load" and hydration [nextjs-large-page-data] (verified 2026-12-26). It does not mention agents. Vercel's crawler study shows that "none of the major AI crawlers currently render JavaScript", and says only that inline JSON "may still be indexed" [vercel-rise-of-ai-crawler] (verified 2026-12-26). No source shows an agent putting inline state into model context, or a measured cost when it does. A plausible mechanism with no documented consumer is grade C.

**Counter-evidence:** Vercel's same passage points the other way for client-rendered sites. It says content in the initial HTML response, "like JSON data or delayed React Server Components, may still be indexed", because "AI models can interpret non-HTML content". On a page whose visible text is rendered by JavaScript, the inline state may be the only copy a non-rendering crawler can read.

## Implementation deviations

- No tokenizer. Token counts are `characters / 4`, labelled `est. tokens`. The 128 kB single-payload ceiling is a byte threshold and is unaffected.
- Share is measured in characters, not tokens. For a fixed estimator the two ratios are the same number.
- Named payloads belong to one page. Same-page RSC flight frames combine; different pages contribute distinct payloads. Size ties sort by page URL and payload name.
- RSC flight frames are summed by script body. Every `<script>` containing `self.__next_f.push(` contributes its whole body.
- A payload is scanned up to 512 KiB. String literals are read in one forward pass, and a literal the cut leaves open is read up to the cut.
- Duplication reads JSON string literals only, unescaped and stripped of markup, and compares 5-gram shingles against `getMainContentText`. Keys and type metadata are excluded.
- `getMainContentText` reads the `<main>` holding the most text, and falls back to the whole `<body>` when none holds text.
- Svelte props are matched through the `__sveltekit_*` assignment. The `<astro-island props>` attribute is sized directly.
- Sizes are JavaScript string lengths, not UTF-8 bytes. A payload of non-ASCII text is undercounted against the 128 kB byte ceiling.
- Any `<script type="application/json">` counts as state, whatever it holds. `application/ld+json` is not counted.
- A global is matched on its assignment (`__NUXT__ =`), so a script that only reads it is not counted.

## Deferred

- Total state share and duplication aggregate across the selected pages. Per-page ratios and duplication ownership are open.
- Per-payload duplication attribution. It needs the state parsed into a tree rather than scanned for literals.

## Review history

- 2026-12-26 — grade A to C, tier scored to informative. Re-fetched the Next.js Large Page Data page and Vercel's AI crawler study. Next.js documents a page-performance warning, not a consumer; Vercel says inline JSON "may still be indexed". Neither documents an agent that reads inline state or is harmed by its size. Removed `tiktoken`: the audit estimates tokens as characters / 4 and uses no tokenizer.
- 2026-12-26: re-reviewed under the policy change that counts documented Google Search and Bing consumers toward a grade (`docs/evidence/policy.md`, "Search engines count as consumers"). Grade C holds. No Google Search or Bing page found documents reading inline framework state, or a cost for its size; the 128 kB and 30% numbers still come only from a Next.js performance warning.
