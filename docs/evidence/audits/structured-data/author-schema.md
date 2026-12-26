---
audit: structured-data/author-schema
category: structured-data
source_file: packages/core/src/audits/structured-data/author-schema.ts
slug: author-schema
evidence_grade: C
disposition: "keep — fix required"
reviewed: 2026-12-24
sources:
  - google-article-structured-data
  - google-article-author
  - schema-person
  - webalmanac-2024-structured-data
  - google-ai-features-trust
---

# author-schema (`3.15`)

> structured-data · source `author-schema.ts` · review verdict **fix** · evidence grade **C** · disposition: **keep — fix required**

## What it checks

The v7 runner selects article-purpose pages for this check. A `general` declaration does not establish article purpose. Detection can use Open Graph article metadata or primary article prose without author, date, or Article schema fields. Schema-only evidence remains a hint. Detected matches remain informative; a precise `article` declaration uses the existing audit tier.

The audit looks for `Person` nodes, and for object-valued `author` entries on Article, NewsArticle or BlogPosting nodes, on those pages. It passes when one of them carries `name`, `jobTitle`, `sameAs` and `affiliation`, warns when the most complete one lacks any of the four, and fails when none is found. Google reads `author.name` with `url` or `sameAs` to disambiguate authors. No source documents a consumer for `jobTitle` or `affiliation`, or any trust or ranking effect, so the result is informative.

## How it scores

**Grade: C.** Google Search reads author markup, and under the search-consumer policy that now counts. Article markup can help Google "show better title text, images, and date information", and "Google can understand both `sameAs` and `url` when disambiguating authors". Google asks for the `Person` or `Organization` type and a name with nothing else in it ([Article structured data](https://developers.google.com/search/docs/appearance/structured-data/article), verified 2026-12-26). The same page says "There are no required properties".

The audit tests something else. It passes only when one `Person` node carries `name`, `jobTitle`, `sameAs` and `affiliation`. Google mentions `jobTitle` only as the place for a job title that does not belong in `name`, and never mentions `affiliation`. The four-property gate has no source, and a page without author markup has done nothing a source says costs it. The grade stays C until the gate tests what Google documents.

The tier is informative, weight 0. No `Person` node fails, a node missing any of the four properties warns, and a complete one passes, all at weight 0.

## Evidence

_No dedicated evidence signal was researched for this audit in the 2026-08-20 pass. Its tier assignment falls to the taxonomy design; unproven mechanisms default to informative per the [evidence policy](../../policy.md)._

## Evidence (2026-08-21)

**Mechanism claim:** A `Person` author node can carry `jobTitle`, `sameAs` and `affiliation`. The claim is that a named AI system reads it, cross-references the author across platforms, and raises the retrieval and citation weight of the page relative to the same page marked up with `name` alone.

**Grade: C** — the only documented consumer is Google Search. It reads `author.name` plus `url` or `sameAs` to _disambiguate_ an author, calls the whole property recommended rather than required, and never states an effect on ranking or trust scoring. No vendor documents `jobTitle` or `affiliation` being read at all, and the "RAG trust scoring" mechanism the audit asserts has no source.

**Evidence:**

- Google's Article structured data doc lists `author` as **recommended**, not required: "The author of the article. To help Google best understand authors across various features, we recommend following the author markup best practices." — https://developers.google.com/search/docs/appearance/structured-data/article (verified 2026-08-21)
- Author markup best practices ask for the `Person` type for people and `Organization` for organizations ("Don't use the `Thing` type"). "Google can understand both `sameAs` and `url` when disambiguating authors", and `jobTitle` is offered only as "the appropriate property if you want to specify that information". The stated purpose is to "best understand and represent the author of the content", with no ranking or trust claim — https://developers.google.com/search/docs/appearance/structured-data/article#author-best-practices (verified 2026-08-21)
- schema.org defines `name`, `jobTitle`, `affiliation` and `sameAs` on `Person` but marks none of them required; `affiliation` is "An organization that this person is affiliated with" — https://schema.org/Person (verified 2026-08-21)
- Structured data of any kind is present on 41% of pages as JSON-LD, up from 34% in 2022. But `Person` does not appear among the leading emitted types: WebSite 12.73%, Organization 7.16%, BreadcrumbList 5.66%, LocalBusiness 3.97%, Product 0.77%. That is partial adoption at best — https://almanac.httparchive.org/en/2024/structured-data (verified 2026-08-21)

**Counter-evidence:** Google states for its AI features: "Structured data isn't required for generative AI search, and there's no special schema.org markup you need to add" (https://developers.google.com/search/docs/appearance/ai-features, verified 2026-12-24) — which directly contradicts the audit's claim that author markup boosts "RAG trust scoring". No vendor documentation was found in which any named AI agent (OpenAI, Anthropic, Perplexity, Microsoft) reads author markup, and no source requires `jobTitle` or `affiliation`; the four-property pass gate is unsupported by any consumer.

## Implementation deviations

- The audit runs on article pages only.
- The best `Person` is chosen across all scanned article pages together, not
  per page, and any `Person` node counts, including one that is not an
  author. A string-valued `author` is not read.
- The fix text the audit emits still says author markup boosts "RAG trust
  scoring". No source supports that wording. Verified 2026-12-24.

## Deferred

- Re-scope the gate to what Google documents: an `author` on the Article node, of type `Person` or `Organization`, whose `name` holds only the name, with a `url` or `sameAs`. Absence would be `notApplicable`. That audit could earn a search-consumer grade; the current four-property gate cannot.

## Review history

- 2026-12-26: re-checked under the policy change that counts documented Google Search and Bing consumers toward a grade (docs/evidence/policy.md, "Search engines count as consumers"). Google reads `author` name with `url` or `sameAs` on Article markup, but the audit's pass gate requires `jobTitle` and `affiliation`, which no source documents reading. The grade holds at C, informative. Added a published How it scores section and the re-scope under Deferred.
