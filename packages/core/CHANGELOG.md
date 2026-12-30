# @forkpoint/agent-lighthouse-core

## 13.1.14

### Patch Changes

- f61543a: Keep logging usable when an error has a cyclic or deeply nested cause.
- f61543a: Redact access, refresh and ID tokens and client secrets in structured log fields across snake case, camel case and hyphenated keys.
- f61543a: Apply log redaction and safe serialization to structured error codes, including nested credentials and bigint values.
- 739478b: Remove four kinds of false finding and one audit error. `fake-headings` no longer reads the alignment class `text-xl-left` as large text. `about-credentials` no longer reports a missing page when a path answers with a refusal or a server error. `dates-on-content` leaves an unlabelled date right under the title unscored instead of reporting no date. `comparison-tables` ignores a heading that only links to another page. Token counts no longer fail on a page whose text contains a tokenizer marker such as `<|endoftext|>`.

## 13.1.13

### Patch Changes

- c608c0d: Remove six kinds of false finding. No audit id, grade or weight changes.

  - A declared product page that redirects to a homepage, a category page or an article is no longer judged as a product page. A declared category or article page that redirects to a homepage is no longer judged by its declared type either. The scan uses the type it detects on the landing page, and `pageAttempts` reports it as `detected`.
  - `agentic-commerce/offer-truth-consistency` no longer reads an empty compare-at price of zero as a former price.
  - It ignores the sold-out badge that Shopify themes hide in the price block of an available product.
  - It no longer compares one stock text with variants that differ in stock.
  - It no longer reads a condition such as "in the event an item is no longer available" as a statement that the item is sold out.
  - `access-crawl-control/sensitive-paths` is not applicable when robots.txt could not be read. It used to report that the site serves none.

## 13.1.12

### Patch Changes

- f24861a: Five kinds of false finding are removed. Ids, grades and weights stay the same; some sites' scores rise.

  - `content-extraction/aside-element`: a promo block counts only beside an article; promo tiles on homepages, category pages and product pages are the page's own content, and names such as `no-sidebar` no longer count as a sidebar.
  - `content-extraction/semantic-lists`: carousels, form rows, buttons, headings, inline words, countdowns, country pickers, header and footer blocks and page sections are no longer counted as lists without list markup.
  - `agentic-commerce/offer-truth-consistency`: "sold out" text hidden by a utility class or written in a customer review no longer contradicts the markup. Variants that share a URL and state no SKU are no longer reported as a conflict when their name, colour, size or product number differs.
  - `operability-safety/agent-ua-content-divergence-diff`: a page that picks its JSON-LD at random for every client is no longer reported as different for AI crawlers.

## 13.1.11

### Patch Changes

- 892b9f0: The about-page check follows redirects when it retries a path that did not answer the first time. A site whose bare domain redirects to `www` is no longer reported as having no about page after one timed-out request.

## 13.1.10

### Patch Changes

- 25282f0: `agentic-commerce/buyable-variant-resolution` no longer takes other controls for a choice of product variants. Country, delivery area, quantity, size chart, sort and page menu dropdowns, paid extras such as gift boxes and care plans, and the options of recommended products, cart lines and samples do not count. Such pages reported a missing variant that did not exist. A dropdown's translated prompt, such as "Seleziona taglia", is no longer counted as a variant.

  `content-extraction/fake-headings` no longer flags bullets, reading times, eyebrows, counters and the subheading under a title, or bold words inside a line of text.

## 13.1.9

### Patch Changes

- 102c20c: Remove false findings from three checks that fail on many sites. No id, grade or weight changes. Scores of affected sites rise.

  - `agentic-commerce/offer-truth-consistency` no longer reads a size label, a restock form, a script or a hidden element as "sold out", and makes no stock claim when the page shows both states. A buy button that waits for a size is not a contradiction. "€ 1.299" is read as 1299, `$` is accepted for more dollar and peso currencies, and `priceSpecification` and price ranges count as declared prices. A shipping threshold is not taken for the product's price, and an offer stays valid through the last day it names.
  - `answer-readiness/extractor-survival-recall` no longer counts the site menu, the site footer, dialogs, link lists or inline style code as facts of the page.
  - `content-extraction/aside-element` no longer asks for `<aside>` on empty blocks, dialogs, or blocks named as part of the site header or footer.

- c70292d: Remove three false findings a live scan exposed.

  - `answer-readiness/site-wide-passage-uniqueness-ratio` no longer calls pages near-duplicates because they share a footer or a sidebar list. Article extraction can return only that shared block on a listing page. When differently named pages share a block that is under half of each page, they are now compared on their main content. Scores of affected sites rise.
  - `agentic-commerce/acp-policy-link-surface` no longer reports a policy link as a missing page when a bot challenge answered in its place. The link counts as not assessed.
  - `operability-safety/agent-ua-content-divergence-diff` no longer fails one crawler on a page that alternates between two JSON-LD copies, once another crawler is seen getting both.

## 13.1.8

### Patch Changes

- 64ac750: Remove four false findings a live scan exposed.

  - A bot challenge served with HTTP 200 on an inner page is no longer graded as the site's content. The page counts as unread. Before, it could fail checks such as duplicate titles and a missing `lang` attribute.
  - `operability-safety/agent-ua-content-divergence-diff` no longer reports an error answer, such as a gateway's 503 page, as different content for a crawler. The status is listed in the result. Instruction-shaped text in such an answer still fails.
  - `agentic-commerce/offer-truth-consistency` no longer reports several offers inside one product, such as its sizes, as conflicting descriptions. Entries that name different SKUs, spell one price or availability in two ways, or give a price range are not conflicts either. Two entries for one item that share no offer, and one SKU offered at two prices, still fail.
  - `machine-discovery/sitemap-lastmod` is not applicable when at least half of the sitemap files gave no usable answer and the rest has too few dates. Before, one small file could decide the verdict for the whole sitemap. A missing or malformed child sitemap does not change the verdict.

## 13.1.7

### Patch Changes

- 96174f1: Read compressed responses, and stop blaming crawlers for JSON-LD that changes by itself.

  - A server that compresses a page without being asked is now read correctly. The scanner took the compressed bytes for text, so every check that reads such a page judged noise. Gzip, deflate, Brotli and Zstandard are decoded, up to the same size limit as before.
  - `operability-safety/agent-ua-content-divergence-diff` asks again before it reports a JSON-LD difference. A session id in the markup or a cache refresh between two requests no longer fails. A list picked at random on each request fails less often, but still can. A difference that holds, and any instruction-shaped text shown only to a crawler, still fails. Only on a page where a difference was seen, this costs up to one extra request per crawler plus two.

## 13.1.6

### Patch Changes

- 039fd58: Five false findings from a large live scan are gone.

  - `machine-discovery/root-text-file-resolution-integrity`: a bot challenge, or a redirect status with no target, no longer counts as the site's answer for a missing file or for robots.txt.
  - `machine-discovery/sitemap-lastmod-verifiability`: a date without a time is future-dated only when that day has begun in no time zone.
  - `operability-safety/unicode-covert-channel-scan`: a closing bidi control with nothing to close no longer fails, and an unclosed one can no longer be offset by a stray closer.
  - `operability-safety/agent-ua-content-divergence-diff`: a JSON-LD difference is no longer blamed on AI crawlers when the control User-Agent got the same JSON-LD.
  - `agentic-commerce/agent-ua-commerce-parity`: terms and privacy links on another company's domain are no longer probed.

## 13.1.5

### Patch Changes

- 2da27ab: The bundled HTML parser now uses domutils 4.1.2. Earlier packages shipped domutils 3.2.2, which has six published advisories: deeply nested or very wide HTML could overflow the call stack or take quadratic time to process. Core already refuses pages nested deeper than its analysis limit, which reduces the exposure.

## 13.1.4

### Patch Changes

- 9993630: `agent-ua-commerce-parity` no longer fails a site because robots.txt keeps shopping agents out of the cart. The rule is named in the message and not scored. A rule that covers a product page still fails.
- 9993630: A Shopify store that kept an old Salesforce Commerce Cloud asset URL in its content is identified as Shopify again.
- 9993630: Findings that the scan could not prove are gone:

  - `sitemap-exists` no longer reports a missing sitemap when the declared file answered with a refusal, a rate limit or an unfinished redirect.
  - `root-text-file-resolution-integrity` no longer fails when a probe got a 405, 429 or 503.
  - `cart-handoff-reachability` asks the site's own host before it reports a missing cart, when a linked store on another host answered and has none.
  - `ucp-profile` and `a2a-agent-card` no longer fail when the site answers every `/.well-known/` path with the same text.

## 13.1.3

### Patch Changes

- f29bbee: `agentic-commerce/cart-handoff-reachability` no longer reports that a store has no cart when robots.txt disallows the cart path, which the scanner then never requests. The result is not applicable. A Salesforce Commerce Cloud store that kept an old Magento asset URL is no longer identified as Magento.
- f29bbee: Remove false findings found in a 684-site run.

  - When a bare domain redirects every path to the homepage of another host, the scan now reads `robots.txt`, the sitemap and the other root files from the host that serves the site. It read that homepage as each of those files before, and reported a malformed sitemap.
  - `operability-safety/invisible-instruction-scan` and `operability-safety/aria-layer-injection-scan` no longer read shop text such as "we'll send you an email", "User: Sign In" or "we always recommend" as an instruction to an AI. A sentence in a hidden input no longer fails on its own.
  - `content-extraction/css-hidden-ghost-content` ignores a rule that hides the whole page until a script loads.
  - `agentic-commerce/cart-handoff-reachability` asks the host that runs the store for its cart, and does not judge a cart that rate limits the scanner.
  - `access-crawl-control/web-bot-auth-request-tolerance` does not judge a rate-limited signed request.
  - `agent-interfaces/ai-catalog-urls` and `machine-discovery/no-broken-ai-endpoints` count HTTP 406 as a live endpoint.
  - `machine-discovery/sitemap-exists` does not call a bot wall a malformed sitemap.
  - `content-extraction/markdown-alternate` does not take an HTML page with a preamble for a mistyped Markdown file.
  - An old Shopify asset URL no longer identifies a Salesforce Commerce Cloud store as Shopify.

## 13.1.2

### Patch Changes

- 5ec3ce8: Correct false findings that a 684-site run exposed. No grade, tier or weight changes. Some scores move because these verdicts were wrong before.

  A request the scan never sent is no longer a finding. After a site answers HTTP 403, 429 or repeated 503, the scan stops sending requests to it. These audits read the missing answer as a defect, and now report not applicable or leave the item out:

  - `agentic-commerce/cart-handoff-reachability` reported that the store has no cart. A timeout or a connection error is now unassessed too.
  - `access-crawl-control/ai-crawler-edge-parity` reported that the edge treats the crawler differently.
  - `agent-interfaces/mcp-version-downgrade` and `agent-interfaces/openapi-servers` reported "HTTP 0". `agent-interfaces/mcp-origin-validation-cors` passed without an answer.
  - `agent-interfaces/mcp-endpoint`, `agent-interfaces/mcp-modern-era-reachability`, `agent-interfaces/ai-catalog-urls` and `machine-discovery/no-broken-ai-endpoints` counted it as unreachable or broken.
  - `agent-interfaces/mcp-oauth-discovery-chain`, `machine-discovery/feed-entry-identity-and-canonical-integrity`, `access-crawl-control/rsl-licensing-terms-conformance`, `machine-discovery/websub-hub-advertisement` and `operability-safety/change-password-url` reported the unread document as missing, broken or unreachable.

  Detection fixes:

  - `operability-safety/native-control-substitution` no longer counts navigation menus, image carousels, quantity steppers, link lists, product cards or classes such as `selected` as replaced form controls.
  - `operability-safety/duplicate-id` fails a text reference only when it provably reads the wrong duplicate.
  - `content-extraction/css-hidden-ghost-content` warns instead of failing when hidden text is over 1,000 tokens but at most 15% of the page text.
  - `machine-discovery/no-broken-links` and `machine-discovery/no-broken-ai-endpoints` no longer call a 401, 403 or 429 to the scanner a broken link.

## 13.1.1

### Patch Changes

- 0e31568: Correct the verdicts of four audits where they disagreed with the evidence. Ids, grades, tiers and weights do not change; some scores move.

  - `operability-safety/duplicate-id` can now fail. It fails when a repeated id gives a control a wrong or missing name: a name reference whose duplicates hold different text, or a `<label for>` that leaves a second field unnamed. One clean page no longer hides the defect. Repeats that change no name still do not fail.
  - `operability-safety/native-control-substitution` no longer counts a `role="menu"` of links or commands as a replaced `<select>`, and no longer asks a standalone listbox or a menu of choices for `aria-expanded`.
  - `machine-discovery/conditional-request-support` warns, instead of failing, when a discovery file sends neither `ETag` nor `Last-Modified`. A validator that does not work still fails. Its failure title is now "Discovery surfaces answer conditional requests incorrectly".
  - `content-extraction/css-hidden-ghost-content` no longer counts `<template>` contents as hidden text, and no longer fails on a hidden label under 120 characters that repeats visible text.

## 13.1.0

### Minor Changes

- 7c1fb68: Count documented search-engine consumers toward an audit's grade. A Google Search or Bing page that documents reading a signal now counts, the same as an AI vendor's page, because AI Overviews, AI Mode and Copilot draw on those indexes. The rule is written into `docs/evidence/policy.md`. Social link-preview crawlers alone still do not count, and a signal an engine retired or documents ignoring stays where it is.

  Every grade C and D audit whose dossier cites a search engine was re-read under the rule. Two move from informative to scored, so overall and category scores move for sites they judge:

  - `answer-readiness/unique-meta` moves from grade C (informative, weight 0) to grade A (scored, weight 1.0). Google asks for distinct `<title>` text on each page and builds title links from it. Two indexable pages that share a title and description now lower the Answer Readiness and overall score. Pages marked `noindex` for Google are no longer compared.
  - `access-crawl-control/crawl-delay` moves from grade C (informative, weight 0) to grade B (scored, weight 0.6). Bing documents that Bingbot reads Crawl-delay and that crawling fewer pages may mean less content indexed, and recommends no value above 10. A Crawl-delay above 10 seconds in the wildcard, `bingbot` or `msnbot` group now lowers the score. A delay addressed only to other crawlers is no longer judged.

  The other 58 audits hold their grades: no Google or Bing page documents reading the exact signal they test. Their dossiers now say so.

### Patch Changes

- 7c1fb68: Fix false findings in three grade-A audits. Their ids, grades and weights do not change.

  - `machine-discovery/sitemap-exists`: a missing sitemap now fails at `high` priority instead of `critical`, because Google says a small, well-linked site may not need one. When every sitemap location answers a server error or no response, the audit is not applicable instead of reporting no sitemap. The failure text says a sitemap submitted only in Search Console or Bing Webmaster Tools is invisible to the scan.
  - `answer-readiness/text-fragment-addressability`: an answer split across blocks is now addressed as a `start,end` range, which the spec allows, instead of failing. A repeated answer with no surrounding context passes, because the browser scrolls to the first match. Soft hyphens, zero-width characters and curly quotes no longer warn: Chromium's matcher handles all three. `Document-Policy: force-load-at-top` warns instead of failing. Text inside `<style>`, `<script>`, `<noscript>` and `<template>` is no longer taken as an answer span, so CSS-in-JS style tags no longer produce a false failure.
  - `answer-readiness/core-open-graph`: the guidance names what Google Search reads (`og:title`, `og:site_name`, `og:image`) and no longer claims the tags carry into AI Overviews source cards.

## 13.0.1

### Patch Changes

- 051bd10: - `machine-discovery/three-way-freshness-lag` now counts a sitemap URL as noindex when its robots meta writes `content` before `name`. It used to read such a page as indexable.
  - `access-crawl-control/ai-content-declaration`: the sample now writes `Content-Usage: train-ai=n`, the AIPREF vocabulary key, instead of `ai-train=n`, the Content Signals key.
  - `machine-discovery/rss-feed`: the guidance no longer names agents that no source documents as reading feeds.

## 13.0.0

### Major Changes

- 264ae4e: Re-grade 27 audits against the sources their dossiers cite. The deciding sources were fetched live on 2026-12-26. A grade is the strongest consumer path a source proves, so most moves are down. Verdicts do not change. Weights and tiers do, so overall and category scores move for most sites.

  Graded C and moved from scored to informative. They no longer affect the score:

  - `access-crawl-control/meta-external-fetcher` (A). Meta says its fetcher may ignore robots.txt, so the directive cannot carry a pass or a fail. The audit now carries an `unconsumed` notice.
  - `access-crawl-control/sensitive-paths` (A). No source documents a cost to the site.
  - `access-crawl-control/bot-content-delta-declared` (A). The only consumer source is about Googlebot and paywalls.
  - `access-crawl-control/aipref-content-usage-declaration-validity` (B). No crawler documents reading `Content-Usage`. The no-training signal Anthropic honours is a robots.txt group from a separate draft.
  - `machine-discovery/no-broken-ai-endpoints` (A).
  - `machine-discovery/three-way-freshness-lag` (B). Nothing sources its seven-day window.
  - `content-extraction/sequential-headings` (B).
  - `content-extraction/content-depth` (B).
  - `content-extraction/svg-bloat` (B).
  - `content-extraction/hydration-payload-share` (A).
  - `content-extraction/preamble-tax` (B).
  - `agentic-commerce/acp-policy-link-surface` (A). OpenAI's checkout spec URL now redirects to a page that does not mention ACP.
  - `operability-safety/form-error-messages` (A).
  - `operability-safety/autocomplete` (A).
  - `operability-safety/organization-identifier-registry-resolution` (B).
  - `operability-safety/third-party-dom-write-blast-radius` (B).
  - `operability-safety/reflected-parameter-injection-canary` (B). Its default priority drops from critical to medium.
  - `answer-readiness/chunk-boundary-referent-integrity` (B). Anthropic's contextual retrieval study proves the mechanism, not the publisher-side lever: no source documents an AI search consumer splitting pages at headings.
  - `operability-safety/stateful-control-introspectability` (B). WebSP-Eval shows toggles are hard for agents but does not isolate ARIA state attributes from class-only state.

  Graded A to B. They stay scored, at weight 0.6 instead of 1.0:

  - `machine-discovery/no-broken-links`
  - `machine-discovery/in-content-links`
  - `agent-interfaces/openapi-description-quality`
  - `agentic-commerce/product-transaction-certainty`
  - `operability-safety/aria-relationships`

  Graded B to C, already informative, so their weight stays 0:

  - `agent-interfaces/openapi-exists`
  - `answer-readiness/last-modified-schema`
  - `answer-readiness/publication-date`

  Descriptions, guidance and messages of the informative audits above, and of `machine-discovery/sitemap-exists`, now state only what the audit measures and what its sources document. `acp-policy-link-surface` no longer says a catalogue is excluded from Instant Checkout, and `sitemap-exists` names Bing and Google rather than Perplexity and ChatGPT as sitemap readers.

  Dossiers no longer cite sources unrelated to the audit, such as MCP and Playwright pages on text-chunking and consent audits. The sources those dossiers rely on are cited instead.

### Patch Changes

- 197396e: Scans run Readability once per page instead of once per audit. Six audits extract each sampled page with JSDOM and Readability, and the costliest of them now reuse the first result. On the contract fixture the six audits drop from 11.3 s to 4.7 s together. The cache holds at most 64 documents and about 64 MB, oldest first.

## 12.2.0

### Minor Changes

- d14ad8a: `content-extraction/css-hidden-ghost-content` no longer counts responsive content as hidden. The audit now resolves `display` at six reference widths, from 375 to 1920 pixels, with `!important`, cascade layers, selector specificity and source order, and evaluates width media queries. Text a media query shows at any of those widths is something a human reads, so it no longer counts. Examples are Bootstrap's `d-none d-md-block` and Tailwind's `hidden 2xl:block`. Mobile-only content still counts when it repeats text that desktop already shows, such as a second copy of the navigation, and each hidden text is counted once. An inline `display` now beats a stylesheet rule. Sites built on responsive utility classes see fewer findings.

  The shared stylesheet scanner now reads rules inside `@layer` blocks, and no longer folds an `@import`, `@charset` or `@layer` statement into the next rule's selector. That changes what `css-hidden-ghost-content`, `operability-safety/invisible-instruction-scan`, `operability-safety/ghost-clickable-element-ratio`, `operability-safety/hover-only-content-and-navigation` and `operability-safety/stateful-control-introspectability` read on sites that use them. The exported `CssRule` type gains an optional `atRules` field listing every enclosing at-rule.

- da4bc80: Thirty-nine audits now give verdicts that match their own evidence dossiers. No id, tier, grade or weight changes. Some sites' scores move because these verdicts were wrong before.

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

### Patch Changes

- ba4d680: Four audits no longer end in an audit error on hostile input. Each now returns a verdict.

  - `access-crawl-control/sensitive-paths` reads a link with a malformed percent escape, such as `/%E0%A4/`, as its raw segment.
  - `access-crawl-control/machine-actionable-402-paid-access` skips an RSL `<content url>` that is not a valid URL.
  - `operability-safety/organization-identifier-registry-resolution` treats a null entry in a GLEIF answer as no record.
  - `operability-safety/reflected-parameter-injection-canary` counts a probe response past the DOM work limits as unmeasured.

- 7b420d4: User-Agent parity probes send the current strings. The browser baseline now sends Chrome/159, the current Stable channel, instead of Chrome/155. PerplexityBot and Perplexity-User probes send the strings Perplexity now documents, `Mozilla/5.0 (compatible; PerplexityBot/1.0; +https://perplexity.ai/perplexitybot)` and the matching Perplexity-User form, and the registry points at Perplexity's current IP lists on perplexity.ai. A site whose firewall matches only the old strings may get a different verdict.
- 7b420d4: Every MCP probe now sends the `Mcp-Method` header that the 2026-07-28 Streamable HTTP transport requires on each request. A server that enforces the header used to answer the probes with HTTP 400, and the MCP audits read that as an unusable or legacy endpoint, or as a server with no tools.

## 12.1.1

### Patch Changes

- 1d9e442: The bundled HTML parser now uses parse5 8.1.1. Earlier packages shipped parse5 7.3.0, which is affected by GHSA-wp8c-jm64-5g84: crafted HTML with mismatched surrogate pairs could stall parsing. A scan reads HTML from the scanned site, so this reached the scanner.

## 12.1.0

### Patch Changes

- b785191: An audit result whose text quotes a very long value from the scanned site is now shortened instead of failing as an audit error. Every result's message, explanation, expected, found, remediation and display value is cut to the report schema's limit, marked "... (truncated)". `operability-safety/trust-txt-reciprocity-coherence` also cuts its quoted observation to 1000 characters; a live scan hit a trust.txt association value long enough to break the result.

## 12.0.0

### Major Changes

- 5bcff8a: Boilerplate tax across the crawl changes from grade B scored to grade C informative with zero weight. Reports retain the audit ID and the distinct-token and repetition measurements.
- 5bcff8a: Checkout-eligible offer field mapping is now titled Product page offer field mapping and has zero scoring weight. It reports observed Product fields and leaves submitted feed rows, seller and market settings, and checkout eligibility unverified.
- 5bcff8a: The Product pages carry the fields an agent-commerce feed needs audit is now titled Product landing-page feed fields. It is grade C and informative with zero weight. Reports identify observed page-field issues, disclose unread sample URLs and unavailable price comparisons, and mark submitted feed data, targeting and eligibility as unverified. Price comparisons use readable product-region text in the structured price's currency.
- 5bcff8a: Dates on article pages now accepts either a publication date or a modification date. It checks calendar validity and looks for publication or update labels on visible dates. A plausible byline date without an identifiable purpose is unscored. Publication date visible and Last modified date in schema report distinct date evidence with zero scoring weight. Article schema checks the recommended headline and author fields independently of dates.

### Patch Changes

- 5bcff8a: Review signals now score structured reviews and ratings. An editorial quotation can still support the trust audit's citation factor, and it no longer hides a review-widget warning. Trust signals now ignore empty citations and hidden evidence.
- 5bcff8a: Landed-cost and returns now checks published shipping or return policy markup on sampled product offers. It skips offers with neither artifact, accepts return country arrays, and uses the sampled merchant's standard policy when an offer has no override.
- 5bcff8a: The local business audit recognizes Schema.org subtypes such as Restaurant, DaySpa and Store. Guidance now describes the documented Google Search and Maps use of the markup.
- 5bcff8a: The Pages are covered by a discovery index audit is now titled Scanned pages are listed in the sitemap. Its score uses XML sitemap entries, including child sitemaps. URL matching preserves nondefault ports and query parameters that can identify distinct pages. Coverage is not applicable when no entries are available to measure.
- 5bcff8a: JSON-LD present is now titled Structured data present. It accepts Microdata and RDFa alongside JSON-LD, and leaves malformed scripts to Schema validation. Schema validation skips pages with no JSON-LD to check and still diagnoses malformed scripts. Product identifiers and Advanced product details skip absent Product markup. Offer schema skips pages with neither Product nor Offer markup. Product transactional certainty skips products with no declared Offer. Optional product identifiers only receive a finding when declared without a usable value. The report preserves other usable identifiers alongside the finding.

## 11.1.0

### Minor Changes

- 0dba03c: Automatic homepage sampling can recognize product links outside the usual URL patterns. Existing pattern matches take priority, and the scanner still tries at most one candidate for each page type. A newly sampled page can change coverage and findings. Set `pages: []` in the scan configuration to disable automatic sampling.
- 009534e: Show readiness dimensions without measurements as not assessed in HTML reports and generated summaries. Preserve measured zeroes, label partial results as sample only when the overall score is unavailable, and show the recorded reason in the website report viewer. Core exposes `readinessVitalsForDisplay` for consumers that need to distinguish unavailable dimensions from measured scores.

### Patch Changes

- 009534e: Identify malformed JSON-LD scripts by page URL and script position. Schema validation now fails when a malformed script appears beside readable ones, and the presence check directs developers to repair unreadable scripts when no readable block was found. JSON-LD presence guidance now describes documented consumers and their use of structured data.
- 009534e: Verify product fields for readable products declared through either target or page options. The first matching page declaration wins, and an explicit target type takes precedence.
- 009534e: Resolve internal anchor URLs against the document base before checking their origin, scope and robots permissions. Automatic page sampling and broken-link probes now use the same resolution as page classification.
- 009534e: Restrict Speakable coverage to articles with English language and news type evidence, consistent with the documented consumer scope. General guides and pages without confirmed eligibility no longer lose points.

## 11.0.0

### Major Changes

- ec1b516: Make token ratio and extraction determinism advisory measurements. Their previous thresholds no longer affect readiness scores. The findings still show token counts, extractor overlap, and missing extraction output.

  Return not applicable when sampled pages provide no review evidence, no readable FAQ signal, or confirmed absence of the optional AI catalog. Preserve findings for observed review UI and broken advertised catalog files. Report unread manifest probes separately from confirmed absence.

### Minor Changes

- ec1b516: Check robots.txt permissions before probing sampled internal links and following their redirects. Report excluded candidates separately. Only eligible links consume sample slots. Unresolved probes still count as incomplete coverage. Fetcher callers can supply an optional `allowRedirect` predicate to restrict each redirect target.

### Patch Changes

- ec1b516: Sample up to one product, category and article on readable homepages. Use same-origin links and already-read flat sitemaps within the scanner's robots rules and budget. Keep declared page scope and the scoring rules for detected findings.
- ec1b516: Ship the HTML selector engine with the patched css-what parser so installed packages use the same implementation as local scans. Update the DOM and HTTP dependencies. Refresh MCP dependency resolutions for cross-spawn, Hono and its Node adapter.
- ec1b516: Skip the blanket crawler block check when robots.txt cannot be assessed. A failed read no longer produces a warning to create a file. Findings now describe access to the root for crawlers using the wildcard group.

## 10.10.0

### Minor Changes

- f5eca71: Add compact and portable scan reports via `toPortableReport`, `hydratePortableReport`, and the CLI `--output portable` format.

  - Save the complete report as standard gzip-compressed JSON (`.json.gz`), preserving recorded scores, audit metadata and findings.
  - Validate the report and enforce compressed and expanded size limits when reading it.
  - Open gzip reports locally in the website's report inspector.

## 10.9.1

### Patch Changes

