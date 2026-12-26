---
audit: answer-readiness/core-open-graph
category: answer-readiness
source_file: packages/core/src/audits/answer-readiness/core-open-graph.ts
slug: core-open-graph
evidence_grade: A
disposition: "merged 2026-08-22 (Plan 4, Task 6) — absorbs og-site-name (4.8) and twitter-card (4.10)"
reviewed: 2026-12-26
sources:
  - meta-sharing-webmasters
  - slack-link-unfurling
  - ogp-me-spec
  - openai-crawlers-user-agents
  - google-ai-features-docs
  - google-special-tags
  - google-title-link-docs
  - google-site-names-docs
  - google-image-seo-docs
---

# core-open-graph (`4.6`, `4.8`, `4.10`)

> answer-readiness · source `core-open-graph.ts` · merged social-meta audit, absorbs og-site-name (4.8) and twitter-card (4.10) · evidence grade **A** · tier **scored** (weight 1.0)

## What it checks

One social-meta diagnostic for the head of `ctx.pages[0]`, with a scored half and an informational half.

**Scored — Open Graph.** The four core properties `og:title`, `og:description`, `og:image`, `og:url` must be present and non-empty; `og:site_name` (absorbed from 4.8) is _recommended_ and can only produce a warn.

| State                                                               | Result                  |
| :------------------------------------------------------------------ | :---------------------- |
| all four core tags present, `og:site_name` usable                   | `pass`                  |
| all four core tags present, `og:site_name` missing or a placeholder | `warn`, priority `low`  |
| one to three core tags missing                                      | `warn`, priority `high` |
| all four core tags missing                                          | `fail`, priority `high` |

A placeholder `og:site_name` is treated as missing. A placeholder is an unrendered template token — `{{ … }}`, `{% … %}`, `${…}`, `<% … %>` — or one of the audit's own sample strings: "Your Site Name", "Site Name", "SiteName", "Your Website". This is the false positive 4.8's review names first.

**Informational — Twitter Cards.** `twitter:card`, `twitter:title`, `twitter:description` and `twitter:image` are reported in the `found` block, each labelled with the `og:*` property it falls back to. These rows never change the status, the score or the priority: no consumer is documented to read a `twitter:*` tag that has an `og:*` equivalent.

## Evidence

_No dedicated evidence signal was researched for this audit in the 2026-08-20 pass. Its tier assignment falls to the taxonomy design; unproven mechanisms default to informative per the [evidence policy](../../policy.md)._

## Evidence (2026-08-21)

**Mechanism claim:** Named link-preview crawlers — `facebookexternalhit` and Slack's unfurler — fetch a shared URL and read `og:title`, `og:description`, `og:image` and `og:url` to build the preview card. When those tags are absent, the crawler falls back to heuristic guesses at the title, text and image.

**Grade: A** — Google Search documents reading three of the tags, and two link-preview vendors document reading all four by crawler name. Google uses `og:title` as an input to title links, `og:site_name` as an input to the site name on a result, and `og:image` as a way to state the preferred image for a page. Under the evidence policy a documented search-engine consumer counts, and AI Overviews and AI Mode draw on the same index. The link-preview path adds `og:description` and `og:url`, which only Meta and Slack document reading. Every site can appear in Search and be shared, so the population is every site.

**Evidence:**

