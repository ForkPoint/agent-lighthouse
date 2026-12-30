---
audit: answer-readiness/dates-on-content
category: answer-readiness
source_file: packages/core/src/audits/answer-readiness/dates-on-content.ts
slug: dates-on-content
evidence_grade: A
disposition: "merged 2026-08-22 (Plan 4, Task 6) — absorbs last-updated-indicator (9.10)"
reviewed: 2026-08-22
sources:
  - google-publication-dates
  - google-ai-features-trust
  - htmldate-docs
  - trafilatura-corefunctions
  - bing-sitemaps-ai-search
  - openai-crawlers-user-agents
---

# dates-on-content (`9.8`, `9.10`)

> answer-readiness · source `dates-on-content.ts` · merged freshness audit, absorbs last-updated-indicator (9.10) · evidence grade **A** · tier **scored** (weight 1.0)

## What it checks

Looks for an extractable byline date on sampled article pages. Either a publication or modification date suffices. Google documents both for the same search feature. A newly published article can pass without an update date.

## Limits

Visible date labels are currently recognized in English. Explicit publication or modification fields can identify the date in any language. If those signals are absent, a visible calendar date in an article-header `<time datetime>` element is treated as a possible byline and is unscored. The same applies to the only `<time datetime>` element in the block right after the page title, and to a standalone calendar date with an article date, post date, or byline date class inside the article. Time-only values and explicit event start or end fields do not qualify.

## Implementation deviations

- The audit merges the former `last-updated-indicator` audit, whose record is in `docs/evidence/merged/answer-readiness/`. The audit keeps grade A and weight 1.0 for the documented byline date mechanism.
- Update wording counts only with a parseable date beside it. There is no keyword-only branch.
- A publication date is sufficient for a pass.
- The visible-text fallback looks for publication or update wording immediately followed by a date in the largest readable `<main>` region, or in the body when no `<main>` holds text. That fallback excludes unlabelled dates, time-only values, and impossible calendar dates.
- The first page with an update signal decides the pass. Otherwise the first extractable byline date decides the pass. There is no per-page coverage.
- Visible date matching uses the article audits’ common date pattern.

## Deferred

- Support month names and update wording beyond English, gated on the page `lang`.
- Report per-page coverage instead of the first hit.
- Tighten `isArticleContentPage`, which is shared with three other audits.

## Evidence

_No dedicated evidence signal was researched for this audit in the 2026-08-20 pass. Its tier assignment falls to the taxonomy design; unproven mechanisms default to informative per the [evidence policy](../../policy.md)._

## Evidence (2026-08-21)

**Mechanism claim:** Google estimates a publication or modification date using signals that include a visible byline and structured data. It may show the estimate in search results. The audit checks for those signals on sampled articles. htmldate also documents extracting original and updated publication dates.

**Grade: A** — Google documents using visible dates and the `datePublished` and `dateModified` fields as inputs to a byline date.

**Evidence:**

- Google Search Central documents the consumer behavior directly: "A _byline date_ is the date that Google estimates that the web page was updated or published. When Google can determine the byline date of your page or video, it can expose this information in Search results, if this information is considered to be useful to the user." It then prescribes both halves of what this audit detects. One half is a prominently displayed visible date with clear labeling ("Posted", "Published", "Last updated"). The other is "a subtype of `CreativeWork` (such as `Article`, `BlogPosting`, or `VideoObject`)" specifying "the `datePublished` and/or `dateModified` fields". Google asks that "the date (and optional time and timezone) match between the equivalent user-visible and structured values" — https://developers.google.com/search/docs/appearance/publication-dates (verified 2026-08-21)
- The Search path is the AI-answer path, per Google's own eligibility rule: "To be eligible to be shown as a supporting link in AI Overviews or AI Mode, a page must be indexed and eligible to be shown in Google Search with a snippet" — https://developers.google.com/search/docs/appearance/ai-features (verified 2026-08-21)
- htmldate identifies "original and updated publication dates" in three passes: "`link` and `meta` elements including Open Graph protocol attributes", then "`abbr` or `time` elements and a series of attributes", then page text. It is "used in production on millions of documents" — https://htmldate.readthedocs.io/en/latest/ (verified 2026-08-21). It sits under trafilatura, whose extraction keeps structure and metadata — https://trafilatura.readthedocs.io/en/latest/corefunctions.html (verified 2026-08-21)
- A second vendor ties freshness to AI answers explicitly: Bing states that freshness signals "directly influence how quickly updates are reflected in search results and AI generated answers" — https://blogs.bing.com/webmaster/July-2025/Keeping-Content-Discoverable-with-Sitemaps-in-AI-Powered-Search (verified 2026-08-21)

**Counter-evidence:** The audit's _stated impact_ — "Undated content is deprioritized in AI answers" — is not documented anywhere. Google's AI optimization guide mentions freshness only as general advice ("Keep important information accurate and up to date"), names no date signal, and states that no special structured data is required ("there's no special schema.org markup you need to add", https://developers.google.com/search/docs/fundamentals/ai-optimization-guide, verified 2026-12-26). Bing's freshness statement is about sitemap `<lastmod>`, not on-page dates, so it does not transfer directly. No OpenAI, Anthropic or Perplexity crawler documentation mentions dates; OpenAI's bots page describes OAI-SearchBot, GPTBot and ChatGPT-User purely by purpose (https://developers.openai.com/api/docs/bots). The grade therefore covers the extraction claim above, not a ranking claim. All URLs verified 2026-08-21.