- fab98df: Recognize inline `document.modelContext` tool descriptors and the documented legacy `navigator.modelContext` forms. Parse JavaScript without executing it so comments, examples, nested properties and script data blocks cannot supply tool names. The audit remains experimental and non-scoring.
- f584986: Index simple cursor-pointer classes once per page in the ghost-clickable and stateful-control audits. Preserve element-relative matching for complex selectors.

  Use per-run ID and explicit-label indexes in accessibility checks. Preserve label order and selector behavior for unusual IDs. Rebuild indexes when a rule is rerun against an edited DOM.

  Index explicit form labels in form extraction and form actionability. Keep the first label for the audit and reuse combined label text for repeated field IDs during extraction.

- 8892383: Use the same DOM element implementation for bounded HTML parsing and Cheerio lookups. The parser and audit helpers now agree on the element and node types they exchange.

## 10.9.0

### Minor Changes

- 13e0ac7: Reports of a homepage fetch held back by the request scheduler now name the
  triggering response when it is known. Scheduler state and fetch results carry
  optional stop details. The diagnostic includes the responding host and a
  public endpoint label, omitting arbitrary paths, credentials, query strings
  and fragments.

### Patch Changes

- d769985: Correct extraction determinism verdicts when the density extractor falls back to the body on pages with inline scripts or other chrome. Report when an extractor produced no comparable words, and decline to score agreement when all outputs lack words.
- 31d54f4: Recognize product listings when a grid wraps several independent cards in one row. Keep card purchase controls separate from the page's own controls and exclude navigation and recommendation panels from the new grid detection.

## 10.8.0

### Minor Changes

- 831bf55: `answer-readiness/extractor-survival-recall` judges Readability losses more fairly. A span Readability's clean-up removed from inside the article it kept is now named as such, with a fix that asks for prose, instead of being reported as outside the article. Structured-data strings the page's JSON-LD still carries are listed but no longer count toward recall. When only Readability loses facts and the aggressive extractor keeps at least 90%, the result is capped at a warning.

## 10.7.0

### Minor Changes

- 82c628d: Release ready redirect leases after draining the response, before DNS safety validation. Keep all redirect safety checks and stop expired logical requests before another admission or transport call. Completed redirect hops no longer acquire timeout labels from later DNS waits.

  `RequestAbortSource` gains `response-limit` for a body stopped at the response-size limit. Request diagnostics keep the first observed abort source, keep the first native error code when an outer wrapper supplies none, and report timing and protocol as unknown when Undici resends the same request after REFUSED_STREAM or GOAWAY.

### Patch Changes

- 179ceaa: Extractor survival recall now reports lost spans grouped by place and cause, one line each, instead of one run-on line of CSS ancestor chains. Each line names the section (its id or heading), the element that deleted the spans (such as a `<button>`, which Readability removes with its contents), and quotes one example with block boundaries kept. The fix text is built from the causes found. The guidance example is marked as an example. Status and recall are unchanged.

## 10.6.0

### Minor Changes

- 57b22e7: Add opt-in `autoThrottle` to `createRequestScheduler`. A responsive host may take up to `maxPerHost` requests at once: the limit grows by one after a full window of healthy answers and halves on a 5xx, a request without an answer, or an answer whose headers came later than `slowMs`. Reading the body does not count as slowness. A request its caller aborted before any answer is not judged; one that got an answer is judged by it. The release function a scheduler returns now takes an optional `RequestOutcome` (status, header time, abort), so each request is judged by its own answer, and fields it leaves out keep what `observe` recorded; `RequestOutcome` and `RequestRelease` are exported. Off by default, so a scheduler without it still sends one request per host. `RequestQueueSnapshot` gains `activeRequests` and `hostLimit`, and `AutoThrottleOptions` is exported.
- 57b22e7: Add opt-in exact-origin transport admission and optional per-hop request diagnostics. Keep origin waiting outside global, host and owner permits, preserve unknown and zero stream capacity, and expose live origin bounds alongside host queues. An owner's request held by a full origin no longer holds back its requests to another origin of the host, and idle origins at the default capacity are forgotten. Diagnostics listeners attach on first use, not at import, and cached origin evidence is reused only by scans with the same diagnostics and scheduler settings. Ready scans now complete the primary HTTP redirect chain and origin homepage before optional root probes. Legacy ordering, HTTP timing and replay remain compatible.
- 57b22e7: Add opt-in ready-host request admission with atomic global, per-fetcher and host limits. Expose separate queue-wait diagnostics while preserving HTTP timing, refusal policy and legacy fetcher admission. Queue-wait fields appear only on a fetcher with a scheduler. A stopped host rejects ready waiters at once; a plain `acquire` waiter still learns of the stop once the host's requests in flight end.

### Patch Changes

- add6101: Reduce heap held by one scan. Parsed HTML trees now store flat text and attribute strings instead of one rope piece per character, and crawler-UA response bodies in the per-scan probe cache stay compressed until an audit reads them. A 4 MB storefront homepage dropped from 480 MB to 195 MB of peak live heap with the same score.

## 10.5.3

### Patch Changes

- dc3cd64: `answer-readiness/author-page` no longer fails an author link whose probe got no HTTP response. A request the scheduler held back after the site paused the scan, a timeout or a transport failure now returns not applicable, naming the author link and the cause. An author link that answers with any HTTP status, a 404 included, is still judged.

  The shared author-URL probe now keeps the error text of a fetch that throws. `answer-readiness/author-page` and `answer-readiness/about-credentials` name that failure as the cause, instead of a URL safety refusal.

- bdad5d7: Read hostile page content in linear time. Five patterns could backtrack for
  seconds on crafted input: the llms.txt link reader, the HTML tag and title
  readers in bot-wall detection, the CSS comment stripper, the root-file HTML
  sniffer and the URL fragment trim. Each now scans once.

  Two of the rewrites also correct a reading:

  - An llms.txt bullet that ended in a bare URL took the next bullet as its
    description, so that next link was lost. Each bullet now stands alone.
  - An inline llms.txt link followed by `:` and a line break took the next line
    as its description. A description now stays on the link's line.
  - A CSS comment that never closes now runs to the end of the sheet, as
    browsers read it. Rules after it were scanned before.

  `table-markdown-round-trip-loss` escapes backslashes as well as pipes when it
  writes a table as Markdown.

## 10.5.2

### Patch Changes

- cf0ee70: Raise minimum runtime dependency versions: `undici` ^8.12.3 and `gpt-tokenizer` ^4.1.0 in core, `@modelcontextprotocol/sdk` ^1.32.2 in mcp. The workspace also pins the transitive `undici` 7.x (via cheerio) to 7.30.1 and `fast-uri` (via ajv) to 3.1.9, which clears seven advisories (GHSA-xjj6-f33q-929c, GHSA-4qv8-2p9j-2685, GHSA-f72v-6w45-q472, GHSA-w74x-v6f9-j3xg, GHSA-wjr9-j795-jxcr, GHSA-xhq7-xmqj-769h, GHSA-333x-w4r6-6crp) in development and CI installs. Installs of the published packages already resolve those patched versions through the existing semver ranges.

## 10.5.1

### Patch Changes

- 1a3609c: Stop five more audits from treating a request with no HTTP response as a missing file or a site defect. A request the scheduler held back, a timeout or a transport failure is now reported as not assessed, with its cause:

  - `answer-readiness/about-credentials` reuses the root phase's answers for the about-page paths and returns not applicable, instead of fail, when a path was never answered.
  - `machine-discovery/rss-feed` no longer says "nothing at the common paths" for paths it never read, and no longer fails an advertised feed that got no response.
  - `machine-discovery/conditional-request-support` no longer reads an unanswered conditional request as "answered with 200 rather than 304", and no longer says there is no robots.txt, sitemap or feed when those surfaces were simply not read.
  - `machine-discovery/agent-commerce-feed-parity` no longer says the sitemap sample holds no product page when the sample was not read.
  - `agent-interfaces/ai-catalog-exists` returns not applicable, instead of fail with "HTTP 0", when a well-known path got no response.

## 10.5.0

### Minor Changes

- 3feab9c: Report a request-scheduler stop during a scan. When a site answers HTTP 429, a 403 to the scanner, or two 503s in a row, the scanner stops sending it requests. The report now states this under `conditions.requestStop`: `stopped`, `reason`, `unsentCount`, `affectedAuditCount` and `affectedMass`. Each affected audit lists the held-back URLs under `coverage.unsentUrls`. The Markdown and HTML reports print one line when the stop cost requests. The score does not change.

  `HostStopReason` now lives with the report contracts and is still exported from the package root.

### Patch Changes

- 69b3516: Return an unverified, not-applicable root-text resolution result when HTTP evidence is incomplete instead of treating status zero or failed requests as site defects. Keep failures supported by received HTTP responses and prevent incomplete probe sets from passing.
- 69b3516: Share equivalent crawler responses between UA parity checks and raw UA readers so overlapping checks do not repeat the same request. Preserve per-scan isolation and DOM-limit handling.
- 69b3516: Stop reading probes with no HTTP response as site defects. A request the scheduler held back after a site paused the scan, a timeout or a transport failure is now reported as not assessed, with its cause, instead of "HTTP 0":

  - `agentic-commerce/acp-policy-link-surface` no longer fails a policy link it never reached, and no longer claims checkout exclusion without a response from a hard-gate link.
  - `agentic-commerce/agent-ua-commerce-parity` no longer warns that an agent "gets HTTP 0 where a browser got 200". A redirect loop still warns.
  - `access-crawl-control/web-bot-auth-request-tolerance` returns not applicable when the signed request gets no response, instead of failing.
  - `machine-discovery/sitemap-lastmod-verifiability` no longer counts unread sample pages, or pages that answered a non-200 status, as pages that publish no modification time.

  Confirmed 404s, soft 404s, stub pages and pages without the expected content are still judged.

## 10.4.1

### Patch Changes

- 9b666d8: Correct broken-link verdicts when probes have no HTTP response. Reuse identical stylesheet responses within a scan while retaining page cascade order. Stop redirect chains when a URL, effective method and cookie state repeat.

  Count confirmed redirect loops and redirect chains that reach the 20-hop limit as broken navigation in `machine-discovery/no-broken-links`; a chain at the limit previously passed. Keep capture and replay timing identical when a capture callback takes time.

## 10.4.0

### Minor Changes

- b7388ad: Add an unscored Content Signals audit with bot/path scope, syntax diagnostics, and optional policy guidance. Preserve valid neighbors and separate use preferences from access rules. Do not require AIPREF adoption beside Content Signals.

  Show evidence-backed optional informative guidance in HTML and Markdown without changing scores, totals, or top fixes.

  Teach the companion skill to explain Content Signals choices, propose scoped edits, and distinguish local changes from deployed policy verification.

  Improve HTML report filter counts, empty states, keyboard focus, and expand controls. Confirm copy success before showing feedback, report failed copies, and clean up clipboard fallbacks.

  Replace the HTML page-scope debug block with a plain summary and an explicit coverage limit. Keep raw fetch and per-check scope evidence under collapsed technical details.

### Patch Changes

- 19cd6aa: Bot-wall detection no longer reports a dropped connection when the request scheduler held the homepage back. When no vendor-specific diagnosis applies, a host stopped by a 403 on a root file now reports that file and status, for example `Target server rejected crawler with HTTP 403 on /robots.txt`. `ENETUNREACH` and `EHOSTUNREACH` are treated as network failures, not as a bot wall.

## 10.3.0

### Minor Changes

- 33f7e6e: Add a default request scheduler, a capture hook and replay mode.

  - `createRequestScheduler(options)` keeps one queue per host and stops a host on HTTP 429, on a 403 to the scanner's own User-Agent or the browser baseline, and on two 503s in a row. A `Retry-After` longer than `maxRetryAfterMs` stops the host instead of waiting. A request waiting out a cooldown waits again when a later response extends it. `exportState`, `importState` and `onChange` let a caller keep host stops and cooldowns across runs.
  - The fetcher now reports a 403 to the browser baseline User-Agent as the scanner's own (`ownAgent: true`). A scheduler stops such a host instead of continuing to request it.
  - `onExchange` on `createFetcher` and `runScan` records each request sent, redirect hops included, with the response bytes the fetcher read, partial bytes of a body that failed included. A scan that reuses cached origin evidence reports the exchanges behind it. An `onExchange` that throws leaves the result unchanged. The fetcher counts failed live deliveries in `summary().captureErrors`; the scan logs failed cached deliveries.
  - `createReplay(exchanges)` and the new `fetcher`, `lookup` and `now` scan options re-run a scan from its captures with no network access. A replay matches requests exactly, in the order the live scan started them; `misses()` and `ambiguous()` list what it could not answer or could answer two ways. Probe names and tokens now derive from `scanId`, and audit date comparisons, `scannedAt`, `durationMs` and the origin read time use the scan clock.
  - New exports: `createRequestScheduler`, `HostStoppedError`, `HostStopReason`, `schedulerHostKey`, `createReplay`, `withScanEnvironment`, `scanNow`, `buildOfflineContext`, `parsePageContext`, `pageRendersText`, `extractMicrodata`, `extractRdfa`, and the `Fetcher`, `FetcherSummary`, `HttpExchange`, `HostState` and related types.

### Patch Changes

- 33f7e6e: Preserve scan-level headers when using a supplied fetcher, including replay. Per-request headers keep case-insensitive precedence, and replay still requires an exact request match.

  Keep warm-cache scans running when the capture callback throws while receiving cached origin exchanges. Log the capture failure without changing the site's results.

## 10.2.0

### Patch Changes

- 4144a23: Close inline `<script>` and `<style>` blocks the way browsers do in the three places that read raw HTML as text. An end tag written with whitespace, a slash or attributes, such as `</style >`, `</style/>` or `</script x>`, no longer hides the page content that follows it. This affects bot-wall detection, the text-length check in `agentic-commerce/cart-handoff-reachability`, and the script and style token counts in `content-extraction/token-ratio`.
- 3fbf918: `agentic-commerce/ucp-profile-conformance` is now `notApplicable` instead of `warn` when a UCP profile names a protocol version the audit has no rules for, or names none. The warning blamed the site for the audit's own missing rules, and a missing version was already reported by `agentic-commerce/ucp-profile`. The audit is informative, so no score moves.

## 10.1.0

### Minor Changes

- cb638ba: Add an informative, version-aware UCP capability and payment-handler declaration check. It reads the existing public business-profile response without fetching merchant-supplied schemas or executing checkout requests. The new audit has weight 0.
- 4648663: Record the URL that answered a page request when redirects moved it to another page. `pageAttempts[].finalUrl` is new and optional; it is absent when the requested URL answered, or when only a trailing slash or fragment differs, and it never carries credentials. The page scope in terminal, HTML, Markdown and the website report viewer now reads `Fetch: https://example.com (redirected to https://www.example.com/) — read, HTTP 200`.
- fbc7535: Add an optional caller-provided request scheduler across scans and redirect hops. Hold the shared slot until the response body finishes. Exclude queue time from request timing while retaining it in the scan budget. Scheduler implementations define pacing and refusal policy outside the engine. Export the `RequestScheduler` type from the package entry.

  Fetch the scanned page immediately after robots.txt, before the other root-file probes, to obtain the main evidence earlier.

- 6a5d1ab: Add `getRegistrySummary()` and `CORE_VERSION`. The summary reports the installed core version, the number of audits and categories, the audit count per tier, the registry mass, and the same figures per category, all read from the registry the package runs. Use it instead of copying audit counts.
- 1dbf1e7: Validate nested payment constraint expressions in public UCP 2026-08-25 profiles. Preserve earlier versions' open constraint rules. Add `constraintValidationLimited` and `constraintValidationLimits` to conformance details and warn when local validation limits prevent a complete assessment. Keep provider configuration and live checkout outside this informative check.

### Patch Changes

- 45a1d88: Preserve page content after style end tags containing HTML whitespace, a slash or attributes, such as `</style >`, `</style/>` and `</style x>`. Accessibility and text extraction now read the following markup instead of losing it to a later style block.

  Stop canceled accessibility jobs before DOM construction. The HTTP scan passes its caller/budget signal and snapshot assessment passes its caller signal to the queue. Canceled waiters release their place and listeners, and the runner permits cancellation between pages. Synchronous analysis already in progress remains non-preemptible.

## 10.0.0

### Major Changes

- 80adba8: Correct the remaining five broad audit scopes using observed features across all page types.

  - `external-citations` and `unique-data` change from grade B/scored (weight 0.6 each) to grade C/informative (weight 0). Remove the unsupported two-link and three-number thresholds. Their titles become "External content links" and "Statistics in research context". They report observations and return not applicable when none exists; they do not judge authority, originality or AI answer quality.
  - `time-element` selects date-bearing content independently of time markup. Its title becomes "Machine-readable time markup". No dates returns not applicable; mixed page coverage warns. Machine-readable text can satisfy the convention when datetime is absent.
  - `comparison-tables` selects explicit comparison headings or captions rather than all pages or arbitrary tables. Ordinary prose returns not applicable; mixed comparison-page coverage warns.
  - `breadcrumb-schema` selects observed breadcrumb trails or existing markup instead of URL depth. Flat URLs can qualify; deep URLs without hierarchy return not applicable. Its grade A and weight 1 remain unchanged.

  `time-element`, `comparison-tables`, `external-citations` and `unique-data` ignore only site-level chrome: a header or footer inside an article, such as a post header carrying its date, counts as content. `unique-data` no longer counts bare durations such as "24 hours" as figures.

  Keep all audit IDs. Preserve the historical study evidence in the dossiers and document detector limits. Consumers must account for the two removed score contributions and revised verdict populations.

  Exclude page wrappers from breadcrumb trails and share-action URLs from external content links. Recognize punctuated comparison headings, US dates and abbreviated English months. Stop date checks once a page has qualifying time markup. Respect explicit sectioning ARIA roles when deciding whether headers and footers are site chrome. `unique-data` drops figures followed by offer words such as "100% satisfaction guaranteed" or "30% off". Breadcrumb detection assesses each labelled trail on its own steps, including a plain nav inside a labelled wrapper, and ignores state classes such as `breadcrumbs-disabled`. More share services are excluded from external content links. "VS Code", "Compare-at" price labels and a bare "Compare" heading no longer establish comparison intent, while "compares" and "compared" do. `comparison-tables` and `time-element` ignore headings and dates inside `aside` or `role="complementary"` regions, as the other rescoped audits already did. `time-element` also reads dates in headings, table cells, links and leaf `div` elements, and accepts an ISO date that runs into a time. `unique-data` accepts plural research words such as "studies" and "surveys". Breadcrumb trails are recognised in `section`, `p` and `span` wrappers, with an icon-only home link, and as one link followed by a text step such as "Home / Product".

- 80adba8: Move `structured-data/service-schema` from grade A/scored to grade C/informative (weight 0). The former Product/Offer evidence does not establish a Service consumer requirement. Existing markup selects the population on every page type; absent optional markup is not applicable. Preserve existing present-node coverage checks without claiming an agent benefit. A ProfessionalService node is asked for `name` only: it is a LocalBusiness subtype with no `provider` property.

### Patch Changes

- 80adba8: Apply the informative code-language check to code blocks on every page type. Return not applicable when no blocks exist. Require a complete, nonempty language-* class token. Keep grade C and weight 0. Clarify the supported annotation convention and remove unsupported claims about AI answer quality.

  Ignore hidden code elements. Count each `<pre>` once, by its first visible `<code>`, as Turndown does.

- 80adba8: Apply `answer-readiness/direct-definitions` to definitional content on every page type. Select pages through explicit `dfn` markup or definitional titles/headings, not a generic description list: product specification lists no longer create definition findings. Hidden headings, headings in site chrome or asides, and picture-quality phrases such as "high definition" do not establish intent. Keep grade C, informative display, weight 0, and the existing definition coverage verdicts. Mixed samples exclude unrelated and unread pages from the definition ratio.

  Exclude trailing display-quality adjectives and hi-definition headings from definitional intent. Respect headers inside explicit sectioning ARIA roles. "HD", "UHD" and "4K" next to "definition" also do not establish intent.

- 80adba8: Require primary product cards before pagination and filters can suggest a product category. Editorial indexes, such as a captured furniture-retailer blog index, no longer receive a category hint from generic navigation controls alone. On such a page `operability-safety/url-addressable-state-and-pagination-fallback` now reports not applicable instead of pass, because the page is no longer classified as a category. A client-rendered listing whose served HTML has an empty product grid container still receives the hint. The container must carry a whole `product-grid` or `product-list` class token, sit outside navigation, header and footer, and hold no links, so a mega menu or footer list with that name does not qualify.
- 80adba8: A hiding marker on `<html>` or `<body>` no longer hides the page from the visibility helpers. Themes serve `<body style="visibility: hidden">` and reveal it on load; Readability removes the hidden body and rebuilds it from its children, so the text still reaches that reader. Audits that read visible text, among them `time-element`, `breadcrumb-schema`, `external-citations`, `fake-headings`, `semantic-lists` and `extractor-survival-recall`, now report on such pages instead of returning not applicable. Visible text also keeps a space at block boundaries and line breaks, so words from adjacent cells, list items or lines no longer fuse.
- 80adba8: Assess supplementary-content markup across all page types. Ignore hidden blocks, existing site-level navigation/header/footer containers, primary main containers and ambiguous widget or callout names. Skip candidates that hold one purchase-control group, such as a product buy box named `sidebar`. Keep the existing grade, tier and weight. Clarify that extractors can remove unmarked blocks through heuristics; missing aside markup does not prove extraction failure.

  Keep repeated quick-add product rails eligible for supplementary markup. Distinguish exact checkout controls from newsletter prose. Assess blocks in article-scoped footers; skip blocks in any header, which holds introductory content such as a product promo badge. A buy box with a sale and original price, or with both add-to-cart and buy-it-now buttons, stays exempt. Apply the buy-box exemption only to `sidebar` names, so a sticky add-to-cart copy, an installment form or a second quantity field no longer turns a buy box into a rail. Skip badge classes such as `promo-tag` and blocks inside product cards. Skip announcement strips such as `promo-bar`, `promo-strip` and `newsletter-banner`, which are page banner content.

## 9.2.1

### Patch Changes

- bd056c3: Runtime dependency updates: `parse5-htmlparser2-tree-adapter` 8.0.1, `undici` 8.12.2, `zod` 4.6.7, `jsdom` 30.1.3 and `gpt-tokenizer` 4.0.3. The packages are now built with `tsup` 9 and `esbuild` 0.28.2. No audit verdict changes: the CommonJS and ESM bundles still agree on all 221 audits.

## 9.2.0

### Minor Changes

- 7c55327: Browser view: 14 more audits run on a supplied browser snapshot, 21 in all. Landmark, form and accessibility-tree checks whose dossier grade rests on a browser-agent tool now judge the DOM such an agent reads on gated and JS-rendered pages. The findings appear in `browserAssessment` only: informative, weight 0, no browser score. The crawler score, every audit id, tier, grade and weight are unchanged. Accessibility-rule audits get the same jsdom rule pass on the capture as on HTTP pages, with page scripts off; a pass that yields nothing records missing evidence instead of "not applicable". `stripStyles`, which runs before every jsdom pass, is now linear-time on unclosed `<style>` and `<link>` tags.

## 9.1.1

### Patch Changes

- 553713d: Accessibility audits returned another audit's result when run from the CLI or MCP server; scores in operability-safety change.

  Fix the accessibility audits in core's CommonJS build. Up to 9.1.0, every audit built on the shared accessibility rule engine evaluated the rule of `operability-safety/presentation-conflict` instead of its own. That affected 16 audits, among them `label`, `accessible-names`, `aria-roles`, `aria-attributes`, `document-title` and `frame-title`. The CommonJS build is the one the `agent-lighthouse` CLI, the `agent-lighthouse-mcp` server and any `require()` of the packages load. In those, each of the 16 audits reported the verdict of the presentation-role check, and its `expected` text named that rule. The ESM build (`import`) was correct. Audit ids, tiers, grades and weights are unchanged. Sites scanned through the CLI or the MCP server may see these audits, and their operability-safety score, change to what their own rules find.

- d78c3a1: `access-crawl-control/robots-directives` and `answer-readiness/snippet-gate-coverage` now read robots directives only under the names a crawler operator documents: `robots`, `googlebot`, `googlebot-news`, `bingbot` and `applebot` (verified 2026-10-20). The list is shared in one module. A directive addressed to `gptbot`, `oai-searchbot`, `chatgpt-user`, `claudebot`, `claude-searchbot`, `claude-user`, `perplexitybot`, `ccbot`, `google-extended`, `applebot-extended` or `msnbot`, in a meta tag or a bot-scoped `X-Robots-Tag`, no longer fails or warns either audit. robots-directives names such a tag in its message. snippet-gate-coverage lists it in `found` as not evaluated. A bot prefix in `X-Robots-Tag` now scopes every directive after it, so `gptbot: noindex, nosnippet` binds gptbot only. snippet-gate-coverage now evaluates `applebot` `nosnippet` and `none`, which Apple documents. Sites that addressed a directive only to an undocumented name may see their score rise. `access-crawl-control/no-nofollow` uses the same names and header parser. `X-Robots-Tag: gptbot: nofollow` and `<meta name="gptbot" content="nofollow">` no longer count as nofollow for every crawler. It reads every robots meta tag rather than the last one, and also counts `nofollow` addressed to `googlebot`, `bingbot` or `applebot`.
- 88dce89: A refusal of a spoofed bot User-Agent now warns instead of failing. The scanner sends each bot's User-Agent from its own address, so it is never the verified bot, and Cloudflare (its "Challenge bad bots" example rules, Super Bot Fight Mode) and Anubis document rules that refuse unverified traffic while admitting the verified bot. Answers that say something about the site, whoever asks, still fail.

  - `access-crawl-control/ai-crawler-edge-parity`: a Cloudflare challenge, a proof-of-work wall, a 200 challenge page and any non-2xx where a browser got 200 now warn, like an opaque 403 already did. A pay-per-crawl 402 with a price and a soft block with no challenge in it still fail. A challenge marker counts only when the browser page does not carry it too, so an Akamai or Imperva script on the normal page no longer turns a real soft block into a challenge.
  - `agentic-commerce/agent-ua-commerce-parity`: a challenge marker, a 403, 429 or 503 and any other non-2xx now warn at Medium instead of failing at Critical. This matches edge parity. A stub page, a priced 402 and a robots.txt disallow still fail. An Anubis page served with HTTP 200 now reads as a challenge, as in edge parity, through one shared classifier. An Akamai or Imperva storefront whose normal page carries their script no longer reads as a challenge on every probe. The homepage is probed once, and the two sampled pages are the next two scanned pages, so a second product page is now sampled.
  - `agentic-commerce/cart-handoff-reachability`: a 403 or 429 to the ChatGPT-User request, and a challenge page or widget served only to it while a browser gets the cart, now warn. A ChatGPT-User refusal is compared only where the browser got a 2xx. A wall the browser gets too still fails, and its message now counts any agent-only findings beside it.
  - `access-crawl-control/bot-content-delta-declared`: a reduced page now triggers one control fetch as an unrecognised bot. If the control bot gets the same reduced page as the crawler request (checked against the crawler's page, not only the browser's), the delta is bot management and warns. A delta keyed on the crawler's name, a control that got some other reduction, and a declared selector that matches nothing still fail. A thin 200 carrying a challenge marker is no longer compared.

  Dossiers are updated with the sources, verified 2026-10-20. No id, tier, grade, weight or schema changed.

## 9.1.0

### Minor Changes

- f182e70: Add a bot registry: one table of AI and search bot tokens, each copied from its operator's crawler page (verified 2026-10-19), with purpose, User-Agent strings, IP list URL and Web Bot Auth status. It is exported as `BOT_REGISTRY`, with `BotToken`, `BotPurpose`, `botEntry` and `botsByPurpose`. The UA probe set, the robots.txt training and live crawler tables, and the token lists of robots-ai-group-shadowing, robots-directives, sensitive-paths, ai-crawler-surface-reachability, ai-bot-directives and trust-txt-reciprocity-coherence now read from it. The weekly source watch now watches every crawler page it cites.

  The UA-parity audits (ai-crawler-edge-parity, agent-ua-content-divergence-diff, machine-actionable-402-paid-access) also probe Perplexity-User and MistralAI-User, the two user-triggered fetchers whose vendors publish a literal User-Agent string. That adds up to two requests per probed URL. Their verdicts can move: a site whose edge answers either new User-Agent with a challenge or a non-2xx other than an opaque 403 or 429 (those only warn), while robots.txt admits it, can now fail ai-crawler-edge-parity, and a different page or an unreadable 402 served to either can now fail agent-ua-content-divergence-diff or machine-actionable-402-paid-access. `AI_CRAWLER_UAS` rows gain an `observed` flag, true for the ClaudeBot and Claude-User strings, which Anthropic does not publish.

  Some verdicts move. Bytespider and cohere-ai have no operator documentation, so agent-governance, ai-usage-signal-coherence-across-channels, robots-ai-group-shadowing and ai-crawler-surface-reachability no longer count them; ai-bot-directives still lists them for information. robots-ai-group-shadowing stops reading Bravebot and starts reading the documented Meta-WebIndexer, Amzn-SearchBot, Amzn-User, MistralAI-Training, MistralAI-Index, Google-CloudVertexBot and Diffbot-User tokens. robots-directives no longer reads a `<meta name="anthropic-ai">` tag. ai-bot-directives' Diffbot note no longer says Diffbot publishes no compliance statement. No audit id, tier, grade or weight changes.