- Google lists "Content in og:title meta tags" among the sources it uses to "automatically determine title links" — https://developers.google.com/search/docs/appearance/title-link (verified 2026-12-26)
- Google's site name system "will also consider content in og:site_name", ranked below `WebSite` structured data — https://developers.google.com/search/docs/appearance/site-names (verified 2026-12-26)
- Google's image guide says to "Specify the og:image meta tag" to state the preferred image for a page — https://developers.google.com/search/docs/appearance/google-images (verified 2026-12-26)
- Meta's webmaster guide lists `og:url` ("The canonical URL for your page"), `og:title`, `og:description` and `og:image` among "the most basic meta tags that you should use for all content types", and names the crawler user agent `facebookexternalhit/1.1`. Without the tags, "the Facebook Crawler uses internal heuristics to make a best guess about the title, description, and preview image" — https://developers.facebook.com/docs/sharing/webmasters/ (verified 2026-12-26)
- Slack documents the same consumption for message unfurls: "Slack crawls the URL, looks for common OpenGraph and X (formerly known as Twitter) Card metadata, and renders some micro-approximation of the content." This is Slack's classic unfurl, used when no Slack app handles the domain — https://docs.slack.dev/messaging/unfurling-links-in-messages/ (verified 2026-12-26)
- The Open Graph protocol itself defines `og:title`, `og:type`, `og:image`, `og:url` as "The four required properties for every page", and states the protocol "was originally created at Facebook" — https://ogp.me/ (verified 2026-12-26)

**Counter-evidence:** The proven consumer path is social/messaging link previews, not AI answer generation — the audit's framing ("agents cannot display proper titles… in AI-generated responses") has no source. OpenAI's crawler documentation covers only robots.txt and user agents, and mentions no Open Graph tags — https://developers.openai.com/api/docs/bots (verified 2026-12-26). Google's AI-features page likewise never mentions Open Graph — https://developers.google.com/search/docs/appearance/ai-features (verified 2026-12-26). Google's supported-meta-tags list includes no `og:*` property, with the note that "Google will ignore `meta` tags that it doesn't support" — https://developers.google.com/search/docs/crawling-indexing/special-tags (verified 2026-12-26). The title-link, site-name and image pages above are the narrower statements: Google reads those three tags for those three uses. No Google page documents reading `og:description` or `og:url`. Note also that the grade attaches to _resolvable_ values: the vendor doc's `og:image` contract is a URL the crawler can fetch, which the current non-emptiness check does not enforce.

## How it scores

Scored, grade A, weight 1.0, on the first sampled page. All four core tags pass, or warn at low priority when `og:site_name` is missing. One to three missing tags warn at high priority. All four missing fails. The Twitter Card rows never move the score.

The weight rests on Google Search reading `og:title`, `og:site_name` and `og:image`, and on Meta's and Slack's link-preview crawlers reading all four core tags. No AI vendor documents reading Open Graph directly, so the finding claims a weaker title, site name or image input in Search and a broken share card, not a lost AI citation.

## Implementation deviations

- The audit merges the former `og-site-name` and `twitter-card` audits. Their records are in `docs/evidence/merged/answer-readiness/`.
- Only `ctx.pages[0]` is read.
- A core tag counts when it is non-empty. `og:image` and `og:url` are not checked for absolute URLs, and the `og:image:url` and `og:image:secure_url` aliases are not read.
- A missing or placeholder `og:site_name` only warns, at priority `low`. Google ranks it below `WebSite` structured data and `<title>`.
- The `twitter:*` tags are read only inside `twitterReport()`, whose output goes into `found`. No status, score or priority path reads them. An absent `twitter:*` tag whose `og:*` counterpart is present is reported as a fallback, not as missing.
- The C-grade twitter half is text only, so the merged audit keeps grade A and weight 1.0.
- An empty page list returns `fail`, not `notApplicable`.

## Deferred

- Iterate all sampled pages.
- Enforce absolute URLs on `og:image` and `og:url`, and read the `og:image:url` and `og:image:secure_url` aliases.

## Review history

- 2026-12-26 — grade A held. Re-fetched Meta's sharing guide, Slack's unfurling page, OpenAI's bots page and Google's special-tags and AI features pages. Meta and Slack still document reading the core tags by crawler name; no AI vendor documents reading them. The grade is kept for the link-preview population, and How it scores now says so. `google-ai-features-trust` replaced by `google-ai-features-docs`, the record for the same Google page.
- 2026-12-26 — grade A held on a new basis after the policy counted search-engine consumers. Google's title-link, site-name and image pages, re-fetched, document reading `og:title`, `og:site_name` and `og:image`. The counter-evidence no longer says Google reads no `og:*` property. The guidance no longer claims the tags carry into AI Overviews source cards, which no source documents.
