---
audit: machine-discovery/three-way-freshness-lag
category: machine-discovery
source_file: packages/core/src/audits/machine-discovery/three-way-freshness-lag.ts
slug: three-way-freshness-lag
evidence_grade: C
tier: informative
disposition: "new in v2 — graduated from proposal 2026-08-23"
reviewed: 2026-12-26
graduated: 2026-08-23
sources:
  - bing-indexnow
  - google-sitemap-formats
  - rfc4287
---

# Three-way freshness lag and orphaned fresh content

> Shipped in v2. Evidence grade **C** · informative tier (weight 0) · partial overlap · implementation: `multi-page`

## What it checks

Compares the newest content the site actually shows against the newest entry in its sitemap and its feed, and reports content that exists on the site but appears in neither push/pull surface. Also catches generator-level staleness where the feed's own build timestamp trails its newest item.

## Claimed mechanism (falsifiable)

A discovery surface is only useful if it is fresher than organic rediscovery — the stated premise of IndexNow ('it can take days or even weeks for new URLs to be discovered'). Falsifiable claim: a URL reachable from the homepage or a section index, but listed in neither the sitemap nor any feed, is discoverable only by link-following. A pull-based AI crawler that fetches sitemap and feed on a schedule will never see it on that schedule. Second falsifiable claim: when <lastBuildDate>/<feed><updated> is older than the newest item's own pubDate/atom:updated, the generator is not updating its own freshness header, and conditional-poll consumers that key off it will skip the feed entirely. Third: when the newest sitemap lastmod trails the newest on-page dateModified by more than a week, the sitemap is regenerated on a cadence slower than publication.

## Evidence