- 5ccff8e: Add page detection to the task server. `POST /detect` reports a page's type, apart from a scan, from either a URL the server fetches once or a browser snapshot the client sends. The server keeps the payload in memory for 10 minutes, and `POST /tasks` with the returned `detectionId` scans that page without fetching the detected response again. `DELETE /detect/:id` drops a payload sooner. `POST /tasks` also accepts a plain `snapshot`. The new repeatable `serve --allow-origin <origin>` flag lets a browser extension call the server with CORS. Scan reports gain an optional `pageIdentity` field that records the detection a scan started from; a detected type stays `detected` and never changes scoring. Core adds `detectPage`, `PayloadOrigin`, and the `targetPage` and `pageIdentity` scan options.

  The fetcher now stops reading a response body once it holds enough for the 5 MB it keeps, instead of buffering the whole body first; the kept text is unchanged.

### Patch Changes

- 4b769cd: Bot facts now follow the vendors' own crawler pages (re-checked 2026-10-19).

  - The UA-parity probes send OAI-SearchBot as the string OpenAI documents (`… Chrome/131.0.0.0 Safari/537.36; compatible; OAI-SearchBot/1.4; +https://openai.com/searchbot`), not a bare `OAI-SearchBot/1.0`. The browser baseline moves from Chrome 140 to the current Stable major, 155. The ClaudeBot and Claude-User strings are kept and are now recorded as observed: Anthropic publishes no User-Agent string.
  - The robots.txt crawler tables read by `access-crawl-control/agent-governance` and `access-crawl-control/ai-usage-signal-coherence-across-channels` changed. Anthropic's training crawler is `ClaudeBot`; the undocumented `anthropic-ai` token no longer counts. PerplexityBot and YouBot are search crawlers, not training crawlers, and Diffbot is neither. `Bravebot` is dropped, because Brave documents no distinct user agent. The documented tokens Perplexity-User, Meta-WebIndexer, Amzn-SearchBot, Amzn-User, MistralAI-Index and MistralAI-Training are added.
  - Some sites' verdicts move. A robots.txt that names only `anthropic-ai` no longer counts as naming a training crawler. A PerplexityBot, YouBot or Diffbot block no longer reads as a training opt-out. A site that blocks one of the newly listed training tokens, or names one of the new live tokens, can now be credited for it.
  - `agent-governance` no longer says a category has no rules when both are named but too thinly to count. The warning names the side that is too thin.
  - The `no-bot-detection` fix text lists ClaudeBot and Perplexity-User. It no longer lists `anthropic-ai`, `Bravebot` or `Google-Extended`, none of which is a user agent a vendor sends.
  - The unused `isAnthropicAllowed` helper is removed. It was never part of the public API.

- e44348d: UA parity audits now say what a User-Agent probe can prove. The scanner sends each bot's User-Agent from its own address, without the bot's published IP range or Web Bot Auth signature. A finding therefore reports how the site answers a request that names the bot, never that the real bot is blocked or sees a page. Reworded messages, titles and `details` strings in `access-crawl-control/ai-crawler-edge-parity`, `operability-safety/agent-ua-content-divergence-diff`, `access-crawl-control/bot-content-delta-declared`, `agentic-commerce/agent-ua-commerce-parity`, `agentic-commerce/cart-handoff-reachability` and `access-crawl-control/machine-actionable-402-paid-access`. Each dossier gains a Limits section citing Cloudflare's verified-bot policy, OpenAI's per-bot IP lists and, as an illustration, Google's reverse-DNS verification.

  One verdict is corrected: `access-crawl-control/ai-crawler-edge-parity` no longer fails a URL where the browser itself got a non-2xx, such as a stale sitemap URL that answers 404 to everyone. Its dossier already required the browser request to be 200. Such URLs are now named in `found` as not compared. No id, tier, grade, weight or schema changed.

## 9.0.0

### Major Changes

- b6cb4ef: Consumer-evidence review: a new `obsolete` tier, re-grades, and checks that say plainly when nothing reads a file.

  **New tier.** `AuditTier` gains `obsolete`, for things a consumer withdrew, a vendor documents ignoring, whose specification is dead, or that a governing project superseded. An obsolete audit has grade D and weight 0, is not applicable when the thing is absent, warns when it is present, and never fails. Its `deprecated` notice (now with `kind` and an optional `replacement`) names the source and what to use instead. Every report format shows these in an "Obsolete (not scored)" section, separates obsolete checks that did not run from those that found nothing, and leaves them out of category counts. `conditions.unscored.reasons` gains an `obsolete` key; the MCP summary gains `obsoleteFound` and `notices`.

  **Moved to obsolete:** `agent-interfaces/agents-json`, `agent-interfaces/mcp-discovery` (superseded by the MCP Server Card; now only `/.well-known/mcp/servers.json`, with the UCP profile moved to `agentic-commerce/ucp-profile`), `agent-interfaces/search-endpoint` (now only WebSite `SearchAction`), `structured-data/howto-schema`, `structured-data/faqpage-schema`, `access-crawl-control/bravebot`. `agent-interfaces/ai-plugin-json` returns as an obsolete audit (legacy 5.11).

  **No AI vendor reads these:** the five llms.txt audits, `machine-discovery/rss-feed-content`, `machine-discovery/cors-ai-files`, `operability-safety/trust-txt-reciprocity-coherence`, `answer-readiness/meta-author` and `access-crawl-control/chatgpt-user` are informative, carry an `unconsumed` notice, and never warn or fail. A defect is still named in the message. `meta-author` and `howto-schema` now read every page type.

  **Re-graded:**

  - `machine-discovery/websub-hub-advertisement` C to B (scored). `http` hub URLs and hubs that refuse the probe with 401, 403 or 429 no longer warn.
  - `access-crawl-control/tdm-rep` experimental to informative (now runs by default).
  - `access-crawl-control/https-enabled` A to B. The grade rests on Chrome 154's prompt before plain-http sites; a plain-http site now fails at priority high, not critical.
  - `operability-safety/wikidata-round-trip-verification` B to C (informative).
  - `operability-safety/form-autofill-token-coverage` A to B, and now judges credential tokens only. On a sign-in or sign-up form with a password field and no username field, the first email field counts as the account identifier. Contact, address and payment tokens move to the new `operability-safety/profile-autofill-token-coverage` (C, informative).

  **New audits:** `agent-interfaces/a2a-agent-card` (B, scored; A2A `/.well-known/agent-card.json`, IANA permanent), `agentic-commerce/ucp-profile` (B, scored), `operability-safety/change-password-url` (C, informative). A JSON body that lacks the artifact's own keys, such as a catch-all response served at every `/.well-known/` path, counts as no file.

  `operability-safety/synthetic-media-disclosure-validity` now warns instead of failing on bare-token, https and trailing-slash spellings, and reports them in `details.warnings`.

  The public dossier section "Example failure" is renamed "Example finding".

### Minor Changes

- 38a9890: Verdict fixes from the consumer-evidence review. Minor rather than patch: the scan now reads `/.well-known/ard.json`, and several dossiers gained new sources.

  - `agent-interfaces/mcp-endpoint` and `agent-interfaces/search-endpoint` now return not applicable when the site declares no endpoint, instead of failing. A declared but broken endpoint still fails or warns.
  - MCP discovery reads the Server Card and connects to its `remotes[].url` (preferring `streamable-http`), instead of sending `initialize` to the card URL. It searches both `/.well-known/ard.json` and `/.well-known/ai-catalog.json` for the card, and resolves relative card and remote URLs. All MCP audits share this, and every one of them is now not applicable on a site that declares no MCP server.
  - `agent-interfaces/ai-catalog-exists` requires only `entries`, as the ARD specification does, and reads `/.well-known/ard.json` as well as `/.well-known/ai-catalog.json`. An HTML page answering at either path counts as no catalog, not a broken one. `ai-catalog-metadata` and `ai-catalog-urls` now judge catalogs that carry no `host` or `specVersion`.
  - `agent-interfaces/cors-api-routes` and `machine-discovery/cors-ai-files` send a real CORS preflight with an `Origin` header, so servers that answer CORS only to a cross-origin request no longer get a false warning. The `cors-ai-files` message no longer cites retired ChatGPT plugins.
  - `machine-discovery/websub-hub-advertisement` is not applicable when no feed advertises a hub, and no longer warns when the `rel=self` URL differs from the fetch URL, which WebSub allows.
  - `access-crawl-control/crawl-delay` no longer fails a delay set only for crawlers that document ignoring the directive (Googlebot, Amazonbot, Applebot), and drops an unsourced claim about crawl times.
  - MCP audits that probe past the authorization layer (`mcp-version-downgrade` and the three `tools/list` audits) are not applicable when an unauthenticated probe gets HTTP 401 or 403, instead of failing a correctly login-protected server. `mcp-registry-listing-ownership` is not applicable when no registry search gets an answer, instead of reporting "no listing".

- 9b3361a: New informative audit `agent-interfaces/mcp-tool-annotation-coverage` (grade A, informative, weight 0). It costs no score. It reads the tools a declared MCP server already returned from `tools/list` and reports their behaviour hints. It fails when a tool carries neither a boolean `readOnlyHint` nor a boolean `destructiveHint`: hosts treat a tool with no hints as possibly destructive and ask before every call, including calls to tools that only read, and the Claude and ChatGPT directory reviews require a hint on servers submitted to them. It warns when a tool lacks any of `readOnlyHint`, `destructiveHint` and `openWorldHint`, which OpenAI requires as explicit booleans on every tool of a plugin in the ChatGPT Directory. It stays informative because those requirements cover only submitted servers, which the audit cannot detect, and an endpoint found through UCP is often a commerce platform's server the site cannot change. A site with no MCP server, a sign-in wall on `tools/list`, or no tools is not applicable. The audit adds no request: it reuses the shared `tools/list` read. The registry grows from 220 to 221 audits.
- b6cb4ef: Add `agent-lighthouse serve` and the new `@forkpoint/agent-lighthouse-server`
  package: scans run as tasks, and their progress streams to a browser over
  Server-Sent Events, with a JSON polling route as a fallback. Core emits a new
  `phase:total` scan event when a phase's planned total changes.

## 8.0.1

### Patch Changes

- d95c15b: `operability-safety/c2pa-signer-trust-status` now warns instead of failing when a Content Credential's signing certificate has expired but the manifest carries a time-stamp, since the C2PA specification judges a time-stamped signature at the time it was made. The self-signed failure now says no validator trusts such a certificate by default, because a user can still trust one by hand.
- d95c15b: `access-crawl-control/canonical` no longer warns when a page declares no canonical URL, because Google documents that a canonical is not required and picks one itself. A site where no scanned page declares one is now not applicable; a site where only some pages do is judged on the declared canonicals, and the pages without one are named in the pass message. Invalid canonicals and canonicals that collapse onto the homepage still fail.
- 2e8021f: `agentic-commerce/checkout-offer-field-mapping` now follows the current OpenAI product feed spec. It no longer fails a product for an item_id over 100 or a brand over 70 characters, for having neither a GTIN nor an MPN, for a pre-order without a date, or for an HTTP image or product URL; those rules are gone from the spec or apply only to its Google-compatible profile.
- d95c15b: `agentic-commerce/checkout-offer-field-mapping` no longer fails a product page whose Product `url` differs from its canonical link. The OpenAI product feed spec asks for the product page with the variant selected, so a variant URL whose canonical names the parent product is now a valid row.
- 2e8021f: `agent-interfaces/mcp-registry-listing-ownership` no longer fails a first-party registry listing because `/.well-known/mcp-registry-auth` is not served. The registry checks domain ownership at login by DNS TXT record or HTTP file and requires neither to stay published; a served but malformed file is now a warning.
- 2e8021f: `agent-interfaces/openapi-operation-ids` now credits its 64-character operationId limit to OpenAI, whose API reference sets it, instead of Anthropic, which now allows 128. Verdicts do not change.
- 2e8021f: `access-crawl-control/no-redirect-chains` no longer counts a single same-site redirect, such as http to https or bare domain to `www`, as a chain. Pages reached through two or more hops, or through one hop to another site, still count.
- d95c15b: `access-crawl-control/robots-directives` no longer warns on `nocache`, because Bing documents that such pages still appear in Copilot answers with their URL, title and snippet; the pass message names them instead. A page carrying both `noarchive` and `nocache` is treated as `nocache`, as Bing documents, while `noarchive` alone, `nosnippet` and `max-snippet:0` still warn.

## 8.0.0

### Major Changes

- 862c93b: Remove leftovers of the multi-page scan that nothing read. A scan reads one target URL, plus declared `pages` and at most one gateway target; the page budget was never configurable after the single-URL scan unit.

  - `MAX_PAGES_PER_SCAN` and `DEFAULT_SCAN_LIMIT` are no longer exported from the core package.
  - The `maxPages` key is removed from `AgentLighthouseConfig` and `PresetOptions`. A JSON config file that still sets `maxPages` loads as before and the key stays ignored; TypeScript code that passes `maxPages` to `defineConfig` no longer type-checks. Remove the key.
  - The docs, the website MCP page and the MCP tool's `pages` description state the real page set instead of a six-page budget and page discovery.

- 548691c: Remove presets. A preset never changed which audits run or how they score after v2 replaced category weights with evidence mass; it only printed a name in the run header, and its descriptions claimed otherwise.

  - Core no longer exports `PresetName`, `PRESETS`, `getPreset` or `PresetOptions`, and `AgentLighthouseConfig` has no `preset` field.
  - The CLI drops `-p`/`--preset` and the config key `preset`, and the run header no longer names a preset. The CLI ignores flags and config keys it does not know, so a script that still passes them keeps running unchanged.
  - The GitHub Action drops its `preset` input. A workflow that still sets it gets GitHub's unexpected-input warning; the run is not affected.

  Use `--categories` to narrow a scan.

### Minor Changes

- 2628c5b: Log lines say where they came from. Besides `site`, `scan` and `component`, each line now carries the scan `phase`, the `audit` whose run wrote it (also for the requests and gatherer work that audit started), and the `gatherer` whose shared work wrote it. Warn and error lines also carry `caller`, the source file and line. The CLI turns on source maps so `caller` names the source file, not the bundle. One `jq` query over a `--log-file` now shows which audit sent which requests.
- 4e07fdd: Structured logging.

  - Every line carries a time, a level, a message and fields: the site, the scan id and the component that wrote it. Components are fields from child loggers, not prefixes in the message.
  - `runScan` takes a `logger` option. Any logger with pino's methods works, pino included, and every line of that scan goes to it. Calls use pino's order, `log.info({ fields }, "Message")`.
  - `runScan` takes a `scanId` option and now fills the report's `scanId`, which was always empty. Omitted, it is a random UUID. Log lines carry the same id, so a log and its report join on it.
  - New `trace` level below `debug`. Levels: `error` for scanner faults (with the stack), `warn` for what changes a result, `info` for one line per scan, `debug` for decisions and phases, `trace` for each request and audit.
  - Field names follow OpenTelemetry where it has one (`http.request.method`, `url.full`, `http.response.status_code`, `user_agent.original`); durations are `durationMs`; errors are `err` with `type`, `message`, `stack`, `code` and `cause`.
  - The logger removes credentials before it writes: a URL's `user:password@` anywhere in a line, and the value of keys named like a secret (`authorization`, `cookie`, `token` and similar). The old debug line that printed the scan URL with its credentials is gone.
  - Logs go to stderr only; before, debug and info lines went to stdout.
  - A failed request is now a debug line. The scan logs one warning that counts the failures by error code, and one when requests are still open after the audits.
  - New CLI flags: `--log-level <level>` sets the terminal level (default `warn`), and `--log-file <path>` appends every line as JSON. `LOG_FORMAT=json` writes JSON to stderr. An unknown `LOG_LEVEL` now warns and falls back to `info` instead of turning on every level.
  - Core exports `LogField`, `LoggerLike`, `withLogContext`, `LogFormat`, `formatLogRecord`, `parseLogLevel`, `parseLogFormat`, `logger.child()`, `logger.addSink()` and `logger.isLevelEnabled()`.

### Patch Changes

- 16fb09f: Three access and crawl-control audits no longer judge what is not there. `crawl-delay` is not applicable when the site serves no robots.txt or sets no `Crawl-delay`; it used to warn on the first and pass the second. `no-redirect-chains` is not applicable when no page was scanned; it used to fail. `no-bot-detection` is not applicable when no page was scanned and no bot wall was detected; it used to warn. Every verdict on a robots.txt, page or wall that the scan did read is unchanged.
- 16fb09f: Three audit descriptions now say what the audit measures. `native-control-substitution` reports a weighted substitution index, not an agent-action count. `form-autofill-token-coverage` checks autocomplete tokens, a name or id and the input type across all scanned forms; it does not check constraints or `aria-invalid`. `drag-and-slider-dependency` limits only its reorder check to transaction paths.
- 16fb09f: Two audits now describe what they check. `agentic-commerce/checkout-offer-field-mapping` said it audits each product page; it judges the first scanned product page with `Product` markup, and its description and expected text now say so. `machine-discovery/rss-feed` named three conventional feed paths in its messages; the scan probes five (`/feed`, `/feed.xml`, `/rss.xml`, `/atom.xml`, `/index.xml`), and the messages now list them all. No verdict changes.
- 3133998: An AWS WAF Challenge or CAPTCHA response now names AWS WAF as the bot wall. AWS documents both actions as answering with the header `x-amzn-waf-action` (`challenge` with HTTP 202, `captcha` with HTTP 405), often with an empty body. Such a homepage was reported as a page with too little evidence to score; it is now reported as refused by AWS WAF.
- 95891cb: A homepage that times out or drops the connection is no longer described as "dropped or timed out repeatedly". The scan fetches the homepage once. The reason now says what that attempt saw: "The connection opened, but the homepage sent no response before the timeout", or "The server closed the connection without a response". The verdict is unchanged.
- 7b3261e: A redirect cookie with both `Max-Age` and `Expires` now follows `Max-Age`, as RFC 6265 says, whatever their order. A past `Expires` written after a positive `Max-Age` used to drop a cookie a browser keeps.
- 60926ee: A site whose host accepts no connection no longer waits out the connect timeout once per root file. The scan now fetches `/robots.txt` first, and tries it a second time when it fails to connect. When both attempts fail to connect, the other root files are not sent and read as not sent. The homepage fetch still runs and still decides whether the site is reachable. One such scan took 120 s; it now takes about 30 s.
- c97cf1d: A scanned page with no readable text that names another page on its own origin through a meta refresh or a canonical link is now treated as a gateway, such as a splash or language-selection page. The scan reads that target once as a second page, so a site behind a gateway root is scored instead of reported as unscored. The gateway page keeps its own findings. A cross-origin target is never read, and the scan makes at most one hop. The CLI and config docs no longer claim that a scan discovers extra pages from the sitemap and navigation.
- 7b3261e: A gateway page whose target leads back to the requested URL, or to any hop of the redirect that reached it, is no longer followed. A root that redirected to a `www` shell whose canonical named the root was read twice and listed twice in `pagesScanned`.
- 3f6d916: A gateway homepage with no readable text is now followed to its `www` or apex twin, not only to a target on the same origin. A site whose apex page is only a meta refresh to `https://www.<site>` was left unscored; it is now read at the target, as a browser would. Other hosts, other schemes and other ports are still not followed.
- 02498cf: `operability-safety/hover-only-content-and-navigation` no longer counts a `title` attribute that repeats what the element already says. The comparison now ignores letter case and covers the `aria-label`, the `aria-labelledby` text and an image's `alt`, and a title whose content words all appear in those names also counts as a repeat. On one homepage the title-only count fell from 51 to 13. A site whose only finding was such titles now passes, so its score can rise.
- 16fb09f: `https-enabled` no longer says that GPTBot, ClaudeBot and other AI crawlers skip plain-HTTP sites. No crawler vendor documents that. The message now names what is documented: agent protocols such as MCP require HTTPS, and browser-based agents warn on or block plain-HTTP pages. The verdict is unchanged.
- 105099d: `machine-discovery/llms-txt-links-valid` checks at most 20 links from llms.txt, 4 at a time, instead of every link at once. A large llms.txt made the scan send hundreds of requests in a few seconds, and a site's WAF then refused the rest of the scan. Links that answer 401, 403 or 429, or do not answer, are now unverifiable instead of broken; redirects are followed before a link is judged; and the broken list names the right URLs. The audit is informative, so no score changes.
- 16fb09f: `agent-interfaces/openapi-servers` no longer fails an OpenAPI document that has no `servers` array, or an empty one. OpenAPI 3.0 and 3.1 both default it to a single server with url `/`, resolved against the document's location, so the base URL is derivable and the document passes. A `servers` value that is not an array now fails with its own message. The audit's description and fix advice no longer say a missing array makes the spec unusable.
- 7b3261e: Log redaction removes a URL password that contains a raw `@` in full. `https://user:p@ss@host/` was logged as `https://[redacted]@ss@host/`, leaking the rest of the password at debug level and in `--log-file` output.
- 3c31305: A root file that answers HTTP 200 with an HTML page now counts as absent. Many sites redirect `/llms.txt`, `/trust.txt` or `/.well-known/mcp/servers.json` to the homepage, and audits read that homepage as the file: "llms.txt missing markdown heading", a trust.txt with 1,960 attributes, "servers.json has no servers array", and homepage links checked as AI endpoints. One shared check, `isRootArtifact`, now sits beside the root-file read, and the llms.txt, trust.txt, MCP, ai-catalog, tdmrep, OpenAPI and CORS readers use it.

  Audits about an optional file's contents now return not applicable when the file is absent, as the repo rule and their dossiers say:

  - informative: `machine-discovery/llms-txt-link-descriptions`, `machine-discovery/llms-full-txt`, `machine-discovery/cors-ai-files` and `machine-discovery/rss-feed-content`;
  - scored: `machine-discovery/no-broken-ai-endpoints`, when none of ai-catalog.json, llms.txt or navigation.json is published. Sites without those files no longer lose its warn, so their score can rise. A file that is there and lists no URLs still warns.

- b355ab4: Fix scan stalls and redirect handling found in a full corpus run.

  - `content-extraction/hydration-payload-share` reads payload strings in one pass. A payload cut inside a string literal made the old regex run for tens of seconds, blocking every scan in the process, and read no strings. The open literal is now read up to the cut.
  - `operability-safety/invisible-instruction-scan` judges each element's hiding once per page and matches only rules that can hide text. No verdict changes; large pages no longer take seconds.
  - The fetcher sends cookies set along one redirect chain back on its later hops and follows up to 20 redirects, as browsers do. Sites that redirect until their locale or session cookie returns now load. The jar lives for one fetch only.
  - A homepage chain that ends on a storefront challenge route (`PX-Show`, `DDUser-Challenge`) is reported as a PerimeterX or DataDome wall instead of a bare HTTP status.

- 721d7b3: Stop a dead host from using up the scan budget.

  - A host that refuses a connection, times out on connect or does not resolve is tried once per scan. Later fetches to it return the same error at once. The scanned site's own hosts are never skipped this way.
  - Crawler user-agent probes skip a URL whose browser baseline got no HTTP answer. Such a probe was always reported as "baseline blocked" and never changed a verdict. `ai-crawler-edge-parity` now says "No probe completed" when every baseline went unanswered, instead of "answered with HTTP 0".

  A sitemap that listed a few URLs on a load-balancer host that never accepts a connection made the scan wait out one 10 s connect timeout per URL and per crawler, one after another, until the 180 s budget ran out.

- 7b3261e: Two bot-wall verdict fixes. When the homepage fails but answers (a 404, say), a vendor path named inside a plain-text or XML root file, such as `Disallow: /_Incapsula_Resource` in robots.txt, no longer reads as an Imperva wall: a vendor marker counts only in an HTML page or a refused response, while vendor headers still count. A homepage that answers HTTP 428 with a body is no longer reported as "the scan was throttled"; an empty 428 still is.
- 8eb98ae: Judge a bot wall from the pages the scan read. Root files count toward the WAF verdict only when the homepage itself failed, so a 403 on a missing `/.well-known/` file, a Cloudflare rule on one sitemap, or an Imperva path named in `robots.txt` no longer marks an open site as walled. A DataDome or Imperva marker counts only with a refusal status or on a page with no readable text, and "access denied" names Akamai only beside an Akamai header. An Akamai block page served with HTTP 200 is now detected, and its reason names a location refusal when the page says so. A homepage challenge is named before a root-file 429, and a vendor's own challenge before a bare Cloudflare 403. DNS, refused-port, TLS, certificate and connect-timeout failures are reported as an unreachable homepage instead of a bot wall. A multi-line OpenSSL error is reduced to one line, and a homepage that still answers a redirect after the fetcher's five-hop limit is reported as a redirect loop or a too-long chain.

  An empty HTTP 428 on the homepage, which some apex redirectors send once a burst from one IP passes their limit, is now treated like a 429: the homepage fetch retries once after a pause, and a scan still limited after the retry is reported as throttled instead of as fetching no pages.

- 16fb09f: `operability-safety/wikidata-round-trip-verification` no longer warns a site when Wikidata does not answer. An unreachable entity is listed as unverified and does not decide the verdict. When no claimed entity could be read, the result is not applicable, because nothing about the site was measured.

## 7.3.0

### Minor Changes

- dcdb0a5: Bound HTTP page DOM analysis with the same depth limit as browser snapshots, exported as `DOM_WORK_LIMITS`. The depth check runs while the parser builds the tree, because HTML parsing slows quadratically with depth. The DOM check runs before structured-data extraction, page classification, accessibility analysis, and audits. Served pages get a larger ancestor-work allowance than one browser capture. Report excluded pages as unread analysis inputs while preserving their actual HTTP status and access evidence. Keep other usable pages and name analysis-limit reasons rather than reporting missing site content. Audits that fetch a page again under another user agent parse it within the same limits. A challenge or status verdict on such a response survives a body over the limits.

  Detect Akamai connection drops from response evidence only. A target hostname no longer implies a bot-protection verdict.

### Patch Changes

- e3d256b: Count template content toward HTTP and browser-snapshot DOM work limits. Keep completed crawler probe findings when another response exceeds the DOM limits, and continue probing other crawlers and URLs. Cache excluded comparisons without discarding other results. The agent-UA content divergence audit drops only a crawler or control response that exceeds the limits, instead of failing the whole audit.

## 7.2.0

### Minor Changes

- 6e57533: Add optional versioned browser-rendered HTML snapshot input and a separate, unscored browser assessment. Reuse the existing parser and audit runner for six individually reviewed DOM checks. Keep crawler findings, scoring, coverage, HTTP evidence gates, and URL-only behavior unchanged.

  Export browser-safe snapshot contracts and validation schemas. Preserve snapshot provenance, capture conditions, coverage, and missing-evidence reasons through JSON, hydration, shared views, HTML, Markdown, terminal output, CLI config, and MCP. Bound and validate untrusted input without executing or fetching snapshot resources. The bump is minor: the report gains an optional field and the scan gains an optional input; no existing id, tier, grade, weight or field changes.

## 7.1.1

### Patch Changes

- d5287b1: Reject malformed, non-finite, missing, and out-of-range CLI score thresholds before scanning. Keep zero thresholds valid. Guard tier and recommendation lookups against inherited object keys.

  Keep the latest selected report in the website viewer, announce unscored reports clearly, and show manual-copy guidance when clipboard support is unavailable.

## 7.1.0

### Minor Changes

- 676a9c3: Add a dependency-free `@forkpoint/agent-lighthouse-core/contracts` entry for browser code to read saved reports. It exports report types, constants, and score-tier helpers. Existing root imports remain compatible, and both entries share the same objects.

## 7.0.1

### Patch Changes

- ad20912: Stop printing `[object Object]` into evidence when a site publishes a malformed
  non-string value. `openapi-exists` names the string version when `openapi` is
  an object beside a string `swagger`. `mcp-discovery` reads an object UCP
  `version` as unversioned. `json-ld-duplication-mass` names a duplicated node
  with an object `@type` as `node`.
