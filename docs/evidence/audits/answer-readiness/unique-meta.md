---
audit: answer-readiness/unique-meta
category: answer-readiness
source_file: packages/core/src/audits/answer-readiness/unique-meta.ts
slug: unique-meta
evidence_grade: A
disposition: "keep — fix required"
reviewed: 2026-12-26
sources:
  - google-snippet-docs
  - google-title-link-docs
  - google-special-tags
  - openai-crawlers-user-agents
  - google-ai-features-trust
---

# unique-meta (`4.5`)

> meta-tags · source `unique-meta.ts` · review verdict **fix** · evidence grade **A** · tier **scored** (weight 1.0) · disposition: **keep — fix required**

## What it checks

The audit compares the title and meta description of every scanned page that Google may index. Two pages with the same pair fail. All pairs distinct pass. Fewer than two distinct indexable pages is not applicable.

Google Search builds title links from the `<title>` element and asks for distinct title text on each page. No AI vendor documents merging or skipping pages over duplicate metadata, and this check makes no such claim.

## Why it matters

A title link is the clickable headline of a Google Search result. Google lists "Content in `<title>` elements" first among the sources it uses to build one. When several pages share a title, users cannot tell them apart in the results, and Google may rewrite the title link from other text on the page. Google's AI features draw from the same index: a page must be "indexed and eligible to be shown in Google Search with a snippet" to appear in them ([AI optimization guide](https://developers.google.com/search/docs/fundamentals/ai-optimization-guide), verified 2026-12-26).

## Evidence

- Google on titles: "Avoid repeated or boilerplate text in `<title>` elements. It's important to have distinct text that describes the content of the page in the `<title>` element for each page on your site." Titling every page of a store "Cheap products for sale" "makes it impossible for users to distinguish between two pages" ([Influence your title links](https://developers.google.com/search/docs/appearance/title-link), verified 2026-12-26).
- Google on what it does with a shared title: for "repeated boilerplate text in `<title>` elements for a subset of pages", Google Search "can detect" distinguishing text on the page "and insert" it in the title link (same page, verified 2026-12-26).
- Google on descriptions: "Create unique descriptions for each page on your site. Identical or similar descriptions on every page of a site aren't helpful when individual pages appear in search results." Google "sometimes uses the meta description HTML element" as the snippet ([Control your snippets](https://developers.google.com/search/docs/appearance/snippet), verified 2026-12-26).

## Limits

- The check compares the title and description together. A site whose titles repeat but whose descriptions differ passes, although Google's title guidance alone would flag it.
- Path-based pagination (`/blog/page/2`) counts as a separate page. Google asks for distinct titles on each page, so a shared title there is still reported.
- It sees only the sampled pages, not the whole site.

## How it scores

**Grade: A** — Google Search documents reading the `<title>` element for title links, documents what a shared title does (users cannot tell the pages apart, and Google rewrites the title link), and asks for distinct text on each page. A duplicate title-and-description pair always includes a duplicate title, so the check fails only what Google's title guidance describes. Scored at weight 1.0, binary. Pages with a `noindex` for Google are left out, because they never show a title link. Fewer than two distinct indexable pages is not applicable.

The grade rests on Google Search. No AI vendor documents reading the pair, and the check does not claim one.

## Example finding

Two product pages, `/shoes/red` and `/shoes/blue`, both carry `<title>Shoes - Example Store</title>` and the same description. The audit fails and names the pair. Giving each page its own title and description clears it.

## Implementation deviations

- Pages are grouped by URL with the query string and fragment removed, so query-parameter variants count once. Since 2026-12-26 the grouping key is the page's `<link rel="canonical">`, resolved against the page URL, with a `<meta name="canonical">` tag as a fallback. Two paths that name one canonical URL count once.
- Fewer than two distinct canonical pages returns `notApplicable`. A JS-shell scan often holds one page.
- Since 2026-12-26 a page whose `robots` or `googlebot` meta tag, or `X-Robots-Tag` header, says `noindex` or `none` is left out of the comparison. A noindex for another crawler does not exclude it.

## Evidence (2026-08-21, superseded)

This section is the record from the 2026-08-21 pass. The grade it gives was replaced on 2026-12-26.

**Mechanism claim:** A crawler or answer engine keys pages on their `<title>` + `<meta name="description">` pair, so two pages sharing that pair are merged or one of them is dropped, making the dropped page unreachable in generated answers.

**Grade: C** — Google documents that identical titles and descriptions across pages degrade how those pages are presented, which supports the _convention_. But no vendor documents title plus description as a deduplication or merge key. The "invisible in AI-generated answers" step of the claim has no source.

**Evidence:**

- Google on duplicated descriptions: "Identical or similar descriptions on every page of a site aren't helpful when individual pages appear in search results." — https://developers.google.com/search/docs/appearance/snippet (verified 2026-08-21)
- Google on duplicated titles: "It's important to have distinct text that describes the content of the page in the `<title>` element for each page on your site." Boilerplate titles "that vary by only a single piece of information" are called out as bad — https://developers.google.com/search/docs/appearance/title-link (verified 2026-08-21)
- Both signals are real inputs to a named consumer: `description` is on Google's supported-meta-tags list — https://developers.google.com/search/docs/crawling-indexing/special-tags (verified 2026-08-21)

**Counter-evidence:** The documented Google effect is presentational (a less useful snippet, a rewritten title link), not exclusionary — nothing in the cited sources says a duplicate-meta page is merged, skipped, or dropped from the index. Google's own duplicate handling is documented as canonicalization over page _content_ and explicit canonical signals, not over meta pairs. No AI vendor documents any retrieval-time dedup keyed on meta tags. OpenAI's crawler documentation mentions no HTML metadata — https://developers.openai.com/api/docs/bots (verified 2026-08-21). Google's AI optimization guide says Google Search does not need special markup for its AI features — https://developers.google.com/search/docs/fundamentals/ai-optimization-guide (verified 2026-12-26). Legitimate duplicates also exist by design (paginated archives, faceted listings), so the current hard fail at priority `high` overstates a C-grade signal.

## Review history

- 2026-12-26: the grouping key read only `page.meta["canonical"]`, filled from a `<meta name="canonical">` tag, never `<link rel="canonical">`. Variants such as `/shoe-red` and `/shoe-blue` that both point at `/shoe` were compared as two pages and failed. The key now reads the link element first.
- **2026-12-26 (review):** Review of the combined fix: a deeper page whose canonical is the homepage keeps its own URL for grouping. A template that names the root on every page would otherwise hide its duplicates.
- 2026-12-26: grade C to A, tier informative to scored (weight 0 to 1.0), under the policy change that counts documented Google Search and Bing consumers toward a grade (`docs/evidence/policy.md`, "Search engines count as consumers"). The 13.0.0 reason for C was that no AI vendor documents a merge key; the documented Google effect, "presentational", is a title-link use, which the policy now counts. Re-fetched the title-link and snippet pages (verified 2026-12-26). Verdict change for the move: noindex pages are left out, because a page Google does not index shows no title link and its duplicate costs nothing. The audit's description and guidance no longer claim that agents merge or skip pages.
