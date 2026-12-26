---
audit: answer-readiness/chunk-boundary-referent-integrity
category: answer-readiness
source_file: packages/core/src/audits/answer-readiness/chunk-boundary-referent-integrity.ts
slug: chunk-boundary-referent-integrity
evidence_grade: C
tier: informative
disposition: "new in v2 — graduated from proposal 2026-08-23"
reviewed: 2026-12-26
graduated: 2026-08-23
sources:
  - anthropic-contextual-retrieval
  - langchain-html-splitters
---

# Chunk-Boundary Referent Integrity

> Shipped in v2. Evidence grade **C** · informative tier · unique · implementation: `static-fetch`

## What it checks

Splits the page the way a real RAG pipeline does, at h2 and h3, then measures each resulting chunk for whether it still makes sense alone. Does it open with a dangling anaphor? Does it ever name the entity it is about? And does it contain positional cross-references that become nonsense once the surrounding page is gone? Emits a per-section pass/fail list with the exact offending sentence, not a page-level vibe score.

## Claimed mechanism (falsifiable)

Retrieval systems embed and retrieve chunks, not pages. A chunk whose subject is only recoverable from a preceding chunk has an embedding that does not encode the entity, so it fails to match entity-bearing queries, and if retrieved it is unciteable because the generator cannot attribute the claim. Anthropic measured this exact failure and showed that injecting the missing context cut retrieval failure rate by 35-49% [anthropic-contextual-retrieval]. Falsifiable prediction. Take two pages with identical facts. The one whose h2 sections each re-state the primary entity, and avoid chunk-initial anaphora, will be retrieved for entity-plus-attribute queries at a strictly higher rate. The other's tail sections will be retrieved only for generic queries.

## Evidence

- **[Introducing Contextual Retrieval](https://www.anthropic.com/news/contextual-retrieval)** — Anthropic (vendor-doc, verified 2026-12-26)
  - Shows the failure this audit looks for. Its example chunk reads "The company's revenue grew by 3% over the previous quarter", and the post notes that "this chunk on its own doesn't specify which company it's referring to or the relevant time period". Prepending the missing context before embedding "reduced the top-20-chunk retrieval failure rate by 35%" (5.7% to 3.7%), and by 49% with contextual BM25. Measured over codebases, fiction, arXiv and science papers, not web pages.
- **[Split HTML — LangChain](https://docs.langchain.com/oss/python/integrations/splitters/split_html)** — LangChain (vendor-doc, verified 2026-12-26)
  - Documents header-based chunking of HTML. The splitter "splits text at the HTML element level and adds metadata for each header "relevant" to any given chunk", on headers the pipeline chooses with `headers_to_split_on`. This is the segmentation the audit imitates.

## Example failure

A pricing page with h2 'Enterprise plan'. The section body opens 'It includes SSO, audit logs, and a 99.9% SLA.' — chunk-initial 'It', product name never repeated in the section. Chunked and embedded standalone, this passage does not encode the vendor or the plan; a query 'does <vendor> Enterprise include SSO' misses it, and the competitor page whose section reads '<Vendor> Enterprise includes SSO...' is retrieved instead.

## How it scores

Informative, weight 0, on the first sampled page. The verdict is shown in the report and never moves the score. 95% or more of the chunks clean passes, 80% to 95% warns, below 80% fails.

**Grade C.** Anthropic's contextual retrieval study measured that chunks missing their subject retrieve worse, and that restoring it cut top-20 retrieval failure by 35% to 49% [anthropic-contextual-retrieval] (verified 2026-12-26). That proves the mechanism, not the publisher-side lever. The study restores context inside the pipeline, over corpora that are not web pages, and does not mention web pages. No source documents an AI search consumer that splits third-party pages at `h2` and `h3`, so a section the audit flags has no documented consumer that is worse off for it. Header-based HTML splitting, the segmentation the audit copies, is documented as a library option by LangChain [langchain-html-splitters] (verified 2026-12-26), not as what any AI search product does. A proven mechanism with no documented consumer of the page property is grade C.

**Counter-evidence:** The study applies the fix inside the pipeline, by generating context for each chunk, not by asking publishers to rewrite. A pipeline that uses contextual retrieval recovers much of the loss on its own. The study's corpora were not web pages. No AI search vendor documents splitting third-party pages at `h2` and `h3`. The grade therefore covers pipelines that chunk a page by headings without added context, and the 80% and 95% bands come from no source.

## Implementation deviations

- Segmentation walks the first `<main>` or `<article>`, else `<body>`. Every `h2` and `h3` starts a chunk that runs to the next heading of either level.
- No Readability pass isolates the content. The flags read the same DOM the segmentation walks.
- The entity set comes from `h1`, `og:title` and JSON-LD `name`/`headline`. Each multi-word name adds its acronym, its first significant word (four letters or more) and its last word. Stopwords are dropped first.
- Matching is case-insensitive with plural-only stemming (`s`, `es`, `ies`). Fuller stemming would need a dependency.
- Below 80% clean chunks fails. The 80% to 95% warn band is this implementation's own.
- Each failing chunk reports one evidence sentence, the first offending one.
- From 95% clean chunks up the audit passes, so a page with one flagged chunk in twenty passes. The pass message then reads "19 of 20 sections stand on their own when retrieved; 1 flagged below", and `found` lists the flagged chunk.

## Deferred

- Coreference resolution. Whether "it" resolves needs a model.
- Sub-chunk boundaries. `section-split-risk-profile` measures them from the token side.
- Per-page assessment. Only `ctx.pages[0]` is segmented.

## Review history

2026-12-26: Pass message corrected, no grade, tier or source change. A pass
at 95% or more with flagged chunks said "All N sections stand on their own"
while `found` listed the flagged ones. The message now gives the clean count
and the flagged count. The source problem under Deferred is unchanged: the
grade needs the contextual-retrieval study registered as a source, which is
a new source id and possibly a major change.

2026-12-26 (grade): grade B held, sources replaced. The two MCP specification records (`mcp-spec-2026-07-28-streamable-http`, `mcp-spec-2026-07-28-caching`) say nothing about chunking and are removed. The study the mechanism always relied on, `anthropic-contextual-retrieval`, is now cited, with `langchain-html-splitters` for the segmentation. Re-fetched both. The published grade reasoning and counter-evidence are new.

2026-12-26 (grade review): grade B to C, tier scored to informative, weight 0.6 to 0. The B rested on `anthropic-contextual-retrieval`, whose own record says it proves the mechanism, not the publisher-side lever: the fix is applied inside the pipeline, and the post does not mention web pages. No source documents an AI search consumer splitting third-party pages at h2/h3. Verdict logic unchanged.