- ad20912: `ScanOptions` fields and `FetchOptions.signal` now accept an explicit `undefined`, which means the same as leaving the option out. Callers compiled with `exactOptionalPropertyTypes` can forward optional values without spreading them conditionally. No runtime behaviour changes.

## 7.0.0

### Major Changes

- d524d37: Separate article purpose from general pages. The page types are now `homepage`,
  `category`, `product`, `article` and `general`. `article` is an editorial page with
  author and date obligations. `general` is any other page, such as about, FAQ, help,
  contact or policy pages, and it is also what the classifier returns when it cannot
  tell, with confidence `unknown`. The `content` and `unknown` page types are removed:
  `--page-type`, config files and the MCP tool refuse them with an error that names
  `general`, and saved reports that carry them read back as `general`. Results add
  classification source, signal strength and signal names. Detected typed findings
  remain informative.

  Make page identity independent of crawl order. Restrict 12 article obligations to
  article-purpose pages and preserve the previous general-page population for 10
  other typed checks. Normalize custom audit metadata to `applicablePageTypes` at
  the runner boundary; accept equivalent `pageTypes` aliases and reject conflicts,
  including conflicts involving empty arrays. Older report conditions remain readable.

  This starts the 7.0.0 contract migration. Mixed-provenance execution, selected-page
  evidence, and the full coverage/report contract remain separate planned work.

- d524d37: Align manual page declarations across SDK, CLI config, and MCP for the v7 applicability contract. Reject invalid declarations before fetching, including malformed override URLs that older SDK versions silently skipped.

  Expose page classification, failed fetches, selected-page coverage, and separate advisory populations in HTML, Markdown, terminal diagnostics, MCP summaries, and the shared report view. Per-audit coverage is listed only for audits with a typed or advisory population, unread inputs, or a warn or fail result, so a passing check over the full sample adds no URL list. Preserve old saved reports without inferring absent evidence. Keep audit counts and scores based on one primary result per audit.

- d524d37: Evaluate typed audits on declared and detected populations separately. Retain
  informative `advisoryResults` beside the primary result without duplicating audit
  weight. Check required page evidence against the selected URLs; exclude unread
  body inputs from content verdicts while retaining them in `coverage`. Preserve
  failed fetches in `pageAttempts` instead of losing them when parsing filters pages.

  Sort audit input sets by URL. Emit one progress event and trace per registration,
  including skipped audits. Preserve shared per-scan URL caches across population
  views. Validate result coverage and advisory shapes; older reports can omit them.
  Human report rendering and client controls follow in the next v7 stage.

### Minor Changes

- d524d37: Expand the repository's central audit map to format version 5. Each active audit
  now includes declared purpose, feature tags, current page-type scope, default
  participation, and source/test paths. Keep the existing scoring and lifecycle
  fields. Include historical applicability reviews with explicit baseline and
  proposal labels so readers do not mistake planned work for implemented behavior.
  The generator and existing CI drift check keep metadata and references in sync.
- d524d37: Export every string union in the public types as an enum-style constant, so code can name a value instead of repeating a magic string: `PageType`, `PageTypeSource`, `ClassificationConfidence`, `CheckStatus`, `CheckPriority`, `FixEffort`, `ScoreDisplayMode`, `EvidenceGrade`, `AuditTier`, `EvidenceKey`, `ScoreTier`, `FieldStatus`, `CoverageProvenance`, `AttemptOutcome`, `PhaseId`, `LogLevel`, `PresetName`, `HttpMethod`, `AuditOutcome` and `WafProvider` (for example `CheckStatus.Pass`, `PageType.Product`). `OUTPUT_FORMATS` lists the report formats a config file accepts, with the `OutputFormat` type. `PAGE_TYPES` lists every page type. Each type keeps its name and its string values, so code that passes plain strings such as `"pass"` or `"product"` still type-checks. The Zod schemas now read their allowed values from these constants, so a type and its schema cannot drift apart. `AuditMetaSchema` now validates `applicablePageTypes` and `pageTypes` against the page-type enum instead of accepting any string.

### Patch Changes

- d524d37: Make the `single-h1` and `main-element` audits judge every scanned page without
  giving the first page a special role. Reordering the same page sample no longer
  changes either result. Empty samples return not applicable. Findings report
  affected URLs and no longer call every scanned page a homepage.

  This is the first scope correction in the planned 7.0.0 applicability migration.
  It preserves audit IDs, grades, tiers, weights and public schemas. The broader
  page-purpose and scoring contract changes require a separate major changeset
  when implemented.

- d524d37: Judge header and footer coverage across every selected page without treating
  the first page as a homepage. Mixed coverage now warns in any page order, and
  an empty sample returns not applicable. Findings name each affected URL and
  its missing elements, with bounded text for large samples.

  This is a scope correction in the 7.0.0 workstream. Audit identity, grade, tier,
  weight and result mode remain unchanged. Landmark semantics remain a separate
  follow-up in the applicability plan.

- d524d37: Keep hydration payloads from different page responses separate. Previously,
  two individually valid payloads with the same name could combine into a false
  single-payload size failure. The audit now attributes oversized payloads to
  their own pages and resolves size ties in a stable order.

  Chunks of the same named stream on one page still combine. Aggregate share
  and duplication measurements remain unchanged pending the wider 7.0.0 review.

- d524d37: Check language declarations on every selected page instead of only the first.
  Report all pages with missing or blank declarations in a stable order. Return
  not applicable for an empty sample. Keep judging the HTML attribute when a page
  serves no readable body text, and allow different page languages.

  Restate the documented accessibility benefit instead of claiming that AI agents
  choose models or tokenizers from the attribute. This scope correction retains
  the presence predicate, binary mode, grade, tier and weight. Language-tag
  validation remains separate work in the 7.0.0 plan.

- d524d37: Page-type detection reads two more real storefront shapes.

  - A locale root scanned directly — a path made only of locale segments such as `/us/`, `/us/en`, `/en-gb/` or `/en/home/` — is the homepage when its hreflang alternates name at least two sibling locale roots and every path segment is a language or region those alternates declare. `/us/en/` beside `en-US` and `en-CA` is a locale root. A section such as `/en/tv/` is not: no hreflang code names `tv`. The new signal is `locale-root`.
  - Product, listing and article schema types are matched without regard to case or a `www.schema.org` host, so `"@type": "product"` still marks a product page. Only classification is lenient; audits that judge the markup stay strict.
  - A homepage served as a `home` page, such as `/en/home/`, scopes sitemap discovery to the directory that holds it (`/en/`), not to `/en/home/`.

- d524d37: Report page-level nofollow findings over the scanned sample. Empty samples now
  return not applicable, affected URLs remain stable on page reorder, and long
  URL evidence stays within result limits. Clarify the documented consumer and
  retain intentional-policy review in the guidance.
- d524d37: Product audits read `ProductGroup` markup the way Google documents it.

  - A new shared reader, `resolveProducts`, returns each `hasVariant` entry, and each Product joined through `isVariantOf` or `inProductGroupWithID`, with the group's shared properties beneath its own. A `ProductGroup` with no variants is read as the product. The page's own products, top-level entities and the variants of a top-level group, come before products nested under another entity, such as an `ItemList` of related items.
  - `offer-schema`, `product-identifiers`, `advanced-product-details`, `product-transaction-certainty`, `checkout-offer-field-mapping` and the product field summary use it. A brand or category declared once on the group is no longer missed.
  - `offer-schema` no longer judges only the first `Offer` node in the page. Any priced offer reachable from the page's products passes, including an `AggregateOffer` with `lowPrice` and an `Offer` that names its product through `itemOffered`, nested or by `@id`.
  - `checkout-offer-field-mapping` reads an `image` list by its first URL instead of reporting "no image".
  - `@id` references are followed: a `hasVariant` entry or an `offers` value given as `{"@id": ...}` is read as the node it names.
  - `landed-cost-and-returns` reads microdata and RDFa products, as its dossier states, and takes the page's own product offer before any other `Offer` node.

- d524d37: Product pages with a recommendation rail are detected as product pages again.

  - A page's own product evidence (`og:type=product`, one top-level product entity, or a buy control outside listing cards) now outranks a product grid.
  - One top-level `Product`, `ProductGroup`, `IndividualProduct` or `ProductModel` entity, in JSON-LD, microdata or RDFa, is strong product evidence. The new signal is `product-schema-primary`. Several top-level products, or listing schema beside them, stay a hint. Beside a grid of three or more product cards, one product entity is also only a hint: a collection page often declares one `Product` with an `AggregateOffer`, and it stays a category page.
  - Product cards count once: parts that repeat the card class (`product-tile-image`) no longer add cards. Cards in recommendation, recently viewed and carousel regions do not count toward a grid. `<html>`, `<body>` and `<main>` are never read as such a region, so a theme class such as `has-slider` on `<body>` does not hide the page's own buy controls.
  - Carousel dots (`swiper-pagination`) no longer count as result pagination.
  - Buy buttons and prices inside listing cards no longer count as the page's own purchase controls. Once a page has two or more product cards, each is a listing card however deeply it is wrapped, and so is every card in a recommendation region. A lone element marked `data-product-id`, or a card that holds the page's `<h1>`, is the page's own product and keeps its controls.

- dbbac43: Assess general checks on product, category, article, and general scans. An audit that applies to all pages now accepts a readable page of any type as sample evidence. Before, it required a readable homepage, so a scan that started on a non-homepage URL skipped every general check and often reported no overall score.

  - General audits judge the first scanned page that serves readable text, not the first scanned page. A near-empty page no longer fails a check when another scanned page is readable.
  - Findings name the page that was judged. They no longer call a product, category, article, or general page "the homepage".
  - Audits whose evidence covers the homepage only still require a homepage and return not applicable without one.
  - Audits that declare page types still require readable evidence from those types.
  - The score suppression threshold is unchanged. No audit id, tier, grade, or weight changes.

## 6.0.0

### Major Changes

- c677b51: A false-positive sweep across 44 audits, prompted by two real-site scans. No audit id, grade, tier, weight or result schema changes, but verdicts move on a large share of sites, so scores, saved baselines and dashboards built on 5.x output will shift. Notable moves:

  - The 14 crawler audits pass when robots.txt lets a bot inherit the `*` allow, and are not applicable when robots.txt is missing.
  - Optional artifacts that are absent (RSS feed, RSL licence, WebMCP attributes, a full sitemap index read) return not applicable instead of failing.
  - `operability-safety/contact-form` is not applicable when the sampled pages link to a contact page the scan did not fetch.
  - Hidden subtrees (`hidden`, `aria-hidden`, inline `display:none`, closed dialogs) no longer count in fake-headings, semantic-lists, text-fragment and extractor-survival checks.
  - `answer-readiness/text-fragment-addressability` now matches over nearest-block-ancestor runs, as the spec does; a FAQ answer that is present only in unrendered text now fails with that reason.

  Each audit's own changeset below lists its change.

### Patch Changes

- c677b51: `agentic-commerce/acp-policy-link-surface` no longer fails a policy link that lives on another domain or redirects to a PDF. The ACP link schema asks only for a URL, so a terms or privacy page hosted on a sister domain or served as a PDF now counts toward checkout eligibility.
- c677b51: `answer-readiness/extractor-survival-recall` now matches its stripper blocklist against whole class tokens and ids, as Firecrawl's selectors do, and never drops an element holding most of the page's text. Script contents no longer count as prose, so JSON-LD URLs are not reported as lost facts.
- c677b51: `access-crawl-control/ai-bot-directives` now passes when YouBot and AI2Bot are allowed through `User-agent: *` or by no applicable rule, instead of warning; a block still fails. A missing or unreadable robots.txt is not applicable, and the check is retitled "Documented AI bots allowed by robots.txt".
- c677b51: `access-crawl-control/ai-usage-signal-coherence-across-channels` no longer warns a site that declares no AI-usage preference in any channel. With nothing declared there is nothing to contradict, so the check is not applicable.
- c677b51: `operability-safety/aria-layer-injection-scan` compares an `aria-label` with its visible text only on controls and widget roles, so a landmark or container label such as `nav aria-label="Main"` is no longer reported as divergent. Every label is still checked for instruction text.
- c677b51: Stop `operability-safety/form-autofill-token-coverage` failing site search and store-locator forms. Their fields take a query, not profile data, so they are skipped, and a location field offering a choice such as "City or postcode" no longer counts as a postal-code field.
- c677b51: `operability-safety/third-party-dom-write-blast-radius` now calls each counted origin a separate host rather than a company. A brand's own asset CDN on another domain is still counted; the message no longer claims it belongs to someone else.
- c677b51: `operability-safety/contact-form` returns not applicable, naming the link, when the sampled pages carry no contact form but link to a contact or support page the scan did not fetch. A form there was not observed, so its absence is not established.
- c677b51: The per-bot robots.txt checks, such as `access-crawl-control/gptbot` and `google-extended`, now pass a bot allowed through `User-agent: *` instead of warning, and say which group applied. A missing or unreadable robots.txt is not applicable, and the fix text now warns that a named `Allow: /` group drops the catch-all rules.
- c677b51: `content-extraction/css-hidden-ghost-content` no longer counts text a stylesheet shows again. Within a rule the last `display` declaration wins, and a later rule for the same selector, or an `!important` one, overrides an earlier `display:none`.
- c677b51: `content-extraction/fake-headings` no longer reports bold statistics, prices or ratings, text in hidden subtrees, labels in headers, asides, labels, captions or dialogs, or bold text inside a section that already has a real heading.
- c677b51: Stop `machine-discovery/agent-commerce-feed-parity` reporting "no image" and "price undefined" on product pages that list images as an array or price a ProductGroup through an AggregateOffer or its variants. A seller given as an `@id` reference is now resolved on the page, and a reference to an undefined node is still reported.
- c677b51: `operability-safety/ghost-clickable-element-ratio` no longer counts a click-named or cursor-styled wrapper that holds a native control, or an icon or label inside a link or button, as a ghost. An element with its own inline click handler still counts.
- c677b51: `content-extraction/json-ld-duplication-mass` no longer counts a reference-only `{"@id"}` object as a duplicated node, and its warning names the duplicated nodes when no body text repeats.
- c677b51: `machine-discovery/sitemap-lastmod-verifiability` no longer fails a `lastmod` whose only disagreement is with the HTTP `Last-Modified` header. A static host sets that header on every deploy, so it can corroborate a content date but not contradict one; such URLs now count as unverifiable.
- c677b51: Fix two false readings in `machine-discovery/sitemap-lastmod-verifiability`. Dates on nested reviews, comments, questions and answers no longer count as the page's modification time, so a product page with customer reviews and no page date is unverifiable, not divergent. Lastmod values written seconds apart in one generator run now count as one build stamp.
- c677b51: Stop failing `machine-discovery/discovery-index-coverage` when the sitemap is larger than the scan reads. A page missing from a partial sitemap read now returns not applicable instead of "Not indexed".
- aa678a5: Preserve document order between linked stylesheets and inline style blocks when resolving CSS-hidden content.
- aa678a5: Keep missing-role findings for decorative descendants and for inline handlers that stop propagation inside controls. An observing handler, such as an analytics call, stays part of its control. Roles resolve case-insensitively to the first recognized token, and gridcell and scrollbar wrappers count as holding a control.
- aa678a5: Resolve inline display and visibility declaration order and !important before hiding answer spans or content. Invalid values are dropped as a browser drops them, a visibility:visible descendant of a visibility:hidden block counts as rendered for text fragments, and CSS-hidden ghost content uses the same resolver for inline markers and stylesheet display rules.
- aa678a5: Do not fail corroborated recent content edits as build stamps. Require page-date disagreement before reporting that pattern. A deploy-time Last-Modified header no longer vouches for a recent run of stamps; those URLs are unverifiable and warn.
- aa678a5: Decline discovery coverage findings when an index has unread child sitemaps, including an empty partial read and a child that already failed as a root.
- c677b51: Stop failing `machine-discovery/root-text-file-resolution-integrity` when random `.txt` paths redirect to the homepage. A probe that is redirected to a different path now counts as a missing file, the same as a 404.
- c677b51: Stop failing `access-crawl-control/rsl-licensing-terms-conformance` when `/license.xml` or `/rsl.xml` redirects to the homepage. A guessed path whose body is not an RSL document now counts as no licence, and the audit returns not applicable.
- c677b51: `machine-discovery/rss-feed` is now not applicable when a site neither publishes nor advertises a feed, instead of failing. A feed advertised by an autodiscovery link that does not answer still fails.
- c677b51: `content-extraction/section-headings` no longer counts empty `<section>` layout slots as unlabeled sections, and a page with no `<section>` with content is now not applicable instead of a warning.
- c677b51: `answer-readiness/section-split-risk-profile` still reports THIN sections but no longer warns on them alone. A section that fits the retrieval window is never cut, so only SPLIT, ATOMIC-SPLIT, BLOB or a low in-window score now warn.
- c677b51: The semantic extractor behind `content-extraction/extraction-determinism` now reads the `<article>` with the most text, not the first one. When no article holds at least a fifth of the page's text, it falls back to the body. A promo strip marked up as the page's first `<article>` no longer reads as the page.
- c677b51: `content-extraction/semantic-lists` skips lists inside hidden subtrees and no longer counts the `kbd` keys of one shortcut as a pseudo-list.
- c677b51: `answer-readiness/extractor-survival-recall` counts an h1 that Readability keeps as the article title as surviving, and no longer takes key spans from hidden panels.
- c677b51: `answer-readiness/text-fragment-addressability` now groups text by its nearest block ancestor, as the spec does, so an answer beside a heading inside one list item is no longer reported as crossing a block boundary. Text the page does not render is not searched, a card title is no longer joined onto its description, and a FAQ answer that is only in hidden text is reported with that reason.
- c677b51: `answer-readiness/text-fragment-addressability` no longer treats a tile grid, a following heading or a short repeated button after an h2/h3 as an answer span. A sentence split across sibling blocks is still reported.
- c677b51: Stop treating a Cloudflare Turnstile loader on a readable page as a bot wall. `agentic-commerce/cart-handoff-reachability` fails only a cart that is a challenge page or only a widget, `access-crawl-control/no-bot-detection` passes a loader on a page the scan could read, and `operability-safety/no-blocking-captcha` matches widget scripts and markup instead of any mention of the vendor name.
- c677b51: `operability-safety/ugc-trust-boundary-markers` no longer treats an FAQPage's questions and answers as visitor-written content. Question and Answer nodes elsewhere, such as under a QAPage, still count.
- c677b51: `answer-readiness/unique-data` now runs on content pages only, so a storefront homepage is no longer failed for carrying no statistics. Euro and pound amounts and comma-decimal formats such as "49,99 €" now count as figures.
- c677b51: `agent-interfaces/webmcp-declarative-forms` is now not applicable when no form carries any declarative WebMCP attribute, instead of failing every site with a form. Present but broken markup still fails or warns.
- c677b51: `machine-discovery/websub-hub-advertisement` now reads `<atom:link rel="self">` and `rel="hub"` inside an RSS channel, under any prefix bound to the Atom namespace, and no longer counts an entry's own self link as a feed self link.

## 5.2.0

### Minor Changes

- b2ddf0b: `machine-discovery/feed-entry-identity-and-canonical-integrity` no longer warns when a feed is served as `application/xml` or `text/xml`. Every feed reader parses a generic XML type, and no source names a consumer that treats it worse; `application/rss+xml` was never registered with IANA. The type is still recorded under `details.warnings`, and a non-XML type such as `text/html` still fails.
- 8866724: Stop reporting a Cloudflare bot wall when a readable page loads Turnstile for form protection. Keep managed challenge-page detection and allow content audits to assess the fetched page.

## 5.1.1

### Patch Changes

- c43c7ec: Generate package declarations with the TypeScript 7 compiler. Keep TypeScript 6 scoped to the Astro website. Public entry points and JavaScript bundle formats remain unchanged.

## 5.1.0

### Minor Changes

- 069a482: Upgrade the parser DOM types, jsdom, HTTP client, and schema library to their next major versions. These dependencies define scan parsing, fetching, and public schema behavior.

  Require Node.js 22.22.2+ on the 22.x line, 24.15.0+ on the 24.x line, or 26+. These are the supported Node.js versions of jsdom 30.

## 5.0.0

### Major Changes

