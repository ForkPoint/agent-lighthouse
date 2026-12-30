---
audit: machine-discovery/sitemap-exists
category: machine-discovery
source_file: packages/core/src/audits/machine-discovery/sitemap-exists.ts
slug: sitemap-exists
evidence_grade: A
disposition: "keep — grade confirmed 2026-12-26"
reviewed: 2026-12-30
recommended_tier: scored
consumers:
  - Bingbot → Microsoft Copilot and Bing AI answers
  - Googlebot → AI Overviews / AI Mode / Gemini grounding
signals:
  - name: sitemap.xml for AI crawler discovery
    grade: B
    domain: technical-infra
  - name: sitemap.xml — XML sitemap published and referenced from robots.txt
    grade: A
    domain: discovery-infra
sources:
  - sitemaps-protocol
  - google-crawl-budget-docs
  - google-ai-features-trust
  - vercel-rise-of-ai-crawler
  - openai-crawlers-user-agents
  - perplexity-crawlers-docs
  - apple-applebot-archived-2025
  - applebot-doc
  - bing-sitemaps-ai-search
  - google-sitemap-formats
  - anthropic-crawler-docs
  - google-sitemaps-overview-small-sites
---

# sitemap-exists (`1.7`)

> content-discoverability · source `sitemap-exists.ts` · evidence grade **A** · tier **scored** (weight 1.0)

## What it checks

Reads sitemap declarations from the origin's robots.txt. If none covers the scanned site, probes `sitemap.xml`, `sitemap-index.xml`, and `sitemap_index.xml`. For a detected or declared subpath homepage, probes its directory before the origin root. Reports whether a readable sitemap covers that site.

