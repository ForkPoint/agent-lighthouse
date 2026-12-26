---
audit: answer-readiness/descriptive-urls
category: answer-readiness
source_file: packages/core/src/audits/answer-readiness/descriptive-urls.ts
slug: descriptive-urls
evidence_grade: C
disposition: "keep — fix required"
reviewed: 2026-08-21
recommended_tier: informative
consumers:
  - "Google Search (documented as a crawlability/comprehension best practice, explicitly NOT claimed as a ranking factor)"
  - none-known for AI-citation selection
signals:
  - name: Descriptive URLs
    grade: C
    domain: geo-authority
sources:
  - google-url-structure
  - semrush-technical-seo-ai
  - google-ai-features-trust
  - anthropic-crawlers
  - geo-critical-survey-arxiv
---

# descriptive-urls (`10.15`)

> generative-engine · source `descriptive-urls.ts` · review verdict **fix** · evidence grade **C** · disposition: **keep — fix required**

## What it checks

The audit tests each scanned page URL against eight opaque-ID patterns: a UUID, `/post-N`, `/page-N`, `/p/N`, a trailing number of five or more digits, an `id`, `p` or `page_id` query number, two or more percent-encoded bytes, and a word followed by a trailing ID of three or more digits that is not a year. Percent-encoded runs that decode to letters or digits, such as a Cyrillic or CJK slug, are read as words first. No match on any page passes. Some pages matching warns. Every page matching fails.

Google recommends readable words over long ID numbers in URLs. No AI vendor documents URL wording as an input to source selection.

## Evidence

### Signal: Descriptive URLs — grade C (geo-authority)

**Mechanism:** URLs containing readable, hyphen-separated words describing the page's topic increase the likelihood of the page being retrieved and cited by AI answer engines, relative to opaque ID-based URLs.

**Evidence:** Google's URL structure doc gives clear, quotable guidance. First: 'When possible, use readable words rather than long ID numbers in your URLs.' Second: 'Use words in your audience's language in the URL (and, if applicable, transliterated words).' Third: 'We recommend using hyphens (-) instead of underscores (_) to separate words in your URLs.' Semrush analysed 5 million cited URLs across ChatGPT Search and Google AI Mode. Its slug-length figures come from a smaller subset of about 378,000 citations, where citation counts peak for 21–25 character slugs (~87K citations), with a secondary peak at 6–10 characters. Moderate slug lengths of 17–40 characters consistently outperform very short and very long URLs. Mechanistically a descriptive slug does carry topical tokens that a retriever can match and that a synthesiser can render as meaningful anchor text, so the convention is coherent and costless to follow.

**Counter-evidence:** Google's own doc frames descriptive URLs purely as crawlability and human/machine comprehension, and makes no ranking claim whatsoever — it says only that they help 'Google Search (and your users) better understand your site'. The Semrush slug data is a distribution over already-cited URLs, with no uncited control group. It therefore cannot separate a URL effect from the confound that well-edited sites both write good slugs and produce citable content. Semrush labels the whole study correlational. No AI vendor documents URL wording as an input to source selection — OpenAI's and Anthropic's publisher-facing docs are silent, and Anthropic's crawler doc contains no content-selection guidance at all. The GEO paper did not test URLs among its nine methods, and the 2026 critical survey does not list URL structure among replicated levers. Google's AI-features doc reiterates there are no special optimizations for AI surfaces. Plausible, conventional, cheap — and entirely unproven as a citation driver.

## Implementation deviations

- `requires` is only `origin-reachable` and `unblocked-fetches`. The audit judges URL strings, which are readable whether or not the page rendered text. The exemption is recorded in `scripts/lib/requires-analysis.ts`.
- A shell scan yields fewer URLs to judge, because link discovery finds less.
- Fixed 2026-12-26: a percent-encoded non-Latin slug was flagged as opaque. See Review history.
- Fixed 2026-12-26: the word-plus-number pattern flagged a year archive or a pagination step. See Review history.

## Review history

- 2026-12-26: percent-encoded runs that decode to letters, marks or digits
  are decoded before the patterns run, so a Cyrillic or CJK slug is no
  longer flagged. Google asks for words in the audience's language. Escapes
  that hide other bytes, such as `%2F%3D`, still count as opaque.
- 2026-12-26: the word-plus-number pattern now needs an ID of three or more
  digits that is not a year. `/blog/2024` and `/news/2` pass; `/article/789`
  is still flagged.
- 2026-12-26: re-read under the policy change that counts a documented Google Search or Bing consumer toward a grade. Grade C holds. Google says "When possible, use readable words rather than long ID numbers in your URLs", under a goal "To help Google Search (and your users) better understand your site" ([URL structure best practices](https://developers.google.com/search/docs/crawling-indexing/url-structure), verified 2026-12-26). The page states no effect on crawling, ranking or display for an ID-based URL. Its crawl warnings are about complex parameters, not IDs. That is a recommendation with no documented use, which the policy does not count, and the audit's eight opaque-ID patterns have no source.
