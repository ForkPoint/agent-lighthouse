---
"@forkpoint/agent-lighthouse-core": minor
---

Thirty-nine audits now give verdicts that match their own evidence dossiers. No id, tier, grade or weight changes. Some sites' scores move because these verdicts were wrong before.

`extractMarkdownLinks` takes a new optional `includeRelative` option, so this is a minor release. `readableText` now puts a space after each block element, so minified HTML no longer runs words together for every audit that reads page text.

Access and crawl control:

- `access-crawl-control/ai-content-declaration` no longer passes a robots.txt `Content-Usage:` rule with an empty value.
- `access-crawl-control/aipref-content-usage-declaration-validity` accepts the `ai-use` category that AIPREF vocabulary draft -09 added, instead of failing it as unknown.
- `access-crawl-control/rsl-licensing-terms-conformance` accepts the `training` and `contribution` payment types the RSL 1.0 specification defines.

Agent interfaces:

- `agent-interfaces/mcp-tools-list-determinism` no longer fails `ttlMs: 0`, which the MCP caching spec allows.
- `agent-interfaces/openapi-schemas` counts a response schema declared on any status code, not only the first response that has content.
- `agent-interfaces/mcp-registry-listing-ownership` treats a subdomain namespace such as `com.example.mcp/…` as the domain owner's own listing.
- `agent-interfaces/mcp-version-downgrade` no longer says a server "accepted" an unsupported version when it rejected it with -32022 on HTTP 200, or ignored a header/body mismatch it rejected with -32020 on HTTP 200. Both cases now warn about the status code.
- `agent-interfaces/mcp-endpoint` and the other MCP audits no longer fail a site whose `/.well-known/mcp/servers.json` is malformed when a valid UCP profile or catalog declares the server. The pass message for an empty tools list no longer claims every tool is annotated.
- `agent-interfaces/openapi-servers` no longer warns on a 4xx answer, or on a relative or templated server url. Only a 5xx or no answer warns.

Agentic commerce:

- `agentic-commerce/cart-handoff-reachability` no longer says a cart "renders nothing without JavaScript" when the cart page returns a server error or cannot be reached.

Answer readiness:

- `answer-readiness/og-image-alt` reports not applicable, instead of warning, on a page with no `og:image`.
- `answer-readiness/unique-meta` groups pages by their `<link rel="canonical">`, so variants that name one canonical URL are no longer reported as duplicates. A page whose canonical is the homepage keeps its own URL.
- `answer-readiness/descriptive-urls` no longer flags slugs in non-Latin scripts, year archives such as `/blog/2024`, or pagination steps such as `/news/2`.
- `answer-readiness/first-paragraph-answers` recognises an opening paragraph in a non-Latin script, or one that ends on a number.
- `answer-readiness/author-page` follows redirects on the author URL, so a link that redirects to a working bio page passes. A redirect to the homepage or a sign-in page fails.
- `answer-readiness/chunk-boundary-referent-integrity` no longer says every section stands on its own when it passes with some sections flagged.

Content extraction:

- `content-extraction/data-tables` is not applicable on a site with no data tables, instead of passing, and no longer counts layout tables marked `role="presentation"` or `role="none"`.
- `content-extraction/content-depth` counts words in Japanese, Chinese, Thai and other scripts written without spaces, and in minified HTML.
- `content-extraction/svg-bloat` no longer counts an SVG nested inside another twice, and counts base64 data URIs that carry a `charset` parameter.
- `content-extraction/preamble-tax` measures pages whose opening text contains character references such as `&#8217;` or `&mdash;`, which it used to skip as not applicable.
- `content-extraction/figure-figcaption` is not applicable on a page with no `<figure>` element, instead of warning.
- `content-extraction/semantic-lists` counts `role="list"` and `role="listitem"` lists as semantic, and no longer reports ARIA tables or grids as pseudo-lists.
- `content-extraction/markdown-alternate` no longer promises a cheaper alternate, and reports a costlier one as "N% more tokens". Its title changes from "Markdown alternate: resolvable, faithful, cheaper" to "Markdown alternate: resolvable and faithful".

Machine discovery:

- `machine-discovery/three-way-freshness-lag` no longer reads the `Last-Modified` header, which many servers set to the response time, as the page's newest date.
- `machine-discovery/websub-hub-advertisement` no longer warns on a relative `rel=self` or `rel=hub` link, which WebSub allows. Its title changes from "Feeds that advertise a WebSub hub carry exactly one absolute self link" to "Feeds that advertise a WebSub hub carry exactly one self link".
- `machine-discovery/llms-txt-link-descriptions` counts relative links such as `[Home](/)`.

Operability and safety:

- `operability-safety/unsafe-agent-triggerable-affordances` no longer fails a plain link to `/checkout`, which opens a page and changes nothing.
- `operability-safety/form-actionability` no longer fails a labelled field for a missing `autocomplete` token. The token finding is still reported, unscored.
- `operability-safety/agent-ua-content-divergence-diff` reports a near-empty HTTP 200 to a crawler as an access decision, like a 403, instead of failing it as divergence.
- `operability-safety/unicode-covert-channel-scan` no longer fails the England, Scotland and Wales flag emoji, or names wrapped in balanced left-to-right bidi isolates. Any other tag sequence still fails.
- `operability-safety/ugc-trust-boundary-markers` no longer fails WordPress comment sections for the avatar the theme renders in its author block, and no longer warns on a private contact form. An avatar-classed image anywhere else still counts.
- `operability-safety/contact-form` no longer treats a link such as `/leaderboard` as a contact form, still reads camelCase field names such as `contactName`, and is not applicable on an empty scan.
- `operability-safety/forms-no-js` no longer counts a form whose action is a `javascript:` URL as working without JavaScript.
- `operability-safety/c2pa-signer-trust-status` no longer treats a manifest that merely mentions "sigTst" as time-stamped, and no longer counts an unreadable signing certificate as usable.
- `operability-safety/drag-and-slider-dependency` detects `draggable="TRUE"`, and a "Sign up" or "Place order" button no longer counts as a way to reorder a list.
- `operability-safety/first-contact-consent-gate-operability` no longer reports a 0-click refusal for a consent script with no banner in the served HTML, and no longer detects a consent platform from article text.

Structured data:

- `structured-data/schema-validation` no longer fails a typed entity because a nested value, such as an `offers` map or a language-tagged string, has no `@type`.
- `structured-data/review-schema` counts a rating with a positive `ratingCount` even when `reviewCount` is 0.
- `structured-data/organization-schema` judges the most complete Organization node, so a name-only publisher stub no longer causes a warning beside a complete Organization block.