- 2b77990: Detect the homepage of a site mounted under a subpath. Page-type detection used to call the scanned URL a homepage only when its path was exactly `/`, so a GitHub project site (`/<project>/`), a store at `/shop/`, a docs portal or a locale root (`/en-us/`) was read as a content page, and article checks ran against its homepage. The scanned URL is now a homepage when its path is a directory and the page's own links say it is a site root: its header's first same-origin link points back at that path, or every same-origin link on the page stays under it. A header inside sectioning content (an article's own header, for example) does not count as the site header, links resolve against the document's `<base href>`, same-page fragment links are ignored, and the fallback rule needs three distinct paths. A section of a larger site, such as `/blog/` whose logo links to `/`, is unaffected. Scans of subpath sites change page type, which audits apply, and their scores — on this project's own docs site, from an unscored content page to a scored homepage.
- e1fa8a6: Discover sitemaps for sites mounted under a subpath. A detected or declared homepage directory supplies the sitemap scope. Robots declarations still come from the origin root; conventional sitemap paths are tried under the mount before origin fallbacks. Shared sitemap entries are filtered to the mount before caps and sampling, so sibling sites cannot supply page verdicts through the sitemap. Relative and malformed entries associated with the site remain visible to sitemap content audits. The sitemap-exists audit no longer fails absence when the child-walk limit or unreadable shared-index children prevented a verdict. Ordinary content-page scans and origin-level files retain their current scope.

### Minor Changes

- 004455e: Stop showing "no data" as a failing grade. A category where no scored check reached a verdict now reads "Not assessed" in the terminal, HTML and Markdown reports and in the website's report viewer instead of "0 / 100", and it no longer drags its section group's score down: group scores are weighted by assessed evidence mass, the same rule the overall score uses. The scan summary no longer names such a category as the primary improvement area, and an unscored scan's summary says "not scored" instead of "Overall Readiness null%". Category check counts include scored-tier checks the scan ran as informative (page-typed audits on a detected page type) in the not-scored count. Core exports `isCategoryAssessed`, `categoryAssessedMass` and `generateScanSummary`, and the report package re-exports core's summary instead of keeping its own copy; the MCP `audit_website` summary adds `assessed` to each category. `--assert-category` fails an unassessed category as "not assessed" instead of "scored 0".

## 4.2.2

## 4.2.1

### Patch Changes

- 287796a: Remove deprecated transitive dependencies from the core package installation tree.

## 4.2.0

### Minor Changes

- 93afb49: Reject private IPv4-mapped IPv6 addresses before requests and redirect hops.

## 4.1.0

### Minor Changes

- c1a9976: A scan now runs under a wall-clock budget. `SCAN_TIMEOUT_MS` was declared and never read; the only bound was the 10 s per request, so a slow origin that answered every request stretched a scan without end (twilio.com: 1054 s). The constant is now read, and its exported value moves from 60 000 to 180 000: 180 s clears the 95th percentile of the curated corpus with margin, where 60 s would have cut one site in five.

  - `runScan` accepts `timeoutMs`; the default is `SCAN_TIMEOUT_MS`, and `0` disables the budget. A negative or NaN value throws a `RangeError`. When the budget runs out the scan finishes with what it has: requests in flight abort, no further request is sent, and every audit not yet started, or still running, reports `na` tagged `skipped:scan-budget` with an explanation that names the budget. A running audit is withheld rather than believed, because a request the budget refused reads to an audit as a broken link or a missing artifact. The caller's own `signal` still ends the scan with a throw, including during a 429 retry wait.
  - `conditions.budget` on the report records `limitMs`, `elapsedMs`, `exhausted` and `skippedCount`. If the budget's cut, together with what the evidence gate removed, leaves more than 35% of the registry's evidence mass unassessed, the scan reports no score and `unscoredReason` says why. A scan of a slow origin that used to return a score after many minutes may therefore now return `overallScore: null` at 180 s; raise the budget to keep the old behaviour.
  - The audit trace gains the outcome `budget`.
  - The CLI gains `--timeout <seconds>` (config file key `timeout`, also on `AgentLighthouseConfig`) and prints one line when the budget ran out. A bare flag, a negative or non-numeric value, from the flag or the file, is refused. The HTML and Markdown reports show the budget beside the other scan conditions.

## 4.0.0

### Major Changes

- 2dbff0b: Four OpenAPI audits no longer fail a site for publishing no OpenAPI document.

  **What was wrong.** `agent-interfaces/openapi-servers`, `openapi-endpoints`,
  `openapi-schemas` and `openapi-operation-ids` are each grade B, tier `scored`,
  weight 0.6 — 2.4 combined. All four are about a document's contents, and all
  four returned `fail` at high or medium priority when there was no document at
  all. Nothing gated them: `requires: ['origin-reachable']` and no
  `applicablePageTypes`, so every site that answers a 200 and has no API — a
  bakery, a blog, a law firm — took four high-priority failures telling it to add
  a `servers` array to a spec it had never written. Measured `fail` on 41 of 41
  corpus fixtures.

  `agent-interfaces/openapi-exists` already declined the identical absence, and
  `openapi-servers`' own dossier records counter-evidence arguing that an absent
  `servers` array is legal under OpenAPI 3.1 and resolvable against the
  document's own location. Where the dossier and the code disagree, the dossier
  governs.

  **What changed.** No document read means `notApplicable`, and no weight. Two of
  the four also decline a document that declares no operations, which is the same
  absence one level down — `openapi-endpoints` is the audit that reports an empty
  document, and it now reports it once.

  **Absent means absent; broken means broken.** A `paths` member that is present
  and yields nothing readable — `paths` is not an object at all, or every entry
  under it is defective — is a defective document, not an absent one.
  `openapi-endpoints`, `openapi-schemas` and `openapi-operation-ids` fail it and
  name the defect in `found`, where all three previously reported "0 operations".
  A defect counts at either level: a non-object where a Path Item Object belongs
  and a non-object where an Operation Object belongs are the same error. An empty
  `paths` object, no `paths` key, and a path item that declares no method are
  legal and declare nothing, so they still decline.

  **A broken entry does not erase the operations beside it.** A document with
  twenty readable operations and one `null` path item is graded on its twenty:
  `openapi-endpoints` counts them, `openapi-schemas` measures coverage over them,
  `openapi-operation-ids` checks their ids. The entries that could not be read are
  named in the message and counted in `found`, and they do not change the verdict.

  **What did not change.** Every verdict on a document that exists and is
  defective. A missing `servers` array, entries with no `url`, an unreachable
  server URL, low schema coverage, an unregistrable or duplicated `operationId` —
  all still fail or warn exactly as before. That is the finding the grade B was
  earned for. A document that declares no operations is still failed, by
  `openapi-endpoints`, which is the audit whose subject it is.

  **Also.** The seven byte-identical copies of `getOpenApiSpec`, and the four of
  the `paths` traversal, collapse into `packages/core/src/gatherers/openapi.ts`,
  which now owns the read, the traversal and the precondition.
  `agent-interfaces/search-endpoint` and `operability-safety/contact-form` keep
  judging a site that publishes no document — they have other evidence — and no
  verdict of theirs moved. `agent-interfaces/openapi-description-quality` already
  declined the absence and still does; only the wording of its decline changed,
  so that it says what the rest of the family says.

  The shared decline now reads "No readable OpenAPI document at /openapi.json"
  rather than "No OpenAPI document is published at /openapi.json". The read also
  comes back empty for a 200 whose body will not parse, and a site that publishes
  a broken document has not published none.

  `operability-safety/contact-form` and `agent-interfaces/search-endpoint` read
  the same document without judging it, and they keep the traversal they had: a
  site with a `POST /contact` and one malformed sibling entry still has a contact
  endpoint. They do stop counting a `x-` specification extension as a path item,
  which OpenAPI 3.1 §4.8.8 says it never was. Both are informative, so no score
  moves either way.

- 9caf97b: Audit boundary enforcement & gatherer uniformity (Phase 4 of audit architecture migration):

  - Enforced architectural boundary: zero direct `ctx.fetch`, bare `fetch()`, or HTTP client imports in `packages/core/src/audits/`.
  - Created AST contract script `scripts/check-audit-boundaries.mjs` and added `"check:audit-boundaries"` script to `package.json`.
  - Created dedicated gatherer modules `gatherers/mcp.ts`, `gatherers/discovery.ts`, `gatherers/rsl.ts`, `gatherers/security.ts`, and `gatherers/author.ts` with WeakMap per-scan fetch caching.
  - Moved `_mcp-client.ts` out of `audits/` into `gatherers/mcp.ts`.
  - Refactored all 235 production audits across 8 categories to consume gatherers exclusively.
  - Updated `scripts/lib/requires-analysis.mjs` with gatherer evidence mappings.

- 9c0f4b8: refactor(core)!: perform four-way read of sitemaps and decline on absence

  An absent sitemap now returns `notApplicable` for `sitemap-lastmod` and `sitemap-absolute-urls` instead of failing the site for an unwritten document.

- a719d16: An informative check reports the score it measured. `toCheckResult` overwrote it with 0, so JSON and SDK consumers saw 0 for every informative check regardless of the measurement. `weight` stays 0 and keeps the check out of every sum; the score in the report changes.
- 64c23e7: One URL, One Score, The Origin Cached (Phase 5 of audit architecture migration):

  - Fixed `MAX_PAGES_PER_SCAN = 1` and `DEFAULT_SCAN_LIMIT = 1`, removing legacy multi-page discovery heuristics and regex guessers.
  - Scans now evaluate the exact target URL as the single page unit while preserving explicit page overrides (`options.pages`).
  - Introduced `OriginCache` module (`computeOriginCacheKey`, `shouldBypassOriginCache`, TTL eviction, and credential stripping) with versioned cache keys (`${origin}|${ORIGIN_EVIDENCE_VERSION}`).
  - Scans on the same origin reuse cached origin evidence (root files and homepage), making multi-page evaluations fast, isolated, and idempotent.
  - Authenticated scans (`Authorization`, `Cookie`, or basic-auth credentials) automatically bypass the shared origin cache to guarantee secret isolation.
  - Stamped `originEvidence` metadata (`origin`, `version`, `readAt`, `cached`) into `ScanReport`.
  - Added comprehensive unit tests in `packages/core/src/tests/origin-idempotence.test.ts` verifying all three Phase 5 gates: Idempotence across URLs, Cache Isolation & Credential Protection, and Version Invalidation.

- a719d16: The overall score weights each category by the mass it assessed. `runAudits` now sets `assessedMass` and `registryMass` on every category it builds, so `calculateOverallScore` no longer falls back to registry mass on every scan. A category that could assess little of its registry moves the overall score by what it assessed, as `conditions.coverage` already reported. Overall scores change on any site where a category's assessed mass differs from its registry mass, which is most sites.
- 111cdbf: Page type becomes consent (Phase 3 of audit architecture migration):

  - Added `ScanOptions.pageType?: PageType` and CLI `--page-type` flag.
  - Added `PageContext.pageTypeSource: 'declared' | 'detected'`.
  - Renamed `AuditMeta.applicablePageTypes` to `AuditMeta.pageTypes`.
  - Introduced runner scope function: typed audits matching detected page types run in `informative` mode (unscored); only user-declared page types authorize scoring.
  - Category mass calculations updated to use `assessedMass`.
  - Removed direct `page.pageType` accesses across all 17 audit sources.

- cebbba0: The Score States Its Conditions & The Warrant Expires (Phase 6 of audit architecture migration):

  - Added `conditions` to `ScanReport` and `ScanConditionsSchema`: transparently reports the target URL, page type (`declared` vs `detected`), origin evidence status (`cached` vs `fresh`, version, and `readAt`), evidence coverage breakdown (`registryMass`, `assessedMass`, `pageMass`, `originMass`, `gatedMass`), and unscored audit breakdown.
  - Updated all report renderers (`terminal`, `markdown`, `html`) to display the Scan Conditions block beside and beneath the headline score.
  - Implemented `scripts/sweep-audit-reviews.mjs` and scheduled GitHub workflow `.github/workflows/audit-review-sweep.yml` to track evidence dossiers older than 6 months (180 days).

- a719d16: The sitemap walk reads every sitemap robots.txt declares, and a broken sitemap is reported as broken.

  - Every `Sitemap:` line in robots.txt is read. The walk used to stop at the first file that parsed, so a site declaring three sitemaps was judged on one. The conventional paths (`/sitemap.xml`, `/sitemap-index.xml`, `/sitemap_index.xml`) are probed only when no declared sitemap answers, and the first that does is taken.
  - `readSitemap` follows the walk, not the first root file. A site whose only sitemap is a broken `/sitemap-index.xml`, or a broken file declared in robots.txt, now reads `malformed` instead of `absent`. `sitemap-exists`, `sitemap-lastmod` and `sitemap-absolute-urls` change verdict on such a site.
  - A sitemap index may no longer pull in a child from a parent domain. `foo.github.io` reads children on `foo.github.io` and its subdomains only, never on `github.io`.
  - `SitemapTree` gains `readableFiles` and `malformedFiles`; `collectSitemapEntries` gains `opts.fallbackRoots`.

- 5f612b6: A scan that could not read the site now runs no audit at all.

  The rule previously depended on separate mechanisms. The `requires` gate
  skipped 211 of 215 audits. The other four declared no requirements and checked
  the unread state inside `audit()`. In total, 42 audit files carried a local copy
  of that check, while 142 of 215 audits had no test that would catch a missing
  declaration.

  `planAudits` now applies the check once, above every audit's own `requires`, and
  `unreachable-contract.test.ts` holds the whole registry to it with no exemption
  list. The 42 copies are gone.

  What changes for a `runScan` caller: every audit on an unread scan now carries
  the runner's `na` stub. This replaces more than the four local `na`
  explanations. It also suppresses direct-audit WAF failures, cross-origin
  redirect failures, and plain-HTTP failures because none may verdict when the
  scan read no attributable site response. These changes affect the findings and
  any score derived from them. Each stub names the scan reason, for example
  `Not assessed: The homepage could not be fetched: ENOTFOUND.`

  What changes for an SDK caller: the `requires` gate in `planAudits` is now on by
  default. `PlanOptions.enforceEvidence` previously defaulted to `false`, so
  `planAudits(ctx, config)` ran audits without checking their declared evidence.
  Pass `{ enforceEvidence: false }` as the third argument to bypass only those
  `requires` checks. `runAudits` has no `PlanOptions` argument. A caller that needs
  that diagnostic mode first builds a plan with `planAudits`, then passes the
  precomputed plan as the fourth `runAudits` argument. Without a plan, `runAudits`
  uses the default gated plan.

  `runScan`'s `enforceEvidenceGate` option stays available as the explicit
  diagnostic opt-out for `requires`, and it already defaulted to `true`. Passing
  `false` never bypasses the unread-scan precondition. The only full bypass of
  every gate is a test-only helper that is not exported from the package.

### Minor Changes

- 67876d7: Hardened CSS selector escaping in parser and operability audits, eliminated false positives/negatives in WAF bot wall detector, and added true offline safety for corpus tests:

  - Exported and applied `escapeAttrValue` to prevent Cheerio syntax crashes when HTML attributes (such as form element IDs, `aria-controls`, `aria-describedby`, and `aria-labelledby`) contain quotes or backslashes.
  - Fixed 3 WAF classifier defects: prevented `attack-challenge-mode` prose from falsely tripping Kasada, prevented normal PerimeterX telemetry scripts on 200 OK pages from falsely tripping PerimeterX blocks, and added Akamai HTTP 200 soft-block detection for reference-numbered error pages.
  - Corrected corpus fixture kinds for `vercel-com-wall-200` (`page`), `walmart-com-wall-200` (`page`), and `tirerack-com-soft-block-200` (`wall`).
  - Hermetically stubbed DNS in corpus test suites, guaranteeing offline test reproducibility under `AL_SKIP_NETWORK=1`.
  - Resolved documented architectural debts in `docs/architecture/debt.md`.

- 1a20739: Scoped all root-file audits to require `unblocked-fetches`:

  - Updated `ORIGIN_ONLY_REQUIRES` in `scripts/lib/requires-analysis.mjs` to require `unblocked-fetches`, removing the blanket category drop in `access-crawl-control`.
  - Updated all 65 root-file and crawler-token audits across `access-crawl-control`, `agent-interfaces`, `machine-discovery`, and `operability-safety` to declare `unblocked-fetches`.
  - Guarantees that when a site is blocked by a bot wall or WAF at HTTP 200, all root-file audits gracefully decline with `notApplicable` rather than emitting false failure or warning verdicts.
  - Fixed emphasis regex in `dossier-public.test.ts` for Prettier formatting resilience.

- 18c3416: Hardened script typechecking, bot wall evidence gating, and API deprecation:

  - Added `tsconfig.scripts.json` and integrated script typechecking into root `pnpm typecheck`.
  - Corrected evidence requirements for `access-crawl-control/sensitive-paths` and `access-crawl-control/rsl-licensing-terms-conformance` to require `unblocked-fetches`, preventing false scored `fail` verdicts when a scan is blocked by a bot wall.
  - Marked `MAX_CONCURRENT_REQUESTS` in `constants.ts` as `@deprecated`.

### Patch Changes

- adf2bce: Consolidate legacy v1 audit map into canonical `docs/evidence/audit-map.json`, add automated rebuild and verification script (`pnpm check:audit-map`), and enrich `migration-map.json` notes.
- 5e9b931: Follow redirects in `machine-discovery/no-broken-links` so HTTP 3xx responses are not treated as broken, and guard `displayValue` and `explanation` against schema overflow in `Audit.toCheckResult`.
- a719d16: `conditions.pageType` describes the target URL. When the target did not answer 200 and a page override did, the first surviving page was the override and the conditions block described it under the target's URL. The page type now comes from the target's own entry, or from the explicit fallback when the target was not read.
- 4cce959: A failed fetch logs one warning line instead of the error object with its stack. The object is still there at `LOG_LEVEL=debug`. A scan of a walled site no longer prints a screen of frames per request.
- 8b5e768: Hardened corpus nightly scan workflow and site-list runner:

  - Sized the nightly site scan window against the 240-minute deadline (200 sites per run at the time; the curated list later made the window the whole list).
  - Added `--allow-partial` flag to `scripts/scan-site-list.ts` and enabled it in `.github/workflows/corpus-nightly.yml`, separating timeout capacity from invariant violations so partial runs complete with code 0 and preserve their uploaded summaries.

- 7dea552: Added `text-bearing-wall` to hostile-state contract suite:

  - Extended `NOTHING_OBTAINED` with a text-bearing HTTP 200 bot wall containing full site template navigation and branding (>50 words, >200 characters).
  - Proved that `planAudits` properly enforces the evidence gate across all 215 audits when faced with a text-rich interstitial bot wall, guaranteeing `notApplicable` verdicts rather than false findings.

- 85e77e1: Moved corpus analysis script from test suite to `scripts/analyze-corpus.ts`:

  - Migrated `packages/core/src/tests/analyze-corpus.test.ts` to `scripts/analyze-corpus.ts`.
  - Eliminates CI `ENOENT` failure caused by the test attempting to write an analysis report to a local workstation artifact path.
  - Removes 75 seconds of redundant corpus re-execution from vitest test runs while preserving on-demand corpus diagnostic reporting via `pnpm exec tsx scripts/analyze-corpus.ts`.

- 88cb080: Code hygiene and linter zero-warning hardening:

  - Configured `.oxlintrc.json` with ignore pattern for `.astro` templates (which are compiled and verified by `astro check`).
  - Resolved all unsafe optional chaining operations, redundant fallbacks in object spreads, and regex character escapes across core audits and test suites.
  - Removed unused imports and eliminated all compiler warnings in `content.config.ts`.
  - Brought `pnpm lint` and `pnpm typecheck` to 0 errors, 0 warnings, and 0 hints across the entire codebase.

- dcef5af: Resolve architecture debt item 1: accessibility audits on real-page corpus:

  - Added dedicated conformance test suite `packages/core/src/tests/a11y-corpus.test.ts`.
  - Exercises all 17 `A11yBackedAudit`s over representative real-world HTML documents across public sector, public health, forum, storefront, and SPA shell pages in ~3.2 s.
  - Proves schema compliance, node target findings on failures, and valid transitions between pass, fail, warn, and na states on real DOMs without inflating the 120 s runtime cap of `real-page-corpus.test.ts`.
  - Updated `docs/architecture/debt.md` closing debt item 1.

- 56ab5ea: Refactor audit source extraction to eliminate code duplication across contract tests and CI scripts:

  - Exported canonical `auditSourceFiles` and `declaredIds` helpers from `packages/core/src/tests/audit-sources.ts`.
  - Migrated `scripts/lib/requires-analysis.mjs` and `scripts/check-requires.mjs` to fully-typed TypeScript (`.ts`) consuming `audit-sources.ts`.
  - Eliminated 15 lines of duplicated filesystem traversal and regex extraction code.
  - Updated `docs/architecture/debt.md` closing the audit-sources reflection debt item.

- e86bf9a: Add corpus evidence gate test suite (`packages/core/src/tests/corpus-evidence-gate.test.ts`):

  - Exercises `buildScanEvidence()` and `planAudits()` over all 41 real-page fixtures in the corpus.
  - Proves real bot walls are classified as unjudgeable and run zero page-fed audits.
  - Proves real JavaScript shells gate `rendered-body` and skip text-reading audits.
  - Proves real content pages clear all evidence gates and plan runnable audits.
  - Closes the final standing debt item in `docs/architecture/debt.md`.

- a719d16: Audits no longer throw on a page whose JSON-LD carries an object-valued `@context` (`{ "@vocab": "https://schema.org/" }`). The deep node walk inherited that object into every child, then walked into it and stamped it with itself, recursing until the stack ran out. Two audits reported `[scanner] Audit error` on zapier.com instead of a result. The walk now treats `@context` as a vocabulary, not a node.
- a719d16: The live site corpus is curated. `sites.json` shrinks from 1913 blind entries to 414 categorised domains across 13 categories plus an unknown slice, with a smoke tier of two per category. A new `status.json` records what each domain did last time, and both live runners skip dead and robots-blocked domains by default. `pnpm corpus:status`, `pnpm corpus:probe` and `pnpm build:sites` maintain it. Scan output is unchanged; only test data and scripts move.
- a719d16: The origin cache is bounded and keyed by request headers. It sweeps expired entries on every write and drops the oldest when it holds more than `DEFAULT_ORIGIN_CACHE_MAX_ENTRIES` origins, so a long-lived process cannot grow it without limit. `computeOriginCacheKey` folds non-credential request headers into the key, so a scan with a bot user agent never reads what a default scan wrote. Credential headers still bypass the cache and never enter a key.
- a719d16: Origin evidence is delivered and cached in one order. The origin homepage a non-homepage scan fetched never reached the audits, and a homepage scan wrote `undefined` into the origin cache before repairing it, so whether a later scan of the origin saw a homepage depended on which URL was scanned first. The cache is now written after the page fetch, and `CheckContext.originEvidence` carries the origin, version, read time, cache status and homepage.
- 2cbdd13: Widen the oxlint surface from `correctness` alone to `correctness` plus
  `suspicious`, and add the `import` and `promise` plugins.

  `.oxlintrc.json` previously declared nothing but an ignore pattern, so oxlint
  ran its default set: the `correctness` category over the default plugins. The
  config now names the plugin list explicitly — `eslint`, `typescript`,
  `unicorn`, `oxc`, `import`, `promise` — enables `suspicious` as an error
  category, and turns on three rules that the categories leave off:
  `no-return-await`, `unicorn/no-unnecessary-await` and
  `unicorn/prefer-regexp-test`. Rule count rises from 96 to 113.

  The five findings the wider set surfaced are fixed, none of them behavioural:

  - `agent-interfaces/openapi-servers`, `operability-safety/engine/dom` and
    `operability-safety/engine/table` each imported one module twice. The second
    import in the two engine files carried a comment calling itself lazy; an ESM
    import is hoisted either way, so the comment described something the module
    graph never did. Merged into the single import at the top.
  - `getGaugeColor` in the HTML renderer was declared inside
    `generateHtmlReport` and captured nothing from it. Moved to module scope.
  - `isValidUrl` in the CLI constructed a `URL` purely for its throw. The
    construction is now `void`-marked so the intent reads as a parse probe.
  - `metaRefresh` in the a11y engine called `String#match` on a non-global regex
    and used only its truthiness. Now `RegExp#test`.

  `pnpm lint` stays at 0 errors and 0 warnings.

  `promise/prefer-await-to-then` was evaluated and left off: its 16 hits are
  almost all top-level `main().catch()` entry points, where `then`/`catch` is the
  correct shape. `import/no-cycle` was also left off; the a11y engine has 7
  deliberate cycles that need untangling before the rule can be an error.

- a719d16: Request header layers merge by case-insensitive name. A caller's `user-agent` or `authorization` in another casing was sent beside the scanner's own header as one joined value; it is now replaced. `mergeHeaders` and `setHeader` are exported from the fetcher.
- a719d16: Gatherer caches survive audit scoping. The runner hands every audit a scoped copy of the scan context, and the sixteen per-scan gatherer caches were keyed on that copy, so each audit missed the cache and repeated its fetch: three quarters of a scan's audit-time requests were duplicates. The copy now carries a `cacheOwner` stamp pointing at the scan's context, and every gatherer keys on it. One scan, one walk of the sitemap tree, one probe per feed.
- 4cce959: An unscored scan's reason names each cause once. Two evidence keys carried the same sentence when nothing was fetched, and the report read "The scan fetched no pages. The scan fetched no pages." on every walled site.

## 3.1.0

### Minor Changes

- 90d815b: A bot wall served at HTTP 200 is treated as a wall, not as the site's own
  markup. Nine checks stop reporting a verdict about a challenge page, and one
  starts reporting the wall.

  **What was wrong.** The attribution guard 36 audits consult,
  `scanReadTheSite()`, read `evidence.met['origin-reachable']` — "the response
  came from the host the user asked for, with a 2xx and an HTML content type". A
  Cloudflare managed challenge satisfies every part of that: it is served at HTTP
  200, `text/html`, from the requested host. `origin-reachable` is true, the
  interstitial arrives as a `PageContext`, and the audits read it as the owner's
  page. `unblocked-fetches` is the key that knows better, and nothing consulted
  it: `unblocked-fetches` is dropped from every `access-crawl-control` audit by
  design, since being refused is what that category reports.

  `scanReadTheSite()` now returns `evidence.judgeable` —
  `origin-reachable && unblocked-fetches` — which is the predicate the scan
  already used to decide whether to publish a score at all.

  **Measured**, released 3.0.0 to this release, on a scan of a site behind a
  Cloudflare managed challenge (HTTP 200, `text/html`, `cf-mitigated: challenge`,
  requested host), with the evidence gate on as every scan runs it:

  - **3 pass → na.** `no-blanket-block` (0.6), `crawl-delay` (informative) and
    `llms-full-txt` (informative) were reading the challenge page served at
    `/robots.txt` and `/llms-full.txt` and reporting what they found there as the
    site's.
  - **1 na → fail.** `no-bot-detection` names the firewall. It could not before:
    its own gate exemption is what makes the wall branch reachable, and that
    branch now runs on a 200 wall as it does on a 403.
  - **9 stay `na` and change their wording**, from the gate's "Not assessed: this
    scan has no … evidence" stub to the audit's own sentence naming the wall:
    `https-enabled`, `no-nofollow`, `no-redirect-chains`,
    `robots-ai-group-shadowing`, `robots-directives`, `descriptive-urls`,
    `language-attribute`, `server-responsiveness` and
    `third-party-dom-write-blast-radius`.

  The scan reports no overall score on that state before and after — `judgeable`
  was already false there, and the gated evidence-mass share is 0.643 before and
  0.599 after, both far past the 0.35 threshold. What changes is the checks
  inside the categories: `access-crawl-control` moves 52 → 46 on that state.

  Two verdicts this change specifically prevents, both measured on the same
  state and neither ever released: `robots-directives` reporting **"1 content
  page(s) carry a blocking robots directive, including the homepage"** at
  critical priority, and `no-nofollow` reporting **"All 1 scanned page(s) have
  nofollow directives"**. The `<meta name="robots" content="noindex,nofollow">`
  they were reading is Cloudflare's, on the interstitial — the corpus fixtures
  `stackoverflow-thread-wall` and `ebay-com-category-wall` both carry it. Those
  two audits dropped `rendered-body` in this release, and `origin-reachable` was
  all the protection they had left.

  `operability-safety/ghost-clickable-element-ratio` gains the same guard. Its
  survey counted the challenge page's one `role="main"` wrapper as a semantic
  click target and passed the interstitial at a ratio of 1.00. No released
  verdict moves — it declares every evidence key, so the gate already skipped it
  there — and the guard is what makes it correct when it is called directly.

  **The same wall, with a body.** A wall that answers 200 does not have to
  answer with an empty page. A site-templated one — the corpus holds eBay's,
  which is eBay's own error template — renders enough prose that `rendered-body`
  and `sample-adequate` are met, and then the gate lets through every audit whose
  `requires` is satisfied by an origin that answered. `unblocked-fetches` is
  dropped from every `access-crawl-control` audit by design, so on that wall the
  category ran against markup and headers the wall attached: the site's head
  fragment, kept by the edge, and the site-wide response headers its edge rules
  add to every response.

  Five more checks now decline there, each measured merge-base to this release on
  a text-rich HTTP 200 wall carrying a self-referential canonical, a
  `Content-Usage: train-ai=n` header and a `tdm-reservation: 1` header:

  - **`canonical` (1.0), pass → na.** "All 1 page(s) declare a canonical URL that
    resolves to themselves" — about a canonical the site's template left on the
    interstitial.
  - **`aipref-content-usage-declaration-validity` (0.6), pass → na**, and
    **`ai-usage-signal-coherence-across-channels` (0.6), pass → na.** Both
    validated the edge's own `Content-Usage` header as this site's declaration;
    the second added that its channels agreed, which is what a wall answering
    every path identically will always look like.
  - **`tdm-rep` (informative), pass → na**, and **`ai-content-declaration`
    (informative), pass → na.** Same header, same wall.

  Counting the checks that already declined on the empty-bodied wall, 13 verdicts
  move on that state between the merge base and this release, and its
  `access-crawl-control` score goes from 57 to 46.

  `machine-discovery/no-broken-ai-endpoints` (1.0) is fixed in the same pass and
  for the same reason, without a guard: it answered "All 0 AI endpoint URL(s) are
  reachable" whenever every URL it collected was refused by the SSRF gate — a
  pass for a census that never ran. On the wall, the wall's own markup was where
  the URL came from. It now warns and says how many URLs it could not request.

  **How this is kept true.** `packages/core/src/tests/hostile-states.ts` gains a
  sixth state: a Cloudflare managed challenge at HTTP 200 from the requested
  host, with the WAF verdict derived from the real `detectWafProtection` rather
  than stated. It joins the nothing-obtained tier, where no audit may return
  `pass`. Written before the fix, it convicted 14 audits; 13 were fixed by the
  predicate and the fourteenth by the guard above.

  That state now carries what a real 200 wall carries — the head fragment and the
  site-wide response headers the edge keeps attaching — which is what convicted
  the five checks above and `no-broken-ai-endpoints`. The contract suite's
  exemption allowlist is still empty.

  The shell tier of the same suite stopped guessing which audits it must hold.
  It filtered on the literal string `fetchResult.body`, which missed
  `third-party-dom-write-blast-radius`: it censuses origins through the parsed
  DOM, dropped `rendered-body` in this release, and grew a guard nothing checked.
  Every audit exempted from `rendered-body` now declares what a shell proves
  about it — `envelope` for the ones reading the `lang` attribute, a robots meta
  tag or TTFB, which a shell serves whole, and `body` for the ones whose "found
  nothing" depends on a rendered document. An exemption added without that
  declaration fails the suite.

- 90d815b: A scan can bring its own undici dispatcher, so a caller can bound how many
  connections it opens per origin.

  `ScanOptions` gains `dispatcher`, `createFetcher` takes an optional
  `{ dispatcher }`, and `boundedDispatcher(connections)` is exported for callers
  that would rather not depend on undici to express one line of politeness.

  Nothing changes for a caller that passes none. The scanner keeps its shared
  `new Agent()`, whose per-origin connection count is unlimited: a scan issues its
  ~28 root-file requests in one `Promise.all` and then up to five pages in
  parallel, and for a site owner scanning their own site finishing quickly is the
  right trade.

  It is the wrong trade for a caller scanning origins that did not invite it. That
  28-socket burst is what a per-IP WAF counts, and the nightly corpus job
  (`scripts/scan-site-list.ts`) now passes `boundedDispatcher(2)` so the 400
  strangers in a night's window each see at most two connections at a time.

  **A bounded dispatcher alone measures the wrong thing**, which is why
  `ScanOptions` and `createFetcher` also gain `maxConcurrent`. `Agent({
connections: 2 })` accepts all 26 root-file requests the scan fires in one
  `Promise.all` and queues 24 of them inside undici — while the 10-second
  per-request deadline and the `ttfbMs` clock both start when `fetch()` is
  called. On an origin averaging more than ~770 ms per file the tail aborts on
  the scanner's own queue and the report records those root files as unreachable,
  and the same queueing inflates `ttfbMs` for the later sampled pages and the
  UA-parity refetches — enough to move `content-extraction/server-responsiveness`,
  which bands at 800 ms and 2500 ms, on a healthy origin.

  `maxConcurrent` holds a request in a FIFO queue in front of the fetcher, before
  either clock starts, so what the deadline and `ttfbMs` measure is the origin.
  The library's own default is unchanged: omit it and every request is issued as
  it arrives, with the timeout it always had. The nightly job passes it alongside
  the dispatcher, at the same number, so a bounded run never queues inside undici.

  `ScanOptions` also gains `robotsTxt`, a `robots.txt` response the caller
  already holds, used in place of fetching it again. It is for a caller that must
  read the file before it decides to scan at all — the nightly job asks
  permission first, and without this every site it visits is asked twice for the
  one file its owner watches. It must be the response to `<baseUrl>/robots.txt`
  fetched with this scanner's own user agent; a caller that passes something else
  makes the scan judge a file it was not served. Omitted, the scan fetches it as
  before.

- 90d815b: Audits no longer report a verdict about a response the scan cannot attribute to
  the site, and four audits whose subject is the failed response can now reach the
  finding they exist for.

  **Why any of this changed.** `ctx.pages` was never "this site's pages". The
  orchestrator admits any response that answered 200 with a body — no
  content-type gate, no attribution check — so a domain broker's parking page
  reached through a temporary redirect, and a PDF served at the homepage, both
  arrive as a `PageContext` an audit reads as though the site had written it.
  `ctx.rootFiles` is the same: a parking host answers every path, so
  `/robots.txt` and `/llms-full.txt` come back 200 and belong to the broker. On a
  walled or throttled origin there is nothing at all, and an audit looping an
  empty list found no fault and said so.

  **36 audits now decline instead.** Each already named `origin-reachable` in its
  `requires` and then assumed the answer. They now read it, via new
  `scanReadTheSite()` and `unreadSiteReason()` in `scan-evidence`, and return
  `notApplicable` carrying the gate's own reason.

  Measured with the gate held open — the contract suite calls every audit
  directly, which is what a caller passing `enforceEvidenceGate: false` gets —
  across the five nothing-obtained scan states: **90 pass → na**, **33 fail →
  na**, **9 warn → na**. Those are the vacuous congratulations and the invented
  faults this work set out to remove: "no `lang` attribute" on a page that never
  arrived, "no llms-full.txt" on a scan that was refused.

  **Almost none of that is visible in a released report, and this is the honest
  version of a claim an earlier draft of this changeset got wrong.** The evidence
  gate has been on for every scan since 3.0.0, and in each of these states it
  already skipped those audits before they ran: the same `na`, tagged
  `skipped:no-evidence`, with a different sentence attached. What actually moves
  in a report, measured 3.0.0 to this release with the gate on, is seven cells
  across the five states:

  - **4 na → fail.** `no-bot-detection` on a 403 wall and on a 200 challenge,
    `no-blocking-captcha` on a 403 wall, `no-redirect-chains` on a scan
    redirected to another domain. These are the findings recovered below.
  - **3 pass → na**, all on a 200 bot challenge, and all from the predicate
    change described in the sibling changeset about a wall served at 200.
  - **18 cells keep the status `na` and change their wording**, from the gate's
    "Not assessed: this scan has no … evidence" stub to the audit's own sentence.

  An `na` leaves the score denominator either way, so what a walled or parked
  scan reports is unchanged in shape: fewer scored checks, and no overall score.

  **Four audits gain a finding they could not previously reach.** `origin-reachable`
  is denied by exactly the conditions these audits report, so
  `planAudits({ enforceEvidence: true })` — on by default since 3.0.0 — was
  skipping them before they ran. The wall-reporting `fail` released in 3.0.0 was
  unreachable for the 403 that produces it. Their `requires` and their entries in
  `GATE_EXEMPTIONS` now drop `origin-reachable`:

  - `operability-safety/no-blocking-captcha` and
    `access-crawl-control/no-bot-detection` now **fail** a 403-walled scan and
    name the firewall, where both previously reported `na`.
  - `access-crawl-control/no-redirect-chains` now **fails** a scan redirected to
    another domain and names the hop. Leaving the site is what denies
    `origin-reachable`, so the one audit whose subject is the redirect was the one
    silenced by it.
  - `access-crawl-control/https-enabled` still **fails** a plain-HTTP site whose
    homepage never answered: the scheme is proven by the request. Its
    "Site uses HTTPS but homepage returned status unknown. Possible TLS or server
    error" warn is gone for a scan with no attributable homepage — the
    orchestrator only admits pages that answered 200, so that branch could never
    name a status, and on a bot wall it named a fault that does not exist. That
    branch is now reached in one state, and it says what that state is: the
    homepage answered over HTTPS and the response carried no document, so nothing
    could be read over a connection that was itself fine. It names no status:
    `origin-reachable` accepts any 2xx while the orchestrator admits a page only
    at 200, so a homepage answering 204, 203 or 206 lands there too, and the
    audit holds no homepage response to read the real status from.

  `GATE_EXEMPTIONS` also had a dead key: the entry for `no-bot-detection` was
  filed under `operability-safety/`, a category that does not hold it, so it had
  been matching nothing.

  `content-extraction/server-rendered` is unchanged: its exemption was already
  correct, and the client-rendered shell it reports still meets `origin-reachable`.

  **How this is now kept true.** A registry-driven suite,
  `hostile-state-contract.test.ts`, runs every registered audit against the five
  nothing-obtained states and forbids `pass`. Its exemption allowlist is empty.
  Per-audit tests pin the ordering for the five audits whose subject is the
  failed response, so a guard placed above their wall branch fails the build.

- 90d815b: A page-reading audit no longer congratulates a site whose page rendered no
  text, and eight audits that never needed rendered text stop claiming they do.

  **What a JS shell is, and why it is not an empty scan.** The page arrives from
  the right host, with a 200, a complete `<head>`, real headers and root files
  that fetch and parse. What it withholds is the rendered document: the tables,
  figures, headings, links, forms and accessible names an audit walks. An audit
  whose population lives in the body therefore finds none of it and, unguarded,
  reports the absence as cleanliness — "no data tables found", "no fake headings
  detected", "no link changes state when it is fetched" — about a body holding
  one empty `<div>`. The measured case is `gymshark.com`, whose `<body>` carries
  one word.

  **Eleven audits now decline instead.** `scan-evidence` gains
  `scanReadPageText()` and `unreadPageTextReason()`, and each audit consults them
  in the branch where it would otherwise have said "found nothing, so nothing is
  wrong":

  - `content-extraction/data-tables`, `content-extraction/figure-figcaption`,
    `content-extraction/fake-headings`,
    `answer-readiness/content-without-clickthrough`,
    `operability-safety/aria-layer-injection-scan`,
    `operability-safety/unicode-covert-channel-scan` and
    `operability-safety/unsafe-agent-triggerable-affordances` return
    `notApplicable` on a page that served no readable text. **7 pass → na**
    when the audit is called on the shell scan state; no other verdict moves.
  - `access-crawl-control/no-bot-detection` and
    `operability-safety/no-blocking-captcha` do the same, and theirs is the one
    pair a user sees change on an ordinary client-rendered scan — see below.
  - `answer-readiness/unique-meta` returned `pass` while its message read
    "uniqueness check not applicable". It now returns `notApplicable` whenever
    the scan holds fewer than two distinct canonical pages — **pass → na on every
    such scan**, not only on a shell. Its dossier's 2026-08-20 code review had
    already recorded this fix as needed.
  - `operability-safety/third-party-dom-write-blast-radius` declines a
    zero-origin census on a page that served no readable text. It is one of the
    two whose guard runs under the evidence gate — see below.

  **Two weight-1.0 vacuous passes on every client-rendered site.**
  `no-bot-detection` and `no-blocking-captcha` both decide by substring search
  over `page.fetchResult.body`. A shell's body is a mount point and a bundle, so
  both found nothing and said so: `pass "No aggressive bot-detection scripts
found on scanned pages."` and `pass "No blocking CAPTCHA scripts detected on
scanned pages."` — about sites whose Turnstile loader is inside the bundle and
  whose forms do not exist in the markup at all. Neither is gated out of that
  state: both declare `requires: []` so their wall branch stays reachable behind
  a 403, which means the gate cannot decline the case for them.

  Both now return `notApplicable` when the scanned page served no readable text.
  The wall and detection branches still run first, so a 403 is still reported and
  a shell that ships a challenge loader statically is still reported.
  `no-blocking-captcha` was the only `operability-safety` check that scored on a
  shell, so that category's score on such a scan moves **100 → 0** — which is
  what `calculateCategoryScore` returns when a category has nothing assessed, not
  a judgement about the site. A shell scan carries no overall score either way.

  **Eight audits drop `rendered-body` and `sample-adequate` from `requires`, and
  that is a scoring change on client-rendered scans.** `check-requires` derives
  those keys from the source touching `ctx.pages`, but these read the response
  envelope — head markup, response headers, robots.txt, transport timing, the
  URL, the script and frame origins — all of which a shell serves in full. Each
  is recorded as a gate exemption with its reason:
  `access-crawl-control/no-nofollow`, `access-crawl-control/robots-directives`
  and `access-crawl-control/robots-ai-group-shadowing` become
  `['origin-reachable']`; `access-crawl-control/no-redirect-chains` becomes `[]`;
  `content-extraction/language-attribute`,
  `content-extraction/server-responsiveness`,
  `answer-readiness/descriptive-urls` and
  `operability-safety/third-party-dom-write-blast-radius` become
  `['origin-reachable', 'unblocked-fetches']`.

  **Measured**, released 3.0.0 to this release, over all 215 audits on the shell
  scan state with the evidence gate on — which is how every scan runs:

  - runnable **54 → 64**, skipped **161 → 151**
  - report-wide statuses **5 pass → 12 pass**, **184 na → 177 na**; fail (11) and
    warn (15) unchanged
  - category math on that state: `content-extraction` **0 → 73**,
    `access-crawl-control` **59 → 69**, `operability-safety` **100 → 0**, and the
    weighted roll-up **48 → 46**

  **Ten audits widen onto a shell scan, and one narrows.** The ten stop being
  skipped before they run. Eight of them then report — `https-enabled`,
  `no-nofollow`, `no-redirect-chains`, `robots-ai-group-shadowing`,
  `robots-directives`, `language-attribute` (all weight 1.0),
  `server-responsiveness` (0.6) and `descriptive-urls` (informative), every one
  of them `pass` on the measured shell. The other two enter the run and decline
  their own empty result, so they add no credit:
  `third-party-dom-write-blast-radius` (0.6) and `no-bot-detection` (1.0).
  `https-enabled` and `no-bot-detection` widen for a different reason from the
  other eight — their `requires` dropped `origin-reachable` so their wall
  findings could be reached — and they are the pair the sibling changeset
  describes only in the walled direction. The one that narrows is
  `no-blocking-captcha`, `pass → na`.

  **A shell scan still reports no overall score, before and after.** The 48 → 46
  above is the category roll-up, not what a user sees: a shell gates 0.578 of the
  registry's evidence mass, over `GATED_MASS_UNSCORED_THRESHOLD`, so the report
  carries `overallScore: null` and `scoreTier: null` either way. What a user sees
  change is inside the categories — nine checks that read "not assessed" now
  report, seven of them scoring, and one that scored now reads "not assessed" —
  and one number in the scan validity block. `ScanValidity` carries no ratio
  field, so that share reaches a user only as the percentage inside
  `unscoredReason`: **"could not feed 64% of the registry's evidence mass"**
  becomes **"…58%"**, because the ten take 8.2 of the registry's 134.0
  non-informative mass out of the gated set. It stays far above the 0.35
  threshold, so the null score is not at risk. What they report is true of what
  the site served; what changed is that the scan stops withholding it.

  `third-party-dom-write-blast-radius` keeps a guard for the half a shell cannot
  support: same-origin resources are discarded from the census, a shell's script
  tags are its own bundle, and the vendors an agent meets are injected by that
  bundle at runtime — which its own `found` string already says the census does
  not count. A zero-origin census on a page that served no readable text returns
  `notApplicable` rather than certifying that nothing but the site writes what an
  agent reads. Every origin the served HTML does name is still reported.

  The seven guards in the first group are not visible in a gated scan of a
  shell — those audits still declare `rendered-body`, so the gate skips them
  before `audit()` runs, and no production report reaches either their guard or
  the reporting branches above it. What the guard buys is a correct verdict when
  the audit is called directly, which is how the contract suite calls it, and
  when a caller sets `enforceEvidenceGate: false`. The ordering within each — an
  instruction planted in a shell's `<title>` or `og:*` value still fails
  `aria-layer-injection-scan`, a Unicode Tags run in a robots.txt served beside a
  shell still fails `unicode-covert-channel-scan` — is pinned by tests and is
  what those audits do under a direct call, not what a gated scan reports.
  `unique-meta`'s change is the one in that group with no such condition: it
  moves on every scan holding fewer than two distinct canonical pages.

  Found by `packages/core/src/tests/hostile-state-contract.test.ts`, which runs
  every audit that reads a scanned page against a shell built from the real
  `buildScanEvidence` and forbids `pass`. It selects that population from the
  source rather than from `requires`: an audit exempted from `rendered-body`
  because its subject is the wall was, by declaration alone, excused from the one
  test that would have caught its vacuous pass — which is exactly how
  `no-bot-detection` and `no-blocking-captcha` shipped theirs.

- 90d815b: `answer-readiness/extractor-survival-recall` reports a verdict on pages whose
  structured data contains a bracket, instead of reporting nothing at all.

  **What it did.** The audit measures which of a page's key spans survive the
  extractors an answer engine uses. One of those spans is a JSON-LD string the
  prose repeats, and to name the element it lives in the audit built a CSS
  selector out of the string itself: `:contains("<the first 40 characters>")`.
  Page content is not a selector. gov.uk publishes the service name "Register
  your vehicle as off the road (SORN)", and 40 characters in the closing bracket
  is gone, so css-what threw `Parenthesis not matched` before the audit ever
  reached a verdict. A throw is not a verdict: the scan runner replaces the
  result with a `scan-error` stub, so a page the audit had already measured got
  no report at all — no pass, no fail, nothing for the site owner to act on.
  Brackets, quotes and backslashes are ordinary things for a site to publish, so
  the lookup no longer builds a selector: it walks the DOM in reverse and takes
  the last element whose text carries the string, which is what the selector was
  asked for.

  **Measured.** Over the 41 real-page fixtures in
  `packages/core/test-data/corpus/real/`, running all 215 registered audits
  against each: one throw before, none after. The single fixture affected _by
  this fix_ is `gov-uk-vehicle-tax`, whose verdict moves `scan-error` → `fail` —
  the audit now says what it found. No other audit changed by this fix moves on
  any fixture.

  One other cell moves across the same corpus, from a different change in this
  release and disclosed in its own changeset: `answer-readiness/unique-meta`
  moves **pass → na on 41 of 41 fixtures**, because a one-page scan holds fewer
  than two distinct canonical pages and the audit no longer reports `pass` with a
  message that reads "uniqueness check not applicable". Whoever regenerates this
  snapshot should expect exactly those 42 cells to move against 3.0.0 and nothing
  else.

  Scores move only for a page in that shape. `scan-error` scored nothing, so a
  site publishing bracketed structured data now carries this audit's weight
  (grade B, 0.6) in its answer-readiness score for the first time, in whichever
  direction the audit's real verdict falls.

## 3.0.0

### Major Changes

- 13082c6: Every audit now receives the scan's evidence record.

  `CheckContext` gains a required `evidence` field, built once per scan before
  any audit runs. It records whether the origin answered, whether anything
  blocked the scan, which fetched pages served readable text, and which page
  types are usable. Nothing is gated on it yet — audits that want it can read it.

  The field is required rather than optional on purpose: an optional field fails
  open, and a caller that forgets it is exactly the silent-nothing verdict the
  record exists to remove. Code that builds a `CheckContext` by hand must pass
  one; `allEvidenceMet()` is exported for callers that do not exercise the gate.

- 13082c6: A scan that saw too little now says so, instead of scoring the site anyway.

  **The gate is on.** An audit whose required evidence the scan never obtained is
  skipped, reports `na` tagged `skipped:no-evidence` with the reason attached, and
  is never constructed. Pass `enforceEvidenceGate: false` to `runScan` to run
  every audit regardless.

  **The score can be absent.** `ScanReport.overallScore` and `scoreTier` are now
  `number | null` and `ScoreTier | null`. They are null when the scan never
  reached the site, was refused, or lost so much of the registry's evidence mass
  to the gate that what remains is not a reading of the site. The report carries a
  new `scanValidity` block saying which evidence classes were obtained, why the
  missing ones are missing, and — when suppressed — why there is no score. Every
  surface renders that as "Not scored" with the reason, never as `0`.

  **Two audits stop lying about being blocked.** `no-blocking-captcha` reported a
  pass on a site that walled the scanner: it looked for CAPTCHA markup in pages it
  never received. It now fails and names the wall, and returns `notApplicable`
  when no page was fetched. A rate limit is excluded — that is the scan asking too
  fast, not the site refusing agents.

  **A homepage 429 is retried once**, after `Retry-After` when the site sends one,
  before the scan concludes it was blocked.

  **`na` no longer leaks into `recommendations`.** Core now filters to `fail` and
  `warn`, which is what `packages/report` always did.

- 13082c6: `content-extraction/server-rendered` now judges every fetched page, not just
  the first.

  The audit reads the per-page record the scan already built and reports a ratio:
  pass when every page served readable text, warn when some did not (the empty
  URLs are listed in `details.emptyPages`), fail at critical priority when none
  did. Its `message` and `found` strings changed shape accordingly.

  A scan that fetched no page reports `notApplicable` instead of `warn`. Warning
  was a claim about the site; the truth is that nothing was seen.

- 13082c6: The text metric behind `content-extraction/server-rendered` now reads the served HTML body instead of the first `<main>` element.

  The audit used to measure `getMainContentText`, which returns a page's main content region. That helper took the first `<main>` whenever any existed, so a site that ships an empty `<main>` wrapper, or several `<main>` elements of which the first is a stub, was measured as serving no content at all. Two real storefronts in the benchmark were failed at critical priority on that basis: one with a single empty `<main>` and 194 words elsewhere in its body, one with four `<main>` elements the first of which held 49 characters. Both now pass.

  The audit reads a new exported helper, `getRenderedText`, which returns the whole `<body>` minus `script`, `style`, `noscript` and `template`. Its word count comes from that same text. The pass threshold is unchanged: more than 50 words or more than 200 characters.

  `getMainContentText` keeps its job of describing the main content region, with its selection corrected. Among several `<main>` elements it now returns the one holding the most text rather than the first, and it falls back to `<body>` only when no `<main>` holds any text. A `<main>` inside a `<template>` is never counted: the page does not render it. Pages with a single non-empty `<main>` are measured exactly as before, so navigation, headers and footers stay out of the content audits that read it — dates, numbers, unique data, publication dates, content depth, hydration payload share and the user-agent parity gatherer.

  The `<body>` fallback is the one place that changes for those audits. A page whose every `<main>` is empty used to measure as zero words; it now measures its body text, page chrome included. That is the correction `velasca.com` needed, and it is also why a chrome-only shell can now clear a word-count threshold it used to fail. `answer-readiness/content-without-clickthrough` carried a private copy of the old first-`<main>` rule and now reads the shared helper, so it stops warning about low content on pages whose real content sits in a later `<main>`.

  Scan output changes for any site whose `<main>` is empty or fragmented: it stops being reported as serving no content.

### Minor Changes

- 13082c6: Audits declare which scan evidence they need, and a scan can act on it.

  `AuditMeta` gains `requires`: the classes of evidence an audit needs to say
  anything true. An audit that reads the sampled pages — directly or through a
  page-fed gatherer — needs all four; one that reads only root files needs the
  origin to have answered. Of 215 registered audits, 161 are page-fed.

  `scripts/check-requires.mjs` (`pnpm check:requires`, wired into CI) proves each
  declaration against what the source actually reads, and fails the build when a
  new gatherer is not classified. Audits whose subject _is_ the missing evidence —
  `server-rendered`, `no-blocking-captcha`, `no-bot-detection` and the
  `access-crawl-control` category — are exempt through an allowlist, not through
  a missing rule.

  The gate itself is off by default. `runScan({ enforceEvidenceGate: true })`
  turns it on: an audit the scan cannot feed reports `na` tagged
  `skipped:no-evidence`, with the reason attached, and is never constructed.
  `AuditTrace.outcome` gains `'gated'` for those.

- 13082c6: `FetchResult` now records the redirect chain it walked.

  Each hop carries its status, the URL it left and the URL it went to. `finalUrl`
  alone cannot say whether a host change was permanent: a scan has to tell a
  domain migration (301/308) from a temporary hop to somebody else's domain, and
  only the per-hop status answers that.

  The field is optional and absent when the response was not a redirect, so
  nothing that reads a `FetchResult` today changes.

## 2.0.0

### Major Changes

- 3d23272: `access-crawl-control/agent-governance` no longer fails a site whose
  robots.txt names no AI agents but grants access through its catch-all group.

  RFC 9309 §2.2.1 makes a crawler obey the group matching its own product token
  and fall back to `*` only when no such group exists, so an open catch-all
  already grants every named agent the full access that writing the groups out
  would. The audit's own evidence recorded this and stated that the grade
  "does not support the audit's pass criterion"; the rule now matches the
  standard it cites.

  The audit still fails a blanket block with no per-agent exceptions, which is
  the one case the sources support: the fallback carries that block onto the
  live retrieval agents as well.

- 3d23272: `agent-interfaces/agents-json` no longer fails a site for not serving
  `/.well-known/agents.json`, and no longer reports any parseable JSON at that
  path as adoption.

  The audit's own evidence records `Consumers: none-known` and recommends
  deleting the signal: the agents.json specification never moved past v0.1.0, its
  repository has been dormant since 2025-08-21, both of its project domains are
  offline, and the path is absent from the IANA Well-Known URIs registry. The
  audit nonetheless failed every site at medium priority and prescribed a schema
  (`protocols`, `authentication`, `rate_limits`, `endpoints`) that no agents.json
  consumer can read, behind a documentation link whose domain no longer resolves.
  Anyone who followed that advice wrote an unusable file.

  Absence is now reported as not-applicable, which leaves it out of scoring
  entirely. A published file is validated against the shape the specification
  actually defines — an `info` object plus a `sources` or `flows` array — so `[]`,
  `{}` and unrelated config files no longer pass. A path answering HTTP 200 with
  the site's HTML shell is named as what it is, a well-known path claiming
  adoption the site does not have, rather than reported as invalid JSON; a clean
  404 is treated as honest and is never penalised. A valid document served with a
  `text/html` content type gets its own, milder warning about the media type
  instead of being accused of containing HTML. The audit can no longer return a
  failure of any kind, its default priority drops from medium to low, and the
  remediation snippet and documentation link now point at the real specification.

  No score moves in either direction: the audit was already informative at weight
  0, and the evidence does not support raising it — grade C carries no scoring
  weight under the evidence policy. What changes is what reports say. Every
  scanned site without the file loses an `agents.json` failure row, and any site
  publishing placeholder JSON at that path loses a pass it should never have had.

- 3d23272: `access-crawl-control/anthropic-ai` now scores ClaudeBot only, and scores the access robots.txt grants rather than the shape of the file.

  The check used to treat `anthropic-ai` and `ClaudeBot` as one bot family and pass if either token was allowed. Its own evidence never supported that. Anthropic's current crawler documentation names only ClaudeBot, Claude-User and Claude-SearchBot; the audit's research grades the legacy `anthropic-ai` token C with no known consumer and states that no points should be awarded or deducted for it. The combination rule moved points in both directions anyway: a site with `User-agent: anthropic-ai` / `Allow: /` beside `User-agent: ClaudeBot` / `Disallow: /` scored full marks while Anthropic's only documented training crawler was completely blocked, and a stale legacy-only `Disallow: /` line produced a high-priority failure on a site ClaudeBot was free to crawl.

  ClaudeBot alone now decides the result for this audit. A `User-agent: anthropic-ai` or `User-agent: Claude-Web` group is still detected and reported — the result carries a note saying the group is not a documented Anthropic access control, and `details.legacyTokens` lists what was found — but it no longer moves this audit's status or score in either direction. Note that `access-crawl-control/agent-governance` still recognises the legacy spelling when it counts named training crawlers; that is tracked separately in its own dossier.

  The pass condition changed at the same time, for the same reason `access-crawl-control/meta-external-agent` changed earlier: the grade-A evidence is that Anthropic honours robots.txt, which is a fact about whether a disallow takes effect, not about whether a group names the token. Under RFC 9309 §2.2.1 an open catch-all grants a named crawler exactly the access a named group would, so both now pass. The `warn` band is gone.

  **Which direction scores move.** Most sites go up. Any site whose robots.txt leaves ClaudeBot able to fetch `/` — through its own group, through an open `User-agent: *` group, or because no group applies to it — now scores 1.0 where an unnamed crawler previously took 0.5. Sites that block ClaudeBot still score 0, but the failure drops from `high` priority to `medium`, and its text no longer claims the block costs you visibility in AI search: Cloudflare Radar measures Anthropic's crawl-to-refer ratio at roughly 50,000:1, so what a block actually costs is inclusion in the training corpus. Sites that score 0 solely because of a stale `User-agent: anthropic-ai` / `Disallow: /` line, with ClaudeBot unrestricted, now pass. Sites that scored 1.0 on an `anthropic-ai` allow while blocking ClaudeBot now fail, which is the result that was always correct.

  Sites that serve no robots.txt, serve a non-200, serve an empty body, or serve an HTML error page at `/robots.txt` are now **not applicable** instead of `warn`. A not-applicable check is excluded from scoring entirely, so the access-crawl-control category score for those sites is computed over one fewer check rather than being dragged toward 0.5 by a fact about a missing file.

  The audit id, `access-crawl-control/anthropic-ai`, is unchanged, so nothing referencing it breaks. Its title, description and fix guidance now lead with ClaudeBot.

- 3d23272: `content-extraction/image-alt-text` now measures the accessible name rather than
  the `alt` attribute alone.

  The audit's grade A rests on a standard: accname ranks `aria-labelledby` and
  `aria-label` _above_ `alt` as text-alternative sources, and HTML-AAM maps
  `title` below it. The rule tested only for a non-empty `alt`, so it failed
  images that carry an accessible name by the very document the grade cites. An
  `<img aria-label="Sales by quarter">` was scored as a missing alternative at
  weight 1.0.

  Coverage is now computed over `aria-labelledby` (ids resolved against the page),
  `aria-label`, `alt` and `title`, in that order. Three further changes, each
  asked for by the audit's own recorded review:

  - Images marked `aria-hidden="true"` leave the denominator. They are not in the
    accessibility tree, so no snapshot consumer can see them.
  - A site with no images needing a name is reported not-applicable instead of
    passing. The old rule handed a free scored 1.0 to image-free pages and to
    every client-rendered site whose served HTML carries no `<img>`.
  - Warnings and failures name the worst offending page URLs and carry the worst
    page's URL on the result. Coverage is pooled across pages, so one gallery page
    could sink a site with no indication of where the problem was.

  A global ARIA name defeats a decorative marker: `<img alt="" aria-label="…">`
  counts as a named image. `title` does not — it names an image that already
  counts, but does not pull a decorative one back into the denominator.

  The description and failure copy no longer claim that "Most AI agents are
  text-only and rely entirely on alt text" or that missing alt text makes content
  "invisible to AI systems". The audit's own counter-evidence rejects that: the
  grade rests on Google's explicit statement about Google Images plus the
  accessibility-tree snapshot consumers, not on a general claim about all AI.

  Sites using ARIA naming or `title` stop failing. Image-free and all-decorative
  sites leave the category denominator instead of collecting a free full mark.
  Grade, tier and weight are unchanged at A, scored, 1.0.

  `extractImages` gains three optional fields — `ariaLabel`, `ariaLabelledby` and
  `title`. Additive; no existing field changes.

- 3d23272: The two scored `llms.txt` audits are re-graded to C / informative / weight 0
  after a fresh evidence sweep. `machine-discovery/llms-txt-exists` moves from
  A / scored / 1.0 and `machine-discovery/llms-txt-links-valid` from
  B / scored / 0.6, so 1.6 of weight leaves the scored set and every site's
  machine-discovery and overall score is recomputed against it.

  `docs/evidence/policy.md` already used llms.txt existence as its worked example
  of grade **C** — "published widely, no documented consumer, Google states Search
  ignores it" — while the audit shipped grade A. The sweep asked which of the two
  was wrong. It was the audits.

  No AI vendor documents a consumer of `/llms.txt`. Checked and empty across
  Anthropic, OpenAI, Google, Perplexity, Mistral, Meta, xAI, Microsoft, Cursor and
  Cloudflare, plus llmstxt.org v2, the IANA Well-Known URIs and Link Relations
  registries, and the IETF Datatracker. Six of those vendors publish an llms.txt
  for their own documentation; none documents reading one, and that distinction is
  what the A collapsed. Google Search Central, updated 2026-07-10, still states
  that Search does not use the file. Chrome's Lighthouse does fetch it — as an
  auditor, applying three conformance rules, and scoring a missing file
  `notApplicable`.

  The pass rules move with the grades. A missing llms.txt is now **not
  applicable** in both audits instead of a `critical` failure in one and a `fail`
  in the other: the file is optional and its absence is not a defect. A site that
  advertises the file with a `<link>` and does not serve it warns at `low` — that
  promise is the site's own. Broken links inside a published file warn at `low`
  instead of failing at `high`. Descriptions and guidance no longer claim the file
  is how AI agents discover a site, or that ChatGPT, Perplexity and Claude must
  crawl a site blindly without it.

  `machine-discovery/llms-full-txt` was re-checked and is unchanged at
  C / informative / 0. `agent-interfaces/openapi-exists` was re-checked and is
  unchanged at B / informative / 0; `/.well-known/api-catalog` still has no
  documented consumer.

  `policy.md`'s grade-**D** example changes too. `ai-catalog.json` is no longer
  speculative: since 2026-06-17 it is the file defined by the Agentic Resource
  Discovery specification, and it has a documented first-party consumer client in
  `huggingface/hf-discover`. The D row now cites security headers as "AI trust
  signals", `agents.txt`, and invented "AI trust score" meta tags.

- 3d23272: `content-extraction/markdown-alternate` no longer fails a site that serves no
  markdown alternate, and the `<link rel="alternate">` declaration can no longer
  decide the result on its own.

  The audit's grade-A evidence is explicit that the grade "applies to interactive
  coding agents, NOT to search crawlers or consumer chat". What the sources
  document is consumption when a markdown alternate is served; none measures a
  cost to a site that serves none, and three point the other way — ChatGPT-User
  takes markdown on 0.1% of fetches, a 14-day controlled test found 0 crawler
  visits and 0 citations for `.md` against 137 to matched HTML, and Google states
  markdown is not needed for Search or its AI features. Absence now returns
  not-applicable and leaves the score denominator. Every site that was failing
  this check for having no markdown alternate gains the weight back; no site that
  serves one sees its result change for that reason.

  The audit bundled two separately graded signals and let the weaker one decide.
  The link relations carry `Recommended tier: experimental` — one single-sourced
  consumer for `rel="alternate"`, none known for `rel="describedby"` — while the
  markdown representation reached by a `.md` URL or `Accept: text/markdown`
  carries `Recommended tier: scored`. A declared link whose document could not be
  read used to return a full pass at weight 1.0, and a declared link that 404'd a
  full fail. Both are gone: the declaration is a discovery route and a reported
  detail, never an outcome.

  Two supporting changes. Probing no longer stops at a declared document that
  fails the fidelity floors, so a site-wide `index.md` declared from every page
  cannot fail a site for the per-page alternate it actually serves. And "this is
  the HTML page again" is decided from the body rather than the content type, so a
  `.md` URL answering with the HTML document is not an alternate, while a markdown
  document served as `text/html` or `text/plain` still fails under RFC 7763.

  Page selection now prefers a page that declares an alternate, then any
  non-homepage, closing a long-recorded homepage bias: a marketing homepage almost
  never has a markdown twin even on sites where every content page does.

  Grade, tier and weight are unchanged at A, scored, 1.0. The scored population is
  now the one the evidence covers.

- 3d23272: `agent-interfaces/mcp-discovery` drops from grade A / scored / weight 1.0 to
  grade C / informative / weight 0, and stops failing sites that publish nothing.

  Four of the audit's five researched signals record `Consumers: none-known` and
  recommend `informative` or `delete`. Neither `/.well-known/mcp/servers.json` nor
  `/.well-known/ucp` is a registered or specified discovery path, and no shipping
  MCP client is documented as fetching either. The audit nonetheless failed every
  site without one at weight 1.0 — including every site running a real MCP server
  at `/mcp`, through the registry, or via `/.well-known/oauth-protected-resource`.
  Its own code review calls that "a false FAIL on precisely the sites that are
  most agent-ready". Publishing no MCP discovery document is now not-applicable.

  The fifth signal — the one recommending `scored` — is not split into a new
  audit, because it is already implemented. It describes itself as "a meta-signal
  about how the other audits must be implemented": do not read an HTTP 200
  carrying HTML as evidence of a document. `agent-interfaces/openapi-exists`
  enforces exactly that at the ratified path, rejecting a `text/html` body at
  `/.well-known/api-catalog` and requiring the linkset to parse. A second audit
  would have duplicated it, contradicted the tier `openapi-exists` deliberately
  carries, and needed a pass condition under which serving `{}` at a well-known
  path bought a weight-1.0 win.

  Two vacuous passes are also gone. `{}` at `/.well-known/ucp` returned a
  confident pass reading "0 services and 0 capabilities"; `{"servers": []}`
  returned a pass for a discovery file that discovers nothing. Both now fail — a
  document that is published and says nothing is a defect, unlike a document that
  was never published.

  Every site previously failing this check gains weight 1.0 back in the Agent
  Interfaces category. The scored set drops from 167 audits to 166 and the total
  evidence mass from 137.4 to 136.4; `docs/scoring.md` is refreshed to match. No
  audit is added or removed — the registry stays at 215.

- 3d23272: `access-crawl-control/meta-external-agent` no longer scores a site down for
  failing to name Meta-ExternalAgent in robots.txt.

  The audit inherited a rule that passed only when a named
  `User-agent: Meta-ExternalAgent` group allowed `/`, and warned at score 0.5 on
  everything else that was nonetheless allowed. A robots.txt reading
  `User-agent: *` / `Allow: /` — every crawler welcome, nothing blocked — scored
  half marks at weight 1.0. Its own dossier calls that criterion "the cargo-cult
  'explicit Allow: /'", and RFC 9309 §2.2.1 contradicts it: a crawler obeys the
  group matching its product token and falls back to `*` only when no such group
  exists, so an open catch-all grants exactly the access a named group would.

  The audit now asks whether the rules that apply to the token permit `/`.
  Allowed by its own group, allowed through the catch-all, and allowed because no
  group applies all pass. A disallow that reaches the token still fails. The warn
  band is gone. An unreadable robots.txt — missing, non-200, empty, or a 200 that
  parses to no rules at all — is not applicable rather than a warn.

  The failure text no longer claims that blocking this agent "prevents your
  content from appearing in AI-powered search results and answers". The dossier
  assigns that role to Meta-WebIndexer; Meta-ExternalAgent is the training-side
  token. The failure now states the effect the sources support — exclusion from
  Meta's training corpus and from direct product indexing — and its priority drops
  from high to medium accordingly.

  Sites allowed only through a wildcard move from 0.5 to 1.0 on this check. Sites
  with no robots.txt leave the denominator instead of scoring 0.5. Grade, tier and
  weight are unchanged at A, scored, 1.0.

  The change is confined to this audit. The twenty sibling `CrawlerBotAudit`
  checks keep the inherited rule, so the robots differential baseline is
  unaffected.

- 40064df: A scan that gets HTTP 429 now reports a rate limit, not a bot wall.

  `detectWafProtection` mapped 429 onto whichever provider fronted the site, so a
  throttled scan came back as "Cloudflare Turnstile / Managed Challenge", and
  `access-crawl-control/no-bot-detection` failed the site at critical priority
  with "Bot-defense firewall detected blocking AI crawler connections". HTTP 429
  means "too many requests" — a statement about the rate this scan asked at, not
  about who the site admits.

  Found by scanning 48 live Shopify storefronts back to back: 36 were reported as
  behind a Cloudflare managed challenge, and a single-request `curl` carrying the
  same user-agent got HTTP 200 from every one of them.

  429 is now diagnosed before any provider is, since every provider serves it for
  throttling. It carries `provider: 'rate-limited'` and a new `isRateLimit` flag,
  and `no-bot-detection` returns not-applicable rather than failing — a scan that
  never saw the site cannot judge its bot defenses.

- 3d23272: `structured-data/speakable-schema` and `agent-interfaces/webmcp-declarative-forms`
  both drop from evidence grade **A** to **B**, and from weight 1.0 to 0.6. Both
  stay scored, both keep every detection rule and every not-applicable
  precondition. Only the price changes.

  Both were on the retirement shortlist and neither is retired: their consumers
  were re-verified on 2026-08-24 and are live and documented. Google Search
  Central's speakable page still names Google Assistant as the agent that reads
  marked sections aloud with TTS. Chrome's declarative-API page still states that
  the browser interprets an annotated form as a tool and populates its fields when
  an agent calls it.

  What the re-verification also surfaced is what each vendor says about its own
  feature. Google: "This feature is in beta and subject to change", limited to
  U.S. English Google Home users and English-language news publishers. Chrome: an
  origin-trial badge, and "WebMCP is under active discussion and subject to change
  in the future."

  `docs/evidence/policy.md` reserves grade A for documented consumer behaviour or
  a ratified standard with known consumers, and gives grade B to a draft standard
  with meaningful adoption. A beta feature with a one-country, one-language,
  one-content-type scope and an origin trial are both grade B.

  0.8 of weight leaves the scored set. Structured Data falls from 10.0 to 9.6 of
  evidence mass and Agent Interfaces from 12.4 to 12.0; the registry total falls
  from 134.8 to 134.0. Sites carrying either signal keep the credit, worth
  proportionally less; sites missing either lose proportionally less.

- 3d23272: `answer-readiness/review-signals` no longer accepts the review vocabulary as
  proof of reviews, and no longer lets out-of-scope pages decide a commerce
  verdict.

  Four narrowings, each grounded in the audit's own recorded evidence.

  **Hollow markup stops counting.** Google prohibits review markup that is not
  "sourced directly from users", so the dossier records that "the existence of
  review markup is not itself evidence of social proof". The audit already
  rejected `"review": []` and a zero `reviewCount` on that reasoning but stopped
  there, so `"aggregateRating": {}`, `"aggregateRating": true`, a bare
  `{"@type":"Review"}` and `[{"@type":"Review"}]` all passed. A rating node now
  needs a rating value or a positive count; a review node needs a body, a named
  author, or a rating.

  **The commerce branches now respect the commerce scope.** The audit declared
  `applicablePageTypes: ['homepage', 'product']` but looped over every scanned
  page, so in a mixed scan a blog post's `star-rating` div could satisfy it. The
  review vocabulary, the widget fallback and the "N reviews" text are read only
  from homepage and product pages — the population Google's review rich results
  and OpenAI's `review_count`/`star_rating` cover. The quotation branch keeps its
  wider scope: its evidence is a GEO measurement of generative-answer citation,
  not a commerce one.

  **An unattributed pull-quote sets no status.** It was a scored warn. The
  dossier states that "nothing in any source supports counting an unattributed
  blockquote as a review signal". It is now reported in `found` and nothing more,
  so an editorial pull-quote alone fails where it used to warn, and the warn copy
  no longer claims review signals were found on a page that has none.

  **Attribution has to name someone.** Any `cite` attribute counted, including
  prose like `cite="see our press page"`, and an empty `<cite></cite>` counted. A
  `cite` value must now name a document — relative references count — and the
  attribution elements must carry text.

  Two supporting fixes: the "N reviews" test runs against text with `script`,
  `style`, `noscript` and `template` stripped, so an inline JSON payload reading
  `"1234 reviews"` no longer counts as visible review UI; and a widget element
  must carry text or children, so an empty `star-rating` placeholder that may
  never populate is not review UI.

  `findReviewNodes` is exported and `answer-readiness/trust-signals` defers its
  social-proof factor to it, so that audit stops deferring on hollow markup —
  which moves its denominator and its pass bar. Intended, and pinned by a test.

  Grade, tier and weight are unchanged at B, scored, 0.6.

- 3d23272: `operability-safety/security-header-hygiene` is narrowed to the one signal its
  evidence supports: `/.well-known/security.txt`. The Strict-Transport-Security,
  Content-Security-Policy and X-Content-Type-Options rows are gone from the report,
  and the audit no longer reads response headers at all.

  The audit's own research grades those three headers **D**, with
  `Consumers: none-known` and `Recommended tier: delete`. The two other headers in
  that same researched signal — Referrer-Policy and Permissions-Policy — were
  already removed outright in v2 for exactly that reason, so keeping three of the
  five was an inconsistency. The grade the audit shipped, **B**, belonged to the
  HTTPS/TLS signal, which this audit never measured and which already ships scored
  as `access-crawl-control/https-enabled`.

  What survives is the security.txt check, at the grade its own research records:
  **C**, informative, weight 0. Its detection is unchanged — the well-known
  location with a legacy top-level fallback, a soft-404 guard, and RFC 9116
  `Contact` plus an unexpired `Expires`.

  The pass rule narrows with it. A site that publishes no security.txt is now
  reported as **not applicable** rather than warned: RFC 9116 is an Informational
  document, publishing the file is optional, and adoption is about 1.25% of the
  top 1M domains. Only a published file that fails RFC 9116 warns, at priority
  `low`. A valid file passes. The audit still never returns `fail`.

  No score moves. The audit was weight 0 before and is weight 0 after, so every
  category score and the overall score are unchanged, and the scored set is the
  same size. What changes is the report. Most sites lose a warning they could not
  usefully act on; sites that were warned only for missing security headers now
  pass; and the check's title, description and remediation now describe
  security.txt instead of a header checklist.

  The check id `operability-safety/security-header-hygiene` is unchanged in this
  release, so nothing keyed on it breaks — but the name no longer describes what
  the check measures, and a rename to `operability-safety/security-txt` is
  expected in a later release.

- 3d23272: Two audits drop from grade A scored to grade C informative, because the
  project's own evidence research recommended informative for both and the
  shipped tier did not follow it.

  `access-crawl-control/chatgpt-user` scored the presence of a robots.txt
  disallow for ChatGPT-User. OpenAI documents that "because these actions are
  initiated by a user, robots.txt rules may not apply", and field measurement
  found ChatGPT-User reaching disallowed pages on more sites than any other
  bot, so the directive does not predict agent behaviour in either direction.

  `agent-interfaces/ai-catalog-exists` scored the presence of
  `/.well-known/ai-catalog.json`. The SEP that defines the path is unmerged,
  the path is absent from the IANA Well-Known URIs registry, and no shipping
  MCP client documents fetching it.

  Both remain in the report as informative signals at weight 0. Overall scores
  will rise on sites that were failing them and fall on sites that were
  passing them.

- 3d23272: `answer-readiness/trust-signals` no longer counts comparison content toward its score. The audit now scores exactly the two page factors the study behind it measured: quantified social proof, and claims paired with evidence.

  The audit's own evidence table gave the third factor, comparison content, the measured effect "named in the paper's practical implications" — a sentence in a discussion section, with no odds ratio and no model count, sitting beside two rows carrying OR 2.14 (significant in 4 of 6 models) and OR 2.09 (5 of 6). The project had already researched that signal separately for `answer-readiness/comparison-tables` and recorded "Consumers: none-known · Recommended tier: informative", where it ships at weight 0. The same page fact was being priced at two grades at once, and under the old "2 of 3" rule the unmeasured one could decide a pass.

  The pass bar moves with the factor list. A pass now means both measured factors are present, a warning means one, and a failure means neither. A homepage that passed on a comparison table plus one measured factor will now warn, and a homepage whose only signal was a comparison table or an "X vs Y" heading will now fail instead of warning. Overall, answer-readiness and content-readiness scores fall for those sites. Homepages that already carried a quantified rating or review count together with outbound citations or attributed sources are unaffected, and no page that was passing on the two measured factors changes.

  The evidence grade is unchanged at B, the audit stays scored at weight 0.6, and the deferral to `answer-readiness/review-signals` is unchanged: publishing valid Review or AggregateRating markup still removes the social-proof factor from both sides of the tally, so correct markup can never lower a homepage's result. Comparison content continues to be reported, unscored, by `answer-readiness/comparison-tables`.

- b0adaf5: v2 grade-A graduation wave: the registry grows from 148 to 172 audits.

  24 checks from the 2026-08-20 research pass move out of the proposed folder
  into the live registry. Every one carries evidence grade A — a proven consumer
  path, documented in its dossier under `docs/evidence/audits/` — so every one
  lands in the scored tier at weight 1.0, except
  `structured-data/claimreview-advisory`, which is informative at weight 0
  because its honest finding is that fact-check markup is not an AI-readiness
  lever.

  New in this release, by category:

  - **access-crawl-control**: ai-crawler-edge-parity, bot-content-delta-declared,
    robots-ai-group-shadowing
  - **content-extraction**: css-hidden-ghost-content, hydration-payload-share
  - **machine-discovery**: agent-commerce-feed-parity,
    ai-crawler-surface-reachability, sitemap-lastmod-verifiability
  - **answer-readiness**: snippet-gate-coverage, text-fragment-addressability
  - **agent-interfaces**: mcp-modern-era-reachability, mcp-oauth-discovery-chain,
    mcp-tool-contract-validity, mcp-tools-list-determinism, mcp-version-downgrade
  - **agentic-commerce**: acp-policy-link-surface, agent-ua-commerce-parity,
    checkout-offer-field-mapping, landed-cost-and-returns
  - **operability-safety**: aria-layer-injection-scan,
    form-autofill-token-coverage, invisible-instruction-scan,
    native-control-substitution
  - **structured-data**: claimreview-advisory

  Category evidence mass moves with the audits, so overall scores shift: a site
  that scored well on the 148-audit registry is not guaranteed the same number
  here. That is the intended effect of adding proven checks, not a regression.

  **Breaking: `probeAsBot`, `BotProbeResult` and `BotProbeSignal` are removed**
  from `@forkpoint/agent-lighthouse-core`. They collapsed every non-2xx crawler
  response into a single "blocked" signal, which cannot distinguish a Cloudflare
  challenge from pay-per-crawl, a proof-of-work wall, a rate limit, or an opaque
  403 that may be correct impersonation defence. Use `probeUaParity` and the
  `UaProbe` block classification instead.

  Also fixed: `fetcher` collapsed repeated response headers, so a site sending
  two `X-Robots-Tag` lines had one of them silently discarded. Repeated headers
  are now joined per RFC 9110 §5.3, which also corrects doubled `nosniff` and
  multi-`Link` canonical handling.

- b0adaf5: Plan 5b Wave A: 12 grade-B proposals graduate into `operability-safety`. The
  registry grows from 172 to 184 audits.

  Each carries evidence grade B — a documented consumer path, proved in its
  dossier under `docs/evidence/audits/operability-safety/` — so each lands in the
  scored tier at weight 0.6, except
  `operability-safety/first-contact-consent-gate-operability`, which is
  informative at weight 0: its honest finding is an action cost, not a defect.

  New in this release:

  - **Agent operability**: drag-and-slider-dependency,
    ghost-clickable-element-ratio, hover-only-content-and-navigation,
    stateful-control-introspectability,
    url-addressable-state-and-pagination-fallback,
    first-contact-consent-gate-operability
  - **Injection safety**: agent-ua-content-divergence-diff,
    reflected-parameter-injection-canary, third-party-dom-write-blast-radius,
    ugc-trust-boundary-markers, unicode-covert-channel-scan,
    unsafe-agent-triggerable-affordances

  `operability-safety` gains 6.6 evidence mass, so its share of the overall score
  rises and every other category's share falls. A site that scored well on the
  172-audit registry is not guaranteed the same number here. That is the intended
  effect of adding proven checks, not a regression.

  `operability-safety/reflected-parameter-injection-canary` sends at most five
  read-only GET probes to the scanned origin, carrying a random per-scan canary
  token, to find out whether a query parameter is reflected into the fields an AI
  answer lifts verbatim. It never probes an authenticated path and never sends
  anything but GET.

  `operability-safety/agent-ua-content-divergence-diff` adds one request per
  compared URL: an unrecognised control bot, so a reduced page served to every
  unknown client is reported as bot management rather than as AI-crawler
  branching. Its crawler-UA probes reuse the per-scan cache the
  `access-crawl-control` audits already fill.

- b0adaf5: Plan 5b Wave B: the token-economics and answer-selection-forensics proposals
  land. Nine graduate as new audits and three fold into audits that already
  shipped. The registry grows from 184 to 193 audits.

  New in `content-extraction`:

  - **preamble-tax** — how many tokens an agent reads before the page says
    anything about its subject.
  - **boilerplate-tax** — across the crawl, how much of what an agent fetches it
    has already read.
  - **extraction-determinism** — whether three extractors reading the same page
    agree on what the page says.
  - **json-ld-duplication-mass** — how many tokens the structured data repeats
    from the body. Informative at weight 0: repeating a description in JSON-LD is
    a cost, not a defect, and the audit never fails a page for it.

  New in `answer-readiness`:

  - **chunk-boundary-referent-integrity** — pronouns and positional references
    that stop resolving once a retriever cuts the page into chunks.
  - **extractor-survival-recall** — the share of a page's key spans that survive
    extraction, and the ancestor chain that deleted the ones that did not.
  - **section-split-risk-profile** — how the page survives being cut into
    512-token windows: headings separated from their bodies, sections with no
    heading, sections too thin to answer anything, and tables cut in half.
  - **site-wide-passage-uniqueness-ratio** — the share of each page's sentences
    that are its own, and near-duplicate clusters whose members all name
    themselves canonical, which leaves the canonical election with no answer.
  - **table-markdown-round-trip-loss** — every main-content table converted to
    GFM markdown and read back, with each lost cell reported by coordinate.

  Three proposals folded into audits that already shipped, rather than landing
  beside them:

  - `content-extraction/token-ratio` now measures signal density the way the
    signal-density-index proposal specifies: real `o200k_base` tokens, a
    readability-extracted numerator, and a bucket breakdown of where the rest of
    the payload went.
  - `content-extraction/svg-bloat` now also counts base64 `data:` URIs, which
    cost an agent tokens the same way an inline SVG path does.
  - `content-extraction/markdown-alternate` now verifies the alternate it finds:
    it fetches the file, checks the RFC 7763 media type, and measures how much of
    the HTML's headings and prose the markdown actually carries. A declared
    alternate that 404s fails; one that is served but unreadable passes with
    `details.verified = false`.

  Two new runtime dependencies of `@forkpoint/agent-lighthouse-core`, which
  consumers will install:

  - `gpt-tokenizer` — real `o200k_base` token counts. Every token number this
    release reports is a tokenizer count, never `chars / 4`.
  - `@mozilla/readability` — the main-content extractor, run over jsdom, that the
    new audits measure against.

  `answer-readiness` gains 3.0 evidence mass and `content-extraction` 1.8, so both
  categories take a larger share of the overall score and every other category's
  share falls. A site that scored well on the 184-audit registry is not
  guaranteed the same number here.

  No audit in this wave sends a request that the previous release did not, except
  `content-extraction/markdown-alternate`, which fetches the markdown alternate a
  page declares — a same-origin GET of a file the site advertises.

- b0adaf5: Plan 5b Wave C: the bot-auth-access, competitor-gap-verify and feeds-indexing
  proposals land. Ten graduate as new audits and one folds into another. The
  registry grows from 193 to 203 audits.

  New in `access-crawl-control`:

  - `ai-usage-signal-coherence-across-channels` — reads every channel a site can
    declare AI usage in (robots.txt AI groups, robots.txt `Content-Signal`, the
    `Content-Usage` header, TDM Reservation Protocol, inline RSL) and reports the
    ones that disagree. The `competitor-gap-verify/content-signal-coherence`
    proposal covered the same defect on one channel and folds into this audit;
    the folded dossier is under `docs/evidence/merged/`.
  - `aipref-content-usage-declaration-validity` — validates `Content-Usage`
    syntax, category names and scope paths, and reports a declaration made inert
    by the robots.txt rule that decides the same path.
  - `rsl-licensing-terms-conformance` — checks Really Simple Licensing documents
    across four discovery channels for a usable permit and payment shape.
  - `machine-actionable-402-paid-access` — when an origin answers 402, checks
    that the response is machine-actionable. It never completes a payment and
    never retries with a price.
  - `web-bot-auth-request-tolerance` — signs one request with a per-scan
    ephemeral Ed25519 key and reports whether the origin tolerates HTTP Message
    Signatures. It claims nothing about identity and presents no agent.

  New in `machine-discovery`:

  - `conditional-request-support` — four requests per discovery surface: two
    identical GETs to see whether the validator is stable, then `If-None-Match`
    and `If-Modified-Since`.
  - `feed-entry-identity-and-canonical-integrity` — per-entry id and timestamp
    conformance, duplicate ids, and the five newest item URLs compared against
    the `rel="canonical"` of the pages they open.
  - `root-text-file-resolution-integrity` — two GETs of random 32-hex `.txt`
    names that must 404, plus `/robots.txt` as the positive control. Emits
    `details.discoveryProbeReliable`.
  - `three-way-freshness-lag` — the newest page date against the newest sitemap
    `<lastmod>` and the newest feed entry. Only the freshness half of the
    proposal ships; the orphan half stays with `discovery-index-coverage` rather
    than being scored twice.
  - `websub-hub-advertisement` — WebSub discovery-link conformance. Informative
    tier at weight 0; it never fails a scan.

  What a scan now sends that it did not before: up to four extra GETs per
  discovery surface for the conditional-request probe, five item-page GETs for
  the feed canonical comparison, five sitemap-URL GETs for the dead-entry check,
  three GETs for the root `.txt` probe, one signed GET for the web-bot-auth
  probe, and one HEAD per declared WebSub hub — the only cross-origin request
  the wave adds. Every request is a GET or a HEAD, every URL passes the SSRF
  gate, and no probe writes anything.

  Shared gatherers added: `gatherers/feeds.ts`, `gatherers/conditional.ts`,
  `gatherers/structured-fields.ts` and `gatherers/currency.ts`, so the eleven
  audits share one fetch per surface.

  Also fixes a latent defect in the audit base class: a `fail()` or `warn()`
  whose fourth argument is a remediation sentence rather than a priority token
  threw a `ZodError` at report time. Thirty-two call sites were affected. The
  result now carries `remediation`, and `answer-readiness/section-split-risk-profile`
  no longer emits a number array in `details`, which the result schema rejects.

- b0adaf5: Plan 5b Wave D: the injection-safety, mcp-server-quality and agentic-commerce
  proposals land. Twelve graduate as new audits and one folds into another. The
  registry grows from 203 to 215 audits, which completes Plan 5b.

  New in `operability-safety`:

  - `c2pa-manifest-survives-delivery` — reads up to six images as bytes and
    reports the ones whose C2PA manifest was stripped by an image CDN between the
    origin and the variant a crawler is served.
  - `c2pa-signer-trust-status` — parses the manifest's signing certificate and
    reports self-signed versus CA-issued, expiry, and whether a timestamp token
    is present. It never claims trust-list membership.
  - `organization-identifier-registry-resolution` — resolves a declared LEI
    against GLEIF and compares the registered name with the one the site
    publishes. One GET, cached per scan.
  - `synthetic-media-disclosure-validity` — validates IPTC `digitalSourceType`
    values against the vendored concept list and reports a disclosure that
    contradicts the image's own C2PA manifest. It never claims to detect
    undisclosed AI imagery.
  - `trust-txt-reciprocity-coherence` — parses `trust.txt`, follows at most three
    `belongto=` associations and checks that the AI-crawler posture agrees with
    robots.txt. Informative tier at weight 0; it never fails a scan.
  - `wikidata-round-trip-verification` — checks that the Wikidata entity a site
    claims names this site back through `P856`.

  New in `agent-interfaces`:

  - `mcp-origin-validation-cors` — one preflight from a throwaway RFC 2606
    origin. Reflected origin with credentials, or a wildcard on a credentialed
    endpoint, fails; a permissive endpoint with no auth surface is a note.
  - `mcp-registry-listing-ownership` — searches the official MCP Registry for
    servers whose `remotes[].url` lives on this domain, classifies the namespace
    and verifies the ownership proof at `/.well-known/mcp-registry-auth`.
  - `mcp-tool-description-coverage` — description coverage over the tool surface:
    every tool, every required parameter, and 90% of all parameters, with
    offending paths named as `create_invoice.line_items[].tax_code`.

  New in `agentic-commerce`:

  - `buyable-variant-resolution` — establishes from the rendered HTML that a page
    offers a variant choice, then requires the markup to resolve each one to an
    addressable, priced unit.
  - `cart-handoff-reachability` — reads the cart and checkout paths as a browser
    and as ChatGPT-User and reports an account wall, a bot challenge on the
    document, or a hard block. GET only; a robots.txt `Disallow` on a cart path
    is reported rather than fetched.
  - `offer-truth-consistency` — reconciles the Offer in the markup against the
    price, currency and stock the same page renders. The
    `competitor-gap-verify/offer-dom-price-parity` proposal reconciled the same
    two artifacts and folds into this audit; the folded dossier is under
    `docs/evidence/merged/`.

  What a scan now sends that it did not before: up to six image GETs for the
  C2PA pair, one GET each to GLEIF and Wikidata, at most three `trust.txt`
  association GETs, two MCP Registry searches plus one ownership-proof GET, one
  CORS preflight, and two GETs per cart path. Every request is a GET, a HEAD or
  an OPTIONS; every URL passes the SSRF gate; nothing is ever posted, purchased
  or added to a cart.

  Shared gatherers added: `gatherers/media.ts` (container parsing and C2PA
  manifest extraction), `gatherers/commerce.ts` (price candidates, offer nodes
  and platform fingerprints) and `gatherers/domains.ts`. The fetcher gained a
  `binary` option, because a UTF-8 decode destroys image metadata. `listTools`
  moves into the shared MCP client so the two tool-surface audits split one
  `tools/list` read, and `sharedUaFetch` joins the ua-parity gatherer so an audit
  that needs a response body shares the per-scan cache.

- b0adaf5: v2 merge wave: the registry lands at 148 audits, and every one the evidence
  review flagged for rework was rewritten against its evidence dossier.

  **Breaking: the registry is 148 audits, down from 181.** The v2 taxonomy note
  described 181 v1 ids carried forward; carrying them forward is not the same as
  keeping 181 separate checks. 57 of those ids resolve onto just 24 v2 audits —
  33 fewer checks than ids — so the shipped registry is:

  | category               |  audits |
  | ---------------------- | ------: |
  | `access-crawl-control` |      29 |
  | `answer-readiness`     |      26 |
  | `operability-safety`   |      24 |
  | `content-extraction`   |      21 |
  | `machine-discovery`    |      16 |
  | `agent-interfaces`     |      16 |
  | `structured-data`      |      13 |
  | `agentic-commerce`     |       3 |
  |                        | **148** |

  The collapse is 2 consolidations and 22 merge folds, plus 2 splits that move a
  signal rather than remove one (one of the two splits, `webmcp-tool-naming`, is
  already counted among the 22 folds — its id stops emitting):

  - **2 consolidations** — 5 per-bot audits (`bytespider`, `cohere-ai`, `youbot`,
    `diffbot`, `ai2bot`) become one `access-crawl-control/ai-bot-directives`, and
    4 header audits (`hsts-header`, `csp-header`, `content-type-options`,
    `security-txt`) become one `operability-safety/security-header-hygiene`.
    Both are new ids that no v1 audit owned.
  - **22 merge folds** — a signal moves into an existing audit and its own id
    stops emitting: `no-noindex` and `meta-robots` into
    `access-crawl-control/robots-directives`, `og-site-name` and `twitter-card`
    into `answer-readiness/core-open-graph`, `fast-response-time` into
    `content-extraction/server-responsiveness`, `cache-headers` into
    `machine-discovery/ai-file-delivery`, and so on.
  - **2 splits** — `structured-data/service-schema` keeps the Service half and
    hands the Product half to `structured-data/advanced-product-details`;
    `webmcp-tool-naming` hands its naming rule to
    `agent-interfaces/openapi-operation-ids` and defers its runtime half out of
    v2.0.

  A dashboard keyed on a folded id must re-point at the merge target, and several
  old series now share one new one. Look every id up in the shipped map rather
  than guessing.

  **Breaking: `migration-map.json` is all-`renamed`.** The interim `merging`
  status and its `interim` field are gone: every surviving v1 id now carries
  `status: "renamed"` and a `to` that is registered and running in this release.
  Consumers read `to` directly.

  ```js
  import map from "@forkpoint/agent-lighthouse-core/migration-map.json";

  const v2IdFor = (v1Id) => {
    const e = map[v1Id];
    if (!e || e.status === "removed") return null; // gone, drop the series
    return e.to; // live in this release
  };
  ```

  The census is unchanged — 207 v1 ids, 26 `removed`, 181 `renamed` — but those
  181 point at only 148 distinct v2 ids.

  **Breaking: every remaining audit was rewritten to evidence-backed pass
  conditions.** A v1 audit passed when a pattern matched; a v2 audit passes when
  the dossier says the agent-visible signal is actually present. Pass conditions,
  thresholds, `na` handling and priorities all moved, so **the same site will
  score differently on the same audit id**. There are no holdovers: the last six
  — `agent-interfaces/webmcp-registered-tools`,
  `access-crawl-control/ai-content-declaration`, `access-crawl-control/tdm-rep`,
  `operability-safety/form-error-messages`, `answer-readiness/direct-definitions`
  and `agent-interfaces/cors-api-routes` — were rewritten too, and four of them
  changed shape enough to be worth calling out:

  - `agent-interfaces/webmcp-registered-tools` no longer reads
    `/.well-known/webmcp`, an invented path with no spec and no IANA
    registration; it reports tools registered at runtime through
    `navigator.modelContext` and returns `na` when it cannot see any, since it
    has no JavaScript runtime. A guaranteed high-priority zero on nearly every
    site becomes `na`. The exported class is renamed `WebmcpManifestAudit` →
    `WebmcpRegisteredToolsAudit`, and `/.well-known/webmcp` is dropped from the
    root-file fetch list, so scans issue one fewer request.
  - `access-crawl-control/ai-content-declaration` stops demanding a meta tag that
    does not exist and stops claiming GPTBot and ClaudeBot read it. It passes on
    an AIPREF `Content-Usage` header or robots.txt rule, warns on
    `noai`/`noimageai` with the "no documented consumer" caveat, and is `na`
    otherwise.
  - `access-crawl-control/tdm-rep` reports `tdm-reservation` 1 (rights reserved)
    and 0 (mining permitted) as distinct outcomes rather than one shared pass,
    validates the well-known file against the spec's array-of-objects shape
    behind a content-type and leading-`<` guard, reads the `tdm-reservation`
    response header, and returns `na` when nothing is declared instead of a
    `warn` on nearly every scan (the audit is weight 0, so no score moved).
    `audit()` is now synchronous.
  - `agent-interfaces/cors-api-routes` probes the endpoints the OpenAPI document
    declares (`servers[].url` plus concrete paths, `isSafeUrl()`-gated) instead of
    a hardcoded `/api/`, requires an `Access-Control-Allow-Origin` that admits a
    third-party origin, and is `na` for any site that publishes no OpenAPI
    document.

  `operability-safety/form-error-messages` and `answer-readiness/direct-definitions`
  moved too — see the list below.

  The changes that move the most results:

  - `access-crawl-control/robots-directives` now warns on `nosnippet`,
    `noarchive` and `max-snippet:0` — no v1 audit did. Sites with a deliberate
    AI-snippet policy will see a new warn.
  - `access-crawl-control/sensitive-paths` fails, instead of warning, when the
    crawl observed low-value URL families (cart, checkout, search, login,
    account, admin) and none of them is disallowed for AI crawlers — including
    when no `robots.txt` is served at all; warning would have scored deleting the
    file above shipping an empty one. A site whose crawl surfaced no such family
    returns `na` before `robots.txt` is read, so a missing file alone never
    fails this audit.
  - `answer-readiness/dates-on-content` warns on publication-only dates that
    claim to be current, and `answer-readiness/review-signals` warns when review
    counts come from a third-party widget rather than markup.
  - `agent-interfaces/openapi-exists` returns `na` (not `fail`) when a site
    exposes no API surface at all, and ships informative at weight 0 until a
    documented consumer exists. `agent-interfaces/ai-catalog-metadata` and
    `ai-catalog-urls` return `na` when there is no manifest, which removes two
    guaranteed zeros from every no-catalog scan and raises `agent-interfaces`
    scores accordingly.
  - `content-extraction/server-responsiveness` scores TTFB on pinned 800 ms /
    2500 ms bands, absorbing the old `fast-response-time` signal.
  - `content-extraction/aside-element` goes from a binary to a three-state
    result, and `operability-safety/security-header-hygiene` never returns
    `fail` — it is informative at weight 0 by design.
  - `operability-safety/form-error-messages` stops passing a whole site on one
    input carrying `aria-describedby`. It reports coverage as a ratio over the
    fields the server rendered as `aria-invalid`, or — the normal case on a GET —
    over the required fields, accepts `aria-errormessage` on equal terms, counts
    fields outside a `<form>`, and is `na` when nothing declares a constraint. A
    site with one wired input among many now warns; a site using
    `aria-invalid` + `aria-errormessage` now passes instead of being warned.
  - `answer-readiness/direct-definitions` drops its bold-colon branch, which
    every `<strong>Note:</strong>` satisfied, gates on definitional intent
    detected structurally and in eleven languages, counts CJK definitions
    correctly, and reports prose definitions instead of failing them. It never
    returns `fail`.

  **Breaking: `_a11y.ts` is gone, split into 17 per-rule audit files.** The
  accessibility rules were a single module behind a shared base class; each rule
  is now its own file under `operability-safety/` with its own dossier, and the
  exported audit classes lost their `A11y` prefix (`A11yLandmarkUniqueAudit` →
  `LandmarkUniqueAudit`, and so on). Audit ids and metadata are unchanged — only
  importers of the class symbols are affected.

  Every id, every fold and the reasoning behind each one is in the audit-by-audit
  table at
  [docs/evidence/v2-audit-map.md](https://github.com/ForkPoint/agent-lighthouse/blob/main/docs/evidence/v2-audit-map.md);
  the per-audit evidence, grades and sources are in
  [docs/evidence/audits/](https://github.com/ForkPoint/agent-lighthouse/blob/main/docs/evidence/audits/README.md);
  the upgrade guide is
  [MIGRATION.md](https://github.com/ForkPoint/agent-lighthouse/blob/main/MIGRATION.md).

- b0adaf5: v2 polish wave: engine fixes, tier surfacing, two live CLI flags.

  **Scoring change.** A category where every check is notApplicable now leaves the
  overall denominator. A site with no commerce surface is no longer scored down
  for having no checkout, so narrow sites score higher than they did on the same
  registry. That is the intended correction.

  **Security fix.** `isSafeUrl` now gates every hop of a redirect chain, not just
  the URL the caller passed — a site could previously redirect the scanner into
  link-local or RFC 1918 space. `FetchResult.finalUrl` is now the URL that
  actually answered.

  **Fixed:** `AuditResult.details` no longer silently drops unknown keys, so an
  audit's structured evidence reaches the report; `fail()` and `warn()` no longer
  discard a per-result fix snippet in favour of the generic one.

  **New:** advisory and experimental checks are badged in the HTML report, marked
  in terminal output, counted in the markdown summary and filterable in the audit
  explorer, so a weight-0 check no longer reads as a defect. `--categories <list>`
  finally filters the registry and rejects unknown ids; `--experimental` opts in
  to experimental-tier audits, which are excluded by default.

  Also: nine audit-behavior defects, five strengthened tests, and the website
  audit explorer regenerated from the live 172-audit registry.

- b0adaf5: v2 registry: evidence-mass overall score and an enforced audit contract.

  **Breaking: `CATEGORY_WEIGHTS` is gone.** A category's share of the overall score is no longer a hand-tuned percentage; it is the category's _evidence mass_ — the summed weight of its registered audits — exported as `CATEGORY_MASS` and derived from the registry:

  ```
  overall = Σ(categoryScore × categoryMass) / Σ(categoryMass)
  ```

  A category made only of informative/experimental audits has mass 0 and cannot move the overall score. Scores shift accordingly: influence now follows proven evidence (e.g. Access & Crawl Control carries 29 mostly grade-A audits and weighs far more than its old 0.08).

  **Breaking: `AuditMetaSchema` enforces the v2 contract.** `evidenceGrade`, `tier` and `dossier` are required — an audit must state where its weight comes from and which dossier proves it — and `id` must match `AUDIT_ID_PATTERN` (`/^[a-z-]+\/[a-z0-9-]+$/`, i.e. `category/slug`), so numeric v1 ids no longer validate. Translating an existing id is covered in the taxonomy note.

  **Breaking: `buildCategoryResult(id, checks, mass?)`** takes the category's evidence mass instead of looking up a weight table; omitted, the category weighs nothing.

  The registry itself is now sourced from the eight category `index.ts` files, so adding an audit to a category folder registers it. Readiness vitals were remapped onto v2 ids: `botAccessibility` reads the `access-crawl-control` category and `technical` reads `content-extraction`.

- b0adaf5: v2 taxonomy: 8 agent-journey categories, `category/slug` ids, 8 more sunsets.

  **Breaking: the 10 v1 categories are replaced by 8 built around what an agent
  actually does with a site.** Gone: `content-discoverability`,
  `crawler-permissions`, `meta-tags`, `semantic-html`, `technical-readiness`,
  `answer-engine`, `generative-engine`, `agent-tools`, `accessibility`,
  `structured-data` as v1 defined it. In their place:

  | category               | what it answers                                   |
  | ---------------------- | ------------------------------------------------- |
  | `access-crawl-control` | can an agent reach the site at all                |
  | `content-extraction`   | can it get clean content out of a page            |
  | `machine-discovery`    | can it find the machine-readable surfaces         |
  | `structured-data`      | is the meaning explicit rather than inferred      |
  | `answer-readiness`     | is a page answerable without the rest of the site |
  | `agent-interfaces`     | is there something an agent can call              |
  | `agentic-commerce`     | can an agent transact                             |
  | `operability-safety`   | is the site safe and stable to operate against    |

  Membership changed with the names: an audit keeping its slug did not
  necessarily keep its home (`technical-readiness/https-enabled` is scored under
  `access-crawl-control`, `semantic-html/image-alt-text` under
  `content-extraction`, `generative-engine/descriptive-urls` under
  `answer-readiness`). Category scores are not comparable across the major.

  **Breaking: numeric ids are gone.** v1 identified audits by a `major.minor`
  number whose major half encoded the old taxonomy. `CheckResult.id` is now a
  `category/slug` path — `machine-discovery/llms-txt-exists` — validated by
  `AUDIT_ID_PATTERN`. Nothing in a v2 report, CLI output or MCP payload carries a
  numeric id, and `--debug-audit` takes a slug id.

  **Translate v1 ids with the shipped map.**
  `@forkpoint/agent-lighthouse-core/migration-map.json` is keyed by v1 numeric id
  and carries all 207 of them: 181 `renamed` (use `to`, which is registered and
  running in this release) and 26 `removed` (nothing to re-point at). Every
  surviving entry links its evidence dossier. Note that the 181 `renamed` entries
  point at only 148 distinct v2 ids — several v1 series collapse onto one — see
  the merge-wave note in this release.

  ```js
  import map from "@forkpoint/agent-lighthouse-core/migration-map.json";

  const v2IdFor = (v1Id) => {
    const e = map[v1Id];
    if (!e || e.status === "removed") return null; // gone, drop the series
    return e.to; // live in this release
  };
  ```

  **Breaking: 8 more audits are removed as not-a-factor**, on top of the 18 sunset
  in 1.0.0 — 26 v1 audits are now gone in total. The 2026-08-21 grading pass
  graded these D (or, for `1.18` mobile-friendly, `unrated`), and the adversarial
  evidence review could not name a consumer:

  `1.18` mobile-friendly, `1.23` commerce-links, `7.22` marquee, `8.14`
  no-render-blocking, `8.15` image-dimensions, `8.16` lcp-not-lazy, `8.19`
  privacy-policy, `8.20` terms-of-service.

  They no longer run, no longer appear in any report, and no longer emit a
  `CheckResult`. Dashboards keyed on those ids need the series dropped. Rationale
  and sources:
  [docs/evidence/sunset/](https://github.com/ForkPoint/agent-lighthouse/blob/main/docs/evidence/sunset/README.md).

  **Breaking: `SECTION_GROUPS` is regrouped** onto the v2 categories. The three
  group keys and labels are unchanged, but membership and the flattened
  `CATEGORY_ORDER` every surface renders from are not — notably `structured-data`
  now reports under **AI Search Optimization** rather than Technical Foundation:

  - **Agentic Readiness** — `access-crawl-control`, `machine-discovery`,
    `agent-interfaces`, `agentic-commerce`
  - **AI Search Optimization** — `content-extraction`, `structured-data`,
    `answer-readiness`
  - **Technical Foundation** — `operability-safety`

  Consumers pinning section membership or category ordering must be updated.

  The full upgrade guide is
  [MIGRATION.md](https://github.com/ForkPoint/agent-lighthouse/blob/main/MIGRATION.md);
  the audit-by-audit v1 → v2 table, with the reasoning behind every move, merge
  and split, is in
  [docs/evidence/v2-audit-map.md](https://github.com/ForkPoint/agent-lighthouse/blob/main/docs/evidence/v2-audit-map.md).

- b0adaf5: Weighted category scoring, plus the gatherer helpers the v2 audits are built on.

  **Breaking: a category score is now a weighted mean, not a flat average.**

  `calculateCategoryScore` previously averaged the `score` of every applicable check equally. It now weights each check by the `weight` declared in its audit meta:

  ```
  score = Σ(check.score × check.weight) / Σ(check.weight)
  ```

  Not-applicable checks (`status === 'na'`) stay out of the denominator, as before. What changed is that evidence strength now moves the number.

  **New: an audit's weight is derived, not chosen.** Every audit declares an `evidenceGrade` (`A` | `B` | `C` | `D`, taken from its evidence dossier) and a `tier` (`scored` | `informative` | `experimental`), and its weight is a pure function of the two — exported as `weightForGrade(grade, tier)`:

  - `scored` + grade `A` → `1.0`; `scored` + grade `B` → `0.6`; `scored` + grade `C` or `D` → `0`.
  - `informative` and `experimental` → `0` at any grade. These audits still run and still report their findings, but they are deliberately unable to move a score, and every surface that ranks or scores checks filters them out of recommendations, top fixes/passes and readiness vitals.

  `CheckResult` now carries `evidenceGrade` and `tier` alongside `weight`, so a consumer can see why a check weighed what it did without reaching back into the registry. **Expect published scores to shift for the same site**; they are not comparable to scores from a previous release.

  Two consequences worth calling out for anyone constructing `CheckResult` objects directly rather than via `Audit`:

  - A check with no `weight` contributes nothing to either side of the ratio. A category whose checks all lack a weight totals zero weight and scores `0`.
  - `AuditMetaSchema.weight` now accepts `0` (it required a positive number before), which is what makes the informative tier expressible.

  **New in `CheckResult`:** an optional `weight` field, stamped from `AuditMeta.weight` when the audit produces the check, so a consumer can see the weight that scoring actually applied.

  **New in `FetchOptions`:** a `userAgent` option that overrides the default scanner User-Agent for a single request — used to probe a site as a specific AI crawler.

  **Newly exported gatherer helpers**, previously internal:

  - `./gatherers/fetch-classify` — `classifyFetch`, `isRealFile`, `stripBom`, `normalizeNewlines`, and the `FetchClass` / `ExpectedKind` types. Classifies a fetched root file as `ok`, `soft-404`, or `error` from body evidence rather than trusting status 200.
  - `./gatherers/robots` — `parseRobots`, `matchesUserAgent`, `groupsForBot`, `isPathAllowed`, `isBlanketBlocked`, and the `RobotsRule` / `RobotsGroup` types.
  - `./gatherers/bot-probe` — `probeAsBot`, `BotProbeResult`, and `BotProbeSignal`, for detecting edge blocking that targets AI crawler user agents. A result reports `signal: 'ok' | 'blocked' | 'inconclusive'`, where `inconclusive` means the probe never completed and is explicitly not a pass; the `edgeBlocked` boolean is a convenience mirror of `signal === 'blocked'`.
  - `./gatherers/pages` — `pagesOfType`, `judgePages`, and `PageJudgement`, for judging every crawled page instead of generalizing from the first one.
  - `topLevelJsonLd` and `allJsonLdNodes` — JSON-LD traversal with an explicit depth contract. `topLevelJsonLd` expands arrays and `@graph` while propagating `@context`, but does not hoist nested property objects; `allJsonLdNodes` walks the whole graph for audits that legitimately search deep.

### Minor Changes

- 40064df: A scan can now emit one record per audit, so a verdict can be traced back to
  the evidence it came from.

  A report says what each audit concluded. It does not say which audits never ran
  and why, how long each took, or what a verdict was drawn from — and an audit
  that produced nothing looks the same in a report as one that considered the
  question and answered "not applicable".

  `--trace [path]` writes one NDJSON record per registered audit, including the
  ones skipped before running and the ones that errored. Each record carries the
  outcome (`ran`, `skipped`, `error`), the status, score, weight, tier and grade,
  the wall time inside `audit()`, and the structured evidence behind the verdict.
  The file is truncated at the start of a scan and appended to as it runs, so a
  crash still leaves everything up to the point it stopped. Two runs produce two
  comparable files.

  Programmatically, `runScan` takes an `onAuditTrace` handler that receives the
  same records. With neither, `LOG_LEVEL=debug` logs one line per audit; with
  none of the three, nothing is built.

- 3d23272: Every audit result now carries `details.evidenceUrl`, the address of that audit's
  evidence dossier on the documentation site, and the HTML report links it. The
  address is also available on its own: `evidenceUrl(id)` is a new public export of
  `@forkpoint/agent-lighthouse-core`, so a consumer can build the dossier link for
  any audit id without running a scan.

  The 68 audits whose `docsUrl` pointed at raw markdown on GitHub now point at the
  rendered page; the 92 that point at an external specification are unchanged.

  Those addresses are served by the documentation site, which is now an Astro build
  publishing all 215 dossiers as their own pages rather than a single hand-maintained
  HTML file.

### Patch Changes

- 40064df: `operability-safety/stateful-control-introspectability` no longer errors out on
  a page whose controls each carry their own state class.

  Its summary line named every distinct state class it found. That list comes
  from the page, so a storefront whose components each declare their own class
  pushed `displayValue` past the schema's 1000-character cap, and the runner
  replaced the whole audit with a `scan-error` stub. The line now names three
  classes and counts the rest.

  Found on a live storefront. The audit-result contract fixture now gives every
  element its own class name, so the same overflow fails in CI rather than on a
  site.

- d2d16ba: Four audits no longer error out on the storefronts where they find the most to
  report.

  `AuditResultSchema.details` admits scalars and bounded string arrays: at most
  100 entries of at most 1000 characters. `ghost-clickable-element-ratio` and
  `stateful-control-introspectability` attached their own finding objects,
  `section-split-risk-profile` emitted one entry per section on pages with more
  than 100 of them, and `trust-txt-reciprocity-coherence` quoted remote attribute
  values of unbounded length. The runner validates every result and turns a
  rejection into a `scan-error` stub, so each of these reported nothing at all on
  exactly the pages that tripped it — `ghost-clickable-element-ratio` on 28 of 30
  live Shopify stores.

  All four now render their findings through a shared helper that applies both
  caps, and a contract test runs every registered audit against a deliberately
  oversized page and validates the result against the schema, so the failure mode
  cannot return unnoticed.

- 3d23272: Fixes two unbounded loops in the provenance path, both reachable from ordinary
  site-controlled image bytes.

  `riffChunks` read a WebP chunk size with `<< 24`, which returns a negative
  number once the high bit is set. A negative length walked the cursor backwards
  and the loop never terminated, so one malformed or hostile WebP hung the scan
  indefinitely. The size is now read as an unsigned 32-bit value.

  `certificatesIn` tried a DER parse at every offset that looked like a
  certificate header. A blob of repeated `30 82` bytes bought one parse attempt
  per byte — 2 s of CPU per megabyte, up to six images per scan. Attempts are now
  capped at 256, well above the 2–4 certificates a real chain carries.

- d2d16ba: `operability-safety/aria-layer-injection-scan` and
  `operability-safety/native-control-substitution` no longer error out on a page
  whose ids the CSS identifier grammar rejects.

  Both resolved an `aria-labelledby`, `aria-describedby` or `aria-controls`
  reference by interpolating the id into a `#id` selector. An id is any
  non-whitespace string, and React's `useId` emits ids like `:r0:`, which parse
  as a pseudo-class: a live storefront killed `aria-layer-injection-scan` with
  `Unknown pseudo-class :-tab-0`, and the runner turned the throw into a
  `scan-error` stub, so the audit reported nothing for that store. Both now
  resolve the reference through an attribute selector, which has no identifier
  grammar to violate.

- 3d23272: Rename the shouted documentation filenames to lowercase (`docs/CLI.md` →
  `docs/cli.md` and ten others). Published site routes are unchanged; only the
  source filenames and the links between them move.
- 3d23272: Stops `content-extraction/markdown-alternate` reporting a component tag that the
  document only quotes.

  The component scan read the raw markdown, so a capitalised tag inside a fenced
  example or an inline code span counted as a component the renderer had failed to
  resolve. A markdown alternate of a documentation page is the likeliest place to
  quote JSX, which meant the audit reported the faithful case as the broken one —
  `warn`, score 0.5, with the quoted tag named in `found`.

  The scan now runs over the document with fenced blocks and inline code spans
  removed. Indented code blocks are deliberately left in place: four leading
  spaces is also how a list item continues, and dropping list bodies would hide
  real unresolved components in order to fix a rarer false positive.

  Sites whose alternate quotes JSX move from `warn`/0.5 to `pass`/1. Nothing else
  changes: no evidence, grade, tier or weight moves, and a component tag that is
  genuinely unresolved is still reported.

- 3d23272: A not-applicable check now carries the audit's plain title instead of its
  failure title.

  `failureTitle` names what went wrong, and `toCheckResult` was giving it to every
  non-passing status — including `na`. A not-applicable check did not go wrong:
  its precondition was absent. The result was a report row that read
  "Meta-ExternalAgent disallowed by robots.txt" over a site that serves no
  robots.txt at all, or "The markdown alternate this site serves is not usable"
  over a site that serves none.

  Reports and the JSON output carry the corrected titles. No score changes: `na`
  was already excluded from scoring.

- 40064df: A `scan-error` now says which field failed instead of pasting the whole
  validation tree.

  When an audit's result is rejected by `AuditResultSchema`, the runner records
  it as a `scan-error` stub whose explanation carried `err.message`. For a Zod
  rejection that is the entire issue tree — several hundred lines of JSON for one
  bad field, written into every report the scan produces. The explanation now
  names at most three field paths and their reasons
  (`details.ghosts: Expected string, received object`), and any other long
  message is truncated rather than pasted whole.

- 3d23272: Fix `operability-safety/stateful-control-introspectability` erroring on every
  page that holds a state-bearing control. `details.opaque` carried objects,
  which `AuditResultSchema` rejects; each finding is now one line of text.

## 1.0.0

### Major Changes

- 5c84ed9: **Removed 18 audits with no proven consumer ("not a factor").** They no longer
  run, no longer appear in any report, and no longer emit a `CheckResult` under
  their old id. An adversarial evidence review — one researcher per audit, tasked
  with _redeeming_ it by naming a consumer with grade A/B evidence — could not
  find one for any of these: either nothing reads the signal, or the only thing
  that ever did publicly stopped (OpenAI archived the ai-plugin.json spec; Google
  states it no longer uses rel=prev/next). Shipping them as informative would
  have kept noise on the report with a badge attached, so they are deleted.

  Removed audit ids: 1.21, 3.10, 3.16, 4.12, 4.14, 4.17, 5.4, 5.11, 5.17, 5.25,
  6.12, 6.16, 7.1, 8.5, 8.6, 8.17, 8.21, 10.12.

  **Expect scores to move for the same site.** Every category score, the overall
  score, and `readinessVitals` / the derived `readinessScore` can come out
  different — the removed checks are gone from the denominators. Audit 8.21
  (framework-detection) in particular used to feed a near-constant pass into the
  technical vital, propping it up regardless of the site; that unearned signal is
  gone, so the new number can be lower and is the honest one.

  **Consumers keying on these check ids must migrate via `migration-map.json`,**
  shipped in the core package and keyed by v1 audit id. Each entry carries
  `slug`, `status: "removed"`, `reason: "not-a-factor"`, and a `link` to that
  audit's rationale anchor. Look every missing id up there before treating its
  absence as a scan failure; a `"removed"` id has no replacement to re-point a
  dashboard at. See `MIGRATION.md`.

  Full rationale — steelmanned claim, why it is not a factor, verdict and sources
  per audit, plus the complete research dossiers — lives in
  `docs/evidence/sunset/not-a-factor.md`.

  Also in this release: the exported `calculateCategoryScore` now excludes
  informative checks from its mean, so its return value changes for any input
  containing them (previously they counted like any other check). Callers
  constructing `CheckResult` objects directly should expect a different result
  for the same array. The deprecation machinery — `AuditMeta.deprecated` /
  `CheckResult.deprecated` (`DeprecationNotice { notice, link }`), the
  `isInformative` predicate, and the report's deprecation-notice rendering — is
  kept for future deprecations and the planned informative tier.

## 0.4.0

### Minor Changes

- 7fe831f: Add structured scan progress events:
  - Core: typed `ScanEvent` stream via `runScan(url, { onEvent })` — phase/unit events with computed monotonic `fraction` and `elapsedMs`, per-audit progress, and `unit:fail` visibility for errored audits
  - CLI: interactive progress renderer (spinner, progress bar, ETA, per-phase summary lines) and `--progress-json` NDJSON event stream on stderr
  - MCP: `notifications/progress` forwarded when the request carries a `progressToken`

  Breaking (pre-1.0): the legacy progress callback forms were removed, not just deprecated —
  - `runScan(url, onProgress, pageOverrides, signal)` → use `runScan(url, { onEvent, pages, signal })`
  - `runAudits(ctx, config, (completed, total) => …)` → use `runAudits(ctx, config, (event: AuditProgressEvent) => …)`; an optional precomputed `AuditPlan` from `planAudits` can be passed as a fourth argument
  - The `ProgressCallback` and `AuditProgressFn` types are no longer exported

## 0.3.0

### Minor Changes

- 5569df0: Add 8 new AI-readiness audits:
  - SVG context bloat — detects inline SVGs bloating agent context (6.18)
  - Token-to-content ratio — flags pages where markup tokens dwarf actual content (6.19)
  - Fake headings — detects heading-styled elements that skip semantic `<h1>`–`<h6>` tags (6.20)
  - Form backend actionability — checks forms expose actionable backends agents can submit to (5.27)
  - Product transactional certainty — verifies Product schema carries machine-readable offer/price/availability signals (3.24)
  - TDM-Rep data-mining rights — detects declared text-and-data-mining usage rights (2.27)
  - AI crawler vs conversational agent separation — checks robots.txt distinguishes training crawlers from user-driven agents (2.28)
  - OpenAPI description quality — scores endpoint descriptions for LLM tool-calling usability (5.26)

## 0.2.4

### Patch Changes

- 23ad2b8: Relicense the project and published packages from GPL-3.0-only to Apache-2.0.

## 0.2.3

### Patch Changes

- c845f40: Use package metadata for generated report and MCP version labels, and avoid stale static docs version badges.

## 0.2.2

### Patch Changes

- 229c08b: Add launch, showcase, and badge assets, and refresh generated report and MCP version labels.

## 0.2.1

### Patch Changes

- 939a2c6: Improve package discoverability with clearer descriptions, npm README pages, expanded keywords, promotion assets, and an accurate CLI version banner.

## 0.2.0

### Minor Changes

- 54ef55c: Initial release of Agent Lighthouse:
  - Core gatherer & audit engine with 10 audit categories for agentic readiness
  - Standalone zero-dependency HTML report generator with SVG score gauges
  - Zero-config terminal CLI (`@forkpoint/agent-lighthouse`)
  - Model Context Protocol (MCP) server
