---
audit: structured-data/organization-schema
category: structured-data
source_file: packages/core/src/audits/structured-data/organization-schema.ts
slug: organization-schema
evidence_grade: A
disposition: "keep — fix required"
reviewed: 2026-12-24
sources:
  - google-organization-structured-data
  - google-search-gallery
  - apple-app-search-web-markup
  - webdatacommons-2024-stats
  - webalmanac-2024-structured-data
  - google-ai-features-trust
  - ahrefs-schema-ai-citations
---

# organization-schema (`3.3`)

> structured-data · source `organization-schema.ts` · review verdict **fix** · evidence grade **A** · disposition: **keep — fix required**

## What it checks

Looks for Organization markup, or a type whose name ends in `Organization`, `Store` or `Business`, on the sampled homepage. It judges the most complete such node, nested or not. It passes when that node carries `name`, `url` and `logo`, warns when it lacks any of them, and fails when there is none. Google reads Organization markup on the home page to disambiguate the organization and to choose the logo and knowledge-panel details shown in Search. Google lists no required Organization property.

## Evidence

_No dedicated evidence signal was researched for this audit in the 2026-08-20 pass. Its tier assignment falls to the taxonomy design; unproven mechanisms default to informative per the [evidence policy](../../policy.md)._

## Evidence (2026-08-21)

**Mechanism claim:** Google Search parses Organization markup on a site's home page. It uses the `logo`, `name` and `url` to choose the logo and organization details rendered in Search results and in the knowledge panel. Applebot extracts Organization markup for Siri and Spotlight Suggestions.

**Grade: A** — two vendor docs name a consumer and state what it does with the signal, and adoption is at web scale.

**Evidence:**

- Google states that "Adding organization structured data to your home page can help Google better understand your organization's administrative details and disambiguate your organization in search results". The properties determine "which `logo` is shown in Search results", and "can influence visual elements in Search results... your knowledge panel" — along with merchant knowledge panel and brand profile details — https://developers.google.com/search/docs/appearance/structured-data/organization (verified 2026-08-21)
- Organization is still a live feature in Google's structured data gallery: "Information about your organization, such as your logo, legal name of the organization, address." — https://developers.google.com/search/docs/appearance/structured-data/search-gallery (verified 2026-08-21)
- Apple's web-markup guide lists Organization among the schema.org types Applebot supports for Siri and Spotlight Suggestions (alongside AggregateRating, Offers, PriceRange, InteractionCount, Recipe, SearchAction, ImageObject) — https://developer.apple.com/library/archive/documentation/General/Conceptual/AppSearch/WebContent.html (verified 2026-12-24). The guide sits in Apple's documentation archive and was last updated 2016-12-15.
- Adoption: Organization JSON-LD found on 6.6M domains in the October 2024 Common Crawl, and on 7.16% of mobile pages — https://webdatacommons.org/structureddata/2024-12/stats/stats.html and https://almanac.httparchive.org/en/2024/structured-data (both verified 2026-08-21)

**Counter-evidence:** Google states plainly that for Organization, "There are no required properties; instead, we recommend adding as many properties that are relevant to your organization". `name`, `url` and `logo` are therefore recommendations, not a contract. Warning a site for a missing one overstates the documented consequence. Google's AI guidance disclaims the AI-agent framing in the audit's own description: "Structured data isn't required for generative AI search, and there's no special schema.org markup you need to add" — https://developers.google.com/search/docs/appearance/ai-features (verified 2026-12-24). A matched difference-in-differences study of 1,885 pages that added JSON-LD against ~4,000 controls found no citation uplift on any AI platform (AI Mode +2.4%, ChatGPT +2.2% — both indistinguishable from noise; AI Overviews −4.6%) — https://ahrefs.com/blog/schema-ai-citations/ (verified 2026-08-21)

## Implementation deviations

- The walk is deep, so a nested stub such as `"publisher": { "@type":
"Organization", "name": "…" }` counts as a candidate. Since 2026-12-26 the
  most complete candidate is judged, so the stub no longer decides the
  verdict when a complete Organization block exists.
- The warning for a missing `name`, `url` or `logo` goes beyond Google's
  documentation, which lists no required property (see Counter-evidence).
- The audit's description and fix text still say AI agents use Organization
  markup to attribute content. No cited source documents that. Verified
  2026-12-24.

## Review history

- 2026-12-26: the audit judged the first matching node of a deep walk, so a
  `WebSite.publisher` stub that came first warned "missing: url, logo"
  beside a complete Organization block. It now judges the node with the
  fewest missing properties. The warn for a missing `name`, `url` or `logo`
  is unchanged and still recorded above as going beyond Google.