- **[IndexNow: Instantly Index your Web Content in Search Engines](https://blogs.bing.com/webmaster/october-2021/IndexNow-Instantly-Index-your-web-content-in-Search-Engines)** — Microsoft Bing Webmaster Blog (vendor-doc, URL verified 2026-12-26)
  - Confirms the key-file-at-root verification flow and the motivation (organic discovery 'can take days or even weeks'). No published crawl-latency SLA.
- **[Build and submit a sitemap](https://developers.google.com/search/docs/crawling-indexing/sitemaps/build-sitemap)** — Google Search Central (vendor-doc, URL verified 2026-12-26)
  - Direct quote: 'Google uses the <lastmod> value if it's consistently and verifiably (for example by comparing to the last modification of the page) accurate.' The value 'should reflect the date and time of the last significant update to the page… an update to the copyright date is not [significant].' priority and changefreq are ignored. The limit per sitemap file is 50MB uncompressed and 50,000 URLs.
- **[RFC 4287 — The Atom Syndication Format](https://www.rfc-editor.org/rfc/rfc4287)** — IETF (spec, URL verified 2026-08-20)
  - Sec 4.1.2: atom:entry MUST contain exactly one atom:id and exactly one atom:updated. The id is a permanent, universally unique IRI that 'must not change across different instantiations of the entry'. The updated time is the 'most recent modification time that the publisher considers significant'. atom:entry MUST also contain atom:summary in two cases: when atom:content carries a src attribute, and is thus empty, and when content is Base64-encoded. MUST NOT contain more than one atom:summary.

## Example failure

A news site migrates to a new CMS. The homepage lists 12 articles from the last 48 hours. sitemap.xml is regenerated nightly by a cron job that silently started failing 11 days ago. The RSS feed is served from a CDN cache with a 30-day TTL and no purge hook. Every article of the last 11 days is an orphan in both surfaces. Link-following crawlers eventually find them; polling agents that fetch only sitemap.xml and /feed see a site that stopped publishing 11 days ago, and the site disappears from freshness-weighted answer surfaces while every page individually passes SEO audits.

## Scoring

**Grade: C** — No cited source sets a freshness window or documents a cost for a sitemap or feed that trails the site. Google says "The `<lastmod>` value should reflect the date and time of the last significant update to the page" and that it uses the value only if it is "consistently and verifiably" accurate ([Build and submit a sitemap](https://developers.google.com/search/docs/crawling-indexing/sitemaps/build-sitemap), verified 2026-12-26). That is a per-URL accuracy rule. It sets no update deadline, and the cost of inaccuracy is that Google ignores the value. `machine-discovery/sitemap-lastmod-verifiability` grades that rule. Bing's IndexNow post gives the motivation for push indexing: "It can take days or even weeks for new URLs to be discovered and indexed in search engines" ([Bing Webmaster Blog](https://blogs.bing.com/webmaster/october-2021/IndexNow-Instantly-Index-your-web-content-in-Search-Engines), verified 2026-12-26). It never mentions sitemaps, feeds or `lastBuildDate`. The seven-day window and the claim that pollers skip a feed whose build timestamp trails its items are the audit's own. That is grade C.

The tier is informative. A lag still fails, and a dead URL or unordered feed still warns, all at weight 0, so no verdict moves the score.

Counting search engines as consumers does not raise the grade, because the sources above are already search engines. Google does read `<lastmod>`, "if it's consistently and verifiably … accurate", but the page sets no timeframe for updating a sitemap, and calls a submitted sitemap "merely a hint" (verified 2026-12-26). The audit's window is its own.

## Implementation deviations

- **Renamed** from `three-way-freshness-lag-and-orphaned-fresh-content`, which
  exceeds the 64-character id cap. Only the freshness half ships here.
- **The orphan set is not computed.** `machine-discovery/discovery-index-coverage`
  owns it, so one defect is not scored twice.
- **The SITE set is the pages the scan already fetched.** No extra section or
  listing pages are crawled.
- **Lag is one number per surface**, not per URL. Per-URL comparison is
  `machine-discovery/sitemap-lastmod-verifiability`.
- **Subpath sitemap scope.** On a subpath homepage, the shared sitemap gatherer
  keeps only same-origin URLs under that directory.
- **Every date goes through `parseFeedDate`.** A timestamp without a timezone
  yields `undefined` rather than a guess. Sitemap `<lastmod>` must also pass
  `isW3CDateTime`.
- **Dead sitemap URLs are sampled, not swept.** `sampleEntries` takes 5 URLs
  across the tree.
- **A dead URL or an unordered feed warns; a lag fails.** A sampled 404 shows
  a stale sitemap but does not measure how stale.
- **The IndexNow source carries one point only:** organic rediscovery takes days
  to weeks. The Google sitemap doc supports the `<lastmod>` assertion, and RFC
  4287 supports reading `atom:updated`.
- **The page date excludes the `Last-Modified` header.** The newest page
  date is the newest of JSON-LD `dateModified` and `datePublished`, and the
  `article:modified_time`, `article:published_time`, `og:updated_time` and
  `date` meta tags. A server that stamps `Last-Modified` with the response
  time would make every older sitemap `lastmod` look like a lag.
  `sitemap-lastmod-verifiability` refuses that header as contradicting
  evidence for the same reason. A page with no content date leaves the
  page surface undated.
- **Thresholds and the build-timestamp rule have no consumer source.** The
  seven-day window, and the claim that consumers polling on
  `<lastBuildDate>` skip new items, are not stated by any cited source.
  Only the Bing IndexNow post carries the "days or even weeks" sentence;
  the IndexNow documentation page does not (both read 2026-12-24).
- **The noindex test reads `name` before `content`.** A robots meta tag
  written with `content` first is not counted as noindex.

## Review history

- 2026-12-26: a page whose only date was a response-time `Last-Modified` header failed against a 30-day-old sitemap. The header is no longer read as a page date; the page side uses the dates the content publishes. Verdict correction; grade and tier unchanged.
- 2026-12-26: grade B, scored, weight 0.6 → grade C, informative, weight 0.
  The deviations already recorded that the seven-day window and the
  build-timestamp rule have no consumer source. Google's build-sitemap page
  and Bing's IndexNow post were re-fetched: neither sets a time window or
  names a cost for a stale sitemap or feed. Removed `indexnow-doc` and its
  Evidence entry: the protocol page covers key-file verification and
  response codes, nothing this audit measures. Verdict logic unchanged.
- 2026-12-26: re-checked under the policy change that counts documented Google Search and Bing consumers toward a grade (docs/evidence/policy.md, "Search engines count as consumers"). The 13.0.0 C grade already weighed Google and Bing, and neither documents a freshness window, so the grade holds at C, informative.
