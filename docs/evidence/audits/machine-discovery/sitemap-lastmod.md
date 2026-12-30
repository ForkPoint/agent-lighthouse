---
audit: machine-discovery/sitemap-lastmod
category: machine-discovery
source_file: packages/core/src/audits/machine-discovery/sitemap-lastmod.ts
slug: sitemap-lastmod
evidence_grade: A
disposition: "keep — fix required"
reviewed: 2026-12-24
recommended_tier: scored
consumers:
  - "Applebot (Siri, Spotlight, Safari, Apple Intelligence grounding)"
  - Bingbot → Microsoft Copilot and Bing AI answers
  - Googlebot → AI Overviews / AI Mode / Gemini grounding
  - NLWeb ingestion tooling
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
  - nlweb-repo-howto
---

# sitemap-lastmod (`1.10`)

> content-discoverability · source `sitemap-lastmod.ts` · review verdict **fix** · evidence grade **A** · disposition: **keep — fix required**

## What it checks

The share of `<url>` entries in the site's sitemap that carry a non-empty `<lastmod>`. At least 80% passes; less fails at medium priority. No sitemap, or one with no entries, is not applicable. A sitemap file in no supported format fails.

A text sitemap is not applicable: the [format](https://www.sitemaps.org/protocol.html#otherformats) lists URLs and nothing else, so it cannot carry a date. For an RSS or Atom feed used as a sitemap, `<pubDate>` or `<updated>` counts as the date, as the protocol defines (verified 2026-12-30).

Too few dates is not applicable when at least as many declared or child sitemap files gave no usable answer (a refusal, a rate limit, a server error or nothing) as files that listed URLs: the unread files may carry the dates. A missing or malformed child does not excuse the rest, and a read that reached the entry cap is judged as it stands.

Bing calls `<lastmod>` "a key signal" for recrawl priority, and Google uses it "if it's consistently and verifiably accurate" ([Google](https://developers.google.com/search/docs/crawling-indexing/sitemaps/build-sitemap), verified 2026-12-24). The date is not checked here; `sitemap-lastmod-verifiability` compares it with the page.

## Evidence

### Signal: sitemap.xml for AI crawler discovery — grade B (technical-infra)

**Mechanism:** A valid sitemap.xml referenced from robots.txt, with absolute URLs and accurate <lastmod>, increases the set of URLs that AI-feeding crawlers discover and the speed at which changed pages are re-fetched. Falsifiable form: URLs present only in the sitemap (not reachable by internal links) are crawled by AI-feeding crawlers, and adding accurate lastmod shortens time-to-refetch after an edit.

**Grade: B** — Sitemaps are a stable, universally implemented de facto standard. Google documents consuming them directly: "Google reads your sitemap regularly, so be sure to include all the content that you want Google to crawl." That reaches AI Overviews and AI Mode through the same index. That is one documented consumer, not the AI vendors themselves: OpenAI's bots page, Anthropic's crawler article and Perplexity's documentation never mention sitemaps, and Google's AI optimization guide asks only that a page be "indexed and eligible to be shown in Google Search with a snippet" and that the site be "included in Search generative AI features in Search Console"; it never mentions sitemaps (verified 2026-12-26). Server logs showing GPTBot and ClaudeBot fetching `/sitemap.xml` are single-site reports. Well-established mechanism, weak AI-specific proof, is grade B.

**Evidence:** Sitemaps are a stable, universally-implemented de facto standard (protocol 0.9, 50k URLs / 50MB limits, robots.txt `Sitemap:` discovery). Google documents consuming them directly: 'Google reads your sitemap regularly, so be sure to include all the content that you want Google to crawl'. It also recommends <lastmod>. And Google's AI-features guidance makes AI Overviews and AI Mode eligibility conditional on ordinary Search indexing, so sitemap-driven discovery transitively feeds an AI surface. The same applies through Bing's index, which grounds Copilot. Vercel's crawl-waste data supplies an indirect argument. ChatGPT wastes 34.82% of fetches on 404s, and Claude 34.16%, against Googlebot's 8.22%. That is the signature of crawlers working from stale link graphs — precisely the failure a current sitemap with accurate lastmod mitigates.

**Counter-evidence:** No AI crawler vendor documents sitemap consumption. OpenAI's bots page, Anthropic's crawler article and Perplexity's docs never mention sitemaps, and Google's AI optimization guide adds only a Search Console inclusion setting to ordinary Search eligibility, with no sitemap requirement (verified 2026-12-26). Server-log reports that GPTBot and ClaudeBot request /sitemap.xml exist but are single-site blog analyses, not controlled experiments — treat as suggestive only. The defensible framing is: sitemaps are proven for the Google/Bing indexes that ground several AI answer surfaces, and unproven-but-plausible for the direct AI crawlers. Note also that <lastmod> must be the page's real modification date, not the generation date, or the signal is actively misleading.

### Signal: sitemap.xml — XML sitemap published and referenced from robots.txt — grade A (discovery-infra)

**Mechanism:** Publishing a valid XML sitemap and declaring it via the robots.txt Sitemap: directive causes AI-serving crawlers to discover and re-crawl a larger, fresher set of URLs than link-graph traversal alone would reach; accurate <lastmod> raises recrawl priority. Falsifiable: if AI crawlers never fetch /sitemap.xml and coverage/freshness of AI-cited URLs is unchanged when a sitemap is added or removed, the claim fails.

**Grade: A** — Three independent vendor confirmations name the file. Apple's Applebot documentation stated verbatim that "Applebot accesses many kinds of resources from web servers, including but not limited to robots.txt, sitemaps, RSS feeds, HTML…". Bing documents sitemap consumption for the index behind Copilot. Google recommends the `Sitemap:` directive and `<lastmod>`. Named consumers stating they read the file is the grade-A bar. The counter-evidence is published with it rather than buried. OpenAI, Anthropic and Perplexity document no URL-discovery mechanism at all, and Apple's June 2026 revision quietly dropped the sentence. The A therefore covers crawlers backed by a search index, not pure-LLM fetchers.

**Evidence:** Three independent vendor confirmations. (1) Apple's own Applebot documentation stated verbatim that 'Applebot accesses many kinds of resources from web servers, including but not limited to robots.txt, sitemaps, RSS feeds, HTML…' — a direct, named-consumer statement for a crawler that feeds Siri and Apple Intelligence. (2) Bing's July 2025 webmaster post is explicitly framed around AI. Sitemap freshness signals 'directly influence how quickly updates are reflected in search results and AI generated answers'. lastmod 'remains a key signal, helping Bing prioritize URLs for recrawling and reindexing'. And accurate sitemap signals help 'AI-powered experiences like Copilot'. (3) Google's chain is transitive but airtight: AI Overviews/AI Mode eligibility requires that 'a page must be indexed and eligible to be shown in Google Search with a snippet', and Google supports the sitemaps protocol for discovering exactly those URLs. The sitemaps.org protocol further notes the robots.txt Sitemap: directive 'is independent of the user-agent line', so it is visible to every crawler that parses robots.txt — which includes GPTBot, ClaudeBot and PerplexityBot by their own documented robots.txt compliance.

**Counter-evidence:** Substantial and must be published alongside the claim. OpenAI's crawler documentation, Anthropic's crawler documentation, and Perplexity's crawler documentation contain zero mentions of sitemaps — none of the three pure-LLM vendors documents any URL-discovery mechanism at all. Apple's June 2026 revision of the Applebot page silently removed the sitemaps/RSS sentence, so the strongest quote is now only available as an archived snapshot. Google itself downgrades the guarantee: 'submitting a sitemap is merely a hint: it doesn't guarantee that Google will download the sitemap or use the sitemap for crawling URLs on the site'. It also treats sitemap inclusion as only 'a weak signal' for canonicalization. Empirically, the Vercel and MERJ data cuts against sitemap-driven crawling for LLM bots. ChatGPT spends 34.82% of fetches on 404s, and Claude 34.16%, against Googlebot's 8.22%. That is the signature of crawling from stale memory and hallucinated paths, not from a current sitemap. Claims circulating in SEO gray literature that GPTBot and ClaudeBot only began requesting sitemap.xml around March 2026 are unverified by any primary source and should not be cited.

## Implementation deviations

- **Text and feed sitemaps (2026-12-30).** Both used to fail as malformed. URLs
  from a text sitemap are left out of the count when XML files or feeds are
  read beside it.
- **Subpath sitemap scope.** On a subpath homepage, the shared sitemap gatherer
  treats that directory as the site root. It keeps only same-origin URLs under
  it, before the entry cap. A sibling-only sitemap does not count.
- **The 80% threshold has no source.** Bing and Google describe `<lastmod>`
  as a recrawl signal; neither states a coverage share. The fail description
  says crawlers "must re-fetch every page on every visit" without dates;
  no cited source says that.
- **The message rounds.** 399 of 500 is 79.8%, which fails and reads
  "Only 80%".
