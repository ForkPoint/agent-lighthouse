---
audit: operability-safety/url-addressable-state-and-pagination-fallback
category: operability-safety
source_file: packages/core/src/audits/operability-safety/url-addressable-state-and-pagination-fallback.ts
slug: url-addressable-state-and-pagination-fallback
evidence_grade: B
tier: scored
disposition: "new in v2 — graduated from proposal 2026-08-23"
reviewed: 2026-12-26
graduated: 2026-08-23
sources:
  - google-pagination-ecommerce
  - google-ai-features-docs
---

# URL-Addressable State and Pagination Fallback

> Shipped in v2. Evidence grade **B** · scored tier · unique · implementation: `multi-page`

## What it checks

Checks that every distinct content state a task might need to reach is reachable by navigating to a URL: page N of a listing, an applied filter set, a selected tab, an opened detail view. Also checks that infinitely-scrolled collections expose a crawlable or enumerable alternative.

## Claimed mechanism (falsifiable)

Falsifiable claim: an agent's dominant recovery primitive is re-navigation. A step may fail, context may be truncated, or a fresh session may resume a task. The agent then re-enters the state by going to a URL. If the state lives only in JS memory, recovery requires replaying the entire interaction sequence from the homepage, which consumes the step budget. The WebVoyager figure once quoted here (44.4% of failures from getting stuck in navigation) has no source in this dossier's `sources:` list and is unverified (checked 2026-12-24). Test: expose ?page=N and filter params on the same listing; the number of actions to reach item #180 drops from ~30 scroll-and-wait cycles to one navigation.

## Evidence

- **[Pagination, incremental page loading, and their impact on Google Search](https://developers.google.com/search/docs/specialty/ecommerce/pagination-and-incremental-page-loading)** — Google Search Central (vendor-doc, URL verified 2026-12-26)
  - "Google's crawlers don't \"click\" buttons and generally don't trigger JavaScript functions that require user actions", and "\"Load more\" functionalities and infinite scroll are generally implemented using JavaScript."
  - "Give each page a unique URL"; "Google generally crawls URLs found in the `href` attribute of `<a>` elements"; "include links from each page to the following page using `<a href>` tags."
  - Google no longer uses `rel="next"` and `rel="prev"`, though other search engines may.
  - For sort and filter parameters it advises the opposite of exposure: "To avoid indexing variations of the same list of results, block unwanted URLs from being indexed".
- **[AI features and your website](https://developers.google.com/search/docs/appearance/ai-features)** — Google Search Central (vendor-doc, URL verified 2026-12-26)
  - To appear in generative AI features, "a page must be indexed and eligible to be shown in Google Search with a snippet". A listing page Google cannot reach is not indexed, so its items cannot surface there either.

**Counter-evidence:** The documented consumer is Google's crawler, not an interactive agent. No agent vendor documents re-entering a task state by URL, and the WebVoyager figure once quoted here had no source. The facet leg has no consumer at all: Google asks sites to keep filter variants out of the index. A `rel="next"` link passes the pagination leg although Google no longer reads it.

## Example failure

A jobs board renders 15 of 400 listings and appends more via an IntersectionObserver, with filters held in React state and no query parameters. Asked to 'find the remote Rust role in Berlin', the agent must scroll roughly 26 times, with a network wait on each. It cannot deep-link the filtered view, and it blows its step budget. If it does find the role, it cannot hand the user a link to it.

## Scoring

**Grade: B** — the pagination leg has a documented consumer. Google states its crawlers do not click "Load more" or trigger user-action JavaScript, and follow `<a href>` links to each page, so items past the first screen of a scroll-only listing are not crawled. Google's AI features draw only on indexed pages. That chain is documented, but for a crawler, and it does not cover the facet and declared-total legs, which can also fail a listing. No agent vendor documents the re-navigation mechanism this audit was written for. Documented core, inferred remainder: B, not A. Tier per evidence policy: **scored**.

## Implementation deviations

- `applicablePageTypes` is `['category']`. With no listing page the audit returns `notApplicable`.
- Pagination is graded in three steps. An `href` or `rel="next"` passes. A "Load more" button warns. Scroll machinery alone fails.
- The declared-total check fires only when the total exceeds the rendered items by more than half.
- Facet probing is capped at two same-origin GETs per listing, through the shared sampled-page cache. A facet is client-only when the response is byte-identical to the unfiltered page, or holds the same number of items.
- `rel="next"` passes the pagination leg, although Google no longer uses it. Other search engines may.
- A facet whose filtered page holds the same number of items as the unfiltered page counts as client-only. A filter on a large catalogue that still fills a full page of results is reported as ignored by the server. Found 2026-12-24 and reported.
- The declared-total regex runs over `body` text with no spaces added between elements. Adjacent text can join digits, so "Mug 19" followed by "400 products" reads as 19,400.

## Deferred

- Tabs and modals. Clicking each and checking `location.href` needs a live browser.
- Varying the page parameter. The audit trusts the page numbers the listing advertises rather than fetching `?page=2`.
- Unlabelled facet links. Only links whose class, `data-filter` or parent class reads as a facet are probed.
- The facet leg can fail a listing whose filters are client-only, while the cited Google guide advises the opposite of exposure for filter variants: "block unwanted URLs from being indexed". A verdict that contradicts its own source is a patch: stop failing on the facet leg and report it instead, leaving pagination and the declared total to decide the verdict.

## Review history

- 2026-12-26: grade B held, on a new basis. All four cited sources said nothing about pagination: two MCP transport pages (`mcp-spec-2026-07-28-streamable-http`, `mcp-spec-latest-index`), Playwright actionability (`playwright-actionability`) and a general web-agent failure study (`llm-web-agent-failures-hierarchical-planning`). They are removed with their Evidence entries. The grade now rests on Google's pagination guide (`google-pagination-ecommerce`): its crawlers "don't click buttons" and follow `<a href>` page links, and AI features need an indexed page (`google-ai-features-trust`). Not A: the consumer is a crawler, the facet leg has none, and no agent vendor documents the re-navigation mechanism.
- 2026-12-26 (review): cited `google-ai-features-docs` in place of `google-ai-features-trust`, a duplicate record of the same Google page. The facet-leg contradiction with Google's filter advice is recorded under Deferred.