The [Sitemaps protocol](https://www.sitemaps.org/protocol.html#location) permits a sitemap under a directory to describe URLs beneath it (verified 2026-10-05). This changes discovery scope, not the evidence grade. The documented Google and Bing consumer paths below still govern grade A.

A sitemap may be XML, an RSS 2.0 or Atom feed, or a text file with one URL per line. The [Sitemaps protocol](https://www.sitemaps.org/protocol.html#otherformats) defines all three, and [Google](https://developers.google.com/search/docs/crawling-indexing/sitemaps/build-sitemap) accepts all three (both verified 2026-12-30). A file in any of them passes. A file in none of them is present and broken, and fails.

## Evidence

### Signal: sitemap.xml for AI crawler discovery — grade B (technical-infra)

**Mechanism:** A valid sitemap.xml referenced from robots.txt, with absolute URLs and accurate <lastmod>, increases the set of URLs that AI-feeding crawlers discover and the speed at which changed pages are re-fetched. Falsifiable form: URLs present only in the sitemap (not reachable by internal links) are crawled by AI-feeding crawlers, and adding accurate lastmod shortens time-to-refetch after an edit.

**Grade: B** — Sitemaps are a stable, universally implemented de facto standard. Google documents consuming them directly: "Google reads your sitemap regularly, so be sure to include all the content that you want Google to crawl." That reaches AI Overviews and AI Mode through the same index. That is one documented consumer, not the AI vendors themselves: OpenAI's bots page, Anthropic's crawler article and Perplexity's documentation never mention sitemaps, and Google's AI optimization guide asks only that a page be "indexed and eligible to be shown in Google Search with a snippet" and that the site be "included in Search generative AI features in Search Console"; it never mentions sitemaps (verified 2026-12-26). Server logs showing GPTBot and ClaudeBot fetching `/sitemap.xml` are single-site reports. Well-established mechanism, weak AI-specific proof, is grade B.

**Evidence:** Sitemaps are a stable, universally-implemented de facto standard (protocol 0.9, 50k URLs / 50MB limits, robots.txt `Sitemap:` discovery). Google documents consuming them directly: 'Google reads your sitemap regularly, so be sure to include all the content that you want Google to crawl'. It also recommends <lastmod>. And Google's AI-features guidance makes AI Overviews and AI Mode eligibility conditional on ordinary Search indexing, so sitemap-driven discovery transitively feeds an AI surface. The same applies through Bing's index, which grounds Copilot. Vercel's crawl-waste data supplies an indirect argument. ChatGPT wastes 34.82% of fetches on 404s, and Claude 34.16%, against Googlebot's 8.22%. That is the signature of crawlers working from stale link graphs — precisely the failure a current sitemap with accurate lastmod mitigates.

**Counter-evidence:** No AI crawler vendor documents sitemap consumption. OpenAI's bots page, Anthropic's crawler article and Perplexity's docs never mention sitemaps, and Google's AI optimization guide adds only a Search Console inclusion setting to ordinary Search eligibility, with no sitemap requirement (verified 2026-12-26). Server-log reports that GPTBot and ClaudeBot request /sitemap.xml exist but are single-site blog analyses, not controlled experiments — treat as suggestive only. The defensible framing is: sitemaps are proven for the Google/Bing indexes that ground several AI answer surfaces, and unproven-but-plausible for the direct AI crawlers. Note also that <lastmod> must be the page's real modification date, not the generation date, or the signal is actively misleading.

### Signal: sitemap.xml — XML sitemap published and referenced from robots.txt — grade A (discovery-infra)

**Mechanism:** Publishing a valid XML sitemap and declaring it via the robots.txt Sitemap: directive causes AI-serving crawlers to discover and re-crawl a larger, fresher set of URLs than link-graph traversal alone would reach; accurate <lastmod> raises recrawl priority. Falsifiable: if AI crawlers never fetch /sitemap.xml and coverage/freshness of AI-cited URLs is unchanged when a sitemap is added or removed, the claim fails.

**Grade: A** — Two search-index vendors document reading the file. Bing documents sitemap consumption for the index behind Copilot. Google reads sitemaps for Search and recommends the `Sitemap:` directive and `<lastmod>`. Apple's Applebot page once named sitemaps too, but its June 2026 revision dropped the sentence, so Applebot is no longer counted as a consumer. Named consumers stating they read the file is the grade-A bar. The counter-evidence is published with it rather than buried. OpenAI, Anthropic and Perplexity document no URL-discovery mechanism at all, and Apple's June 2026 revision quietly dropped the sentence. The A therefore covers crawlers backed by a search index, not pure-LLM fetchers.

**Evidence:** Three independent vendor confirmations. (1) Apple's own Applebot documentation stated verbatim that 'Applebot accesses many kinds of resources from web servers, including but not limited to robots.txt, sitemaps, RSS feeds, HTML…' — a direct, named-consumer statement for a crawler that feeds Siri and Apple Intelligence. (2) Bing's July 2025 webmaster post is explicitly framed around AI. Sitemap freshness signals 'directly influence how quickly updates are reflected in search results and AI generated answers'. lastmod 'remains a key signal, helping Bing prioritize URLs for recrawling and reindexing'. And accurate sitemap signals help 'AI-powered experiences like Copilot'. (3) Google's chain is transitive but airtight: AI Overviews/AI Mode eligibility requires that 'a page must be indexed and eligible to be shown in Google Search with a snippet', and Google supports the sitemaps protocol for discovering exactly those URLs. The sitemaps.org protocol further notes the robots.txt Sitemap: directive 'is independent of the user-agent line', so it is visible to every crawler that parses robots.txt — which includes GPTBot, ClaudeBot and PerplexityBot by their own documented robots.txt compliance.

**Counter-evidence:** Substantial and must be published alongside the claim. OpenAI's crawler documentation, Anthropic's crawler documentation, and Perplexity's crawler documentation contain zero mentions of sitemaps — none of the three pure-LLM vendors documents any URL-discovery mechanism at all. Apple's June 2026 revision of the Applebot page silently removed the sitemaps/RSS sentence, so the strongest quote is now only available as an archived snapshot. Google itself downgrades the guarantee: 'submitting a sitemap is merely a hint: it doesn't guarantee that Google will download the sitemap or use the sitemap for crawling URLs on the site'. It also treats sitemap inclusion as only 'a weak signal' for canonicalization. Empirically, the Vercel and MERJ data cuts against sitemap-driven crawling for LLM bots. ChatGPT spends 34.82% of fetches on 404s, and Claude 34.16%, against Googlebot's 8.22%. That is the signature of crawling from stale memory and hallucinated paths, not from a current sitemap. Claims circulating in SEO gray literature that GPTBot and ClaudeBot only began requesting sitemap.xml around March 2026 are unverified by any primary source and should not be cited.

## How it scores

**Grade: A** — Two search-index vendors document reading the file for the indexes behind their AI answers. Bing "recommends submitting XML sitemaps following the Sitemap specification" "to help ensure full site discovery and indexing coverage", "both for traditional search and AI-powered experiences like Copilot" ([Bing Webmaster Blog, July 2025](https://blogs.bing.com/webmaster/July-2025/Keeping-Content-Discoverable-with-Sitemaps-in-AI-Powered-Search), verified 2026-12-26). That recommendation is not scoped by site size. Google reads sitemaps for Search, and AI Overviews and AI Mode draw on the Search index. A named consumer that documents reading the file is the grade-A bar. The grade covers search-index crawlers. OpenAI, Anthropic and Perplexity document no sitemap use.

Google narrows the cost of absence for its own crawler. A sitemap may be unnecessary for a site of "about 500 pages or fewer" whose important pages Googlebot can reach by links from the home page ([Google: Do I need a sitemap?](https://developers.google.com/search/docs/crawling-indexing/sitemaps/overview), verified 2026-12-26). That limits how loudly absence should fail, so absence fails at `high` priority, not `critical`. It does not lower the grade, because Bing's recommendation has no such limit.

## Implementation deviations

- **Subpath sitemap scope.** On a subpath homepage, the shared sitemap gatherer
  treats that directory as the site root. A homepage served as `index.html` or
  as a `home` page (`/en/home/`) uses the directory that holds it (`/en/`).
  Robots.txt declarations come from the origin. The conventional sitemap names
  are tried under that directory before the origin fallbacks.
- **Only same-origin URLs under that directory are kept**, before the entry cap
  and sampling. Relative or malformed `loc` values in the site's own files are
  kept, so content audits can report them.
- **A sibling-only sitemap does not count** as this site's sitemap.

- **A bare domain that redirects every path to a homepage on another host**
  is not where the site keeps its files. The scan reads robots.txt, the
  sitemap and the other root files from the host that serves the homepage.
- **A bot wall answering 200 in place of the sitemap** is no answer. The
  audit reports that presence could not be established.

- **Text sitemaps are recognised by content, not by file name.** The first line
  must be an absolute URL, and so must more than half of all lines. Google
  also asks for a `.txt` extension; the protocol allows any name, so the name
  is not judged. Once a file qualifies, a bad line is kept as an entry for
  `sitemap-absolute-urls` to report.
- **A feed counts only where a sitemap is expected**: declared with a
  `Sitemap:` line, listed in a sitemap index, or served at a conventional
  sitemap path. A feed the pages merely link to is not a sitemap.
- **A sitemap declared on another host is named, not read.** Google says a
  `Sitemap:` URL "doesn't have to be on the same host as the robots.txt file"
  (https://developers.google.com/crawling/docs/robots-txt/robots-txt-spec,
  verified 2026-12-30). The scan stays on the site it was given. If no sitemap
  is found on the site either, the audit is not applicable instead of failing.
- **A Markdown list of links is not a sitemap.** No source documents a crawler
  that reads one. Declared beside a readable XML sitemap, it changes nothing.

## Limits

A content-page scan does not infer a subpath site root. Declare the mount's homepage when automatic detection cannot identify it. The walk reads at most ten child sitemaps and collects at most 500 retained entries. If the child limit or unreadable children in a shared index prevent a verdict on sitemap presence, this audit returns not applicable rather than failing absence. The same holds when a sitemap declared in robots.txt, or every location tried, gives no conclusive answer: a refusal (403, 405), a rate limit (429), an unfinished redirect, a server error, a bot wall or no response. A 404, a 410, or a 200 whose body is not a sitemap is evidence that no sitemap exists there. A sitemap submitted only in Google Search Console or Bing Webmaster Tools, and not declared in robots.txt or served at a conventional path, is invisible to the scan; the failure text says so. Origin robots.txt remains authoritative for crawler rules.

## Deferred

- Absence fails at `high` priority on every site, small or large. Google's
  small-site exception depends on internal linking, which this audit does not
  measure, so the priority is not scoped by site size.
- An empty `<urlset>` passes as "valid structure"; entries are not required.
- Gzip sitemap decoding.

## Review history

- 2026-12-30: text sitemaps and RSS or Atom feeds are read. A site whose only
  sitemap was in one of those formats used to fail at `critical` priority as
  malformed, although Google and the protocol accept it. Grade unchanged.
- 2026-12-30: a site whose only declared sitemap is on another host is not
  applicable. It used to fail as having none.
- 2026-12-30: Common Crawl's FAQ says CCBot "utilizes any Sitemap announced in
  the robots.txt file". That is a further documented consumer. The grade
  already stood at A without it.
- 2026-12-27: a homepage served in place of the file by a redirecting bare
  domain no longer fails as a malformed sitemap. In a 684-site run this was
  28 failures, and several of those sites publish a sitemap on `www`.
- 2026-12-26: grade A confirmed. Bing's July 2025 post, re-fetched, still
  recommends XML sitemaps for "AI-powered experiences like Copilot" with no
  site-size limit. Google's "about 500 pages or fewer" line narrows the cost
  of absence for Googlebot only. Added `google-sitemaps-overview-small-sites`.
  Removed `nlweb-repo-howto`, a HowTo-markup source that says nothing about
  sitemaps, and the NLWeb consumer it stood for.
- 2026-12-26 (wording): the description and failure text no longer name
  Perplexity or ChatGPT search as sitemap readers. No cited source documents
  either one reading sitemaps. The text now names the Bing index behind
  Copilot and the Google Search index behind AI Overviews and AI Mode.
  Verdict unchanged.
- 2026-12-26 (13.1.0): absence now fails at `high`, not `critical`, priority,
  after Google's small-site line. A walk where every location answered a
  server error or no response is not applicable instead of absent. The
  failure text names console-submitted sitemaps the scan cannot see. Applebot
  dropped from the consumers: Apple's current page no longer names sitemaps.
  Grade A held under the policy's search-consumer rule, which this audit
  already relied on.
