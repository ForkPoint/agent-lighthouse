---
audit: access-crawl-control/bot-content-delta-declared
category: access-crawl-control
source_file: packages/core/src/audits/access-crawl-control/bot-content-delta-declared.ts
slug: bot-content-delta-declared
evidence_grade: C
tier: informative
disposition: "new in v2 — graduated from proposal 2026-08-22"
reviewed: 2026-12-26
graduated: 2026-08-22
sources:
  - google-paywalled-content
  - google-spam
  - openai-crawlers-user-agents
  - openai-searchbot-ips
  - anthropic-crawlers
  - perplexity-crawlers-doc
  - chromium-dash-stable
  - cloudflare-verified-bots-policy
  - google-verify-requests
  - cloudflare-block-ai-bots
  - cloudflare-challenge-bad-bots
  - cloudflare-super-bot-fight-mode
---

# Bot-specific content delta declared, not cloaked

> Shipped in v2. Evidence grade **C** · informative tier (weight 0) · unique · implementation: `multi-page`

## What it checks

Measures whether the site serves materially different content to AI crawler user-agents than to a browser, and — when it does — whether that difference is declared with the structured data Google specifies for restricted content. Google treats an undeclared delta served to its own crawlers as cloaking. No AI vendor documents the same rule for the crawlers this audit probes.

When a crawler request gets less, the audit also fetches the URL once as an unrecognised control bot. If the control bot gets the same reduced page, the reduction is bot management aimed at every unidentified client, not a page keyed on the crawler's name. That warns rather than fails.

## Claimed mechanism (falsifiable)

Google states that `isAccessibleForFree: false` with `hasPart`/`cssSelector` markup 'helps Google differentiate paywalled content from the practice of cloaking, which violates spam policies' (s15) — that is, serving a crawler less than a user is sanctioned _only_ when declared. Falsifiable and directly measurable: extract main text for URL U under a browser UA and under crawler UA C; if len(text_C)/len(text_browser) falls below threshold (or shingle Jaccard drops below ~0.7), the site conditions content on UA. The declaration is equally checkable — and, importantly, the declared `cssSelector` must match a real element in the served HTML, which is where most implementations silently fail. The condition is on the User-Agent naming the crawler. A reduction an unrecognised bot gets as well is not conditioned on that name, so it is not the delta Google's rule addresses.

## Evidence

- **[Paywalled content structured data](https://developers.google.com/search/docs/appearance/structured-data/paywalled-content)** — Google (vendor-doc, URL verified 2026-12-26)
  - `isAccessibleForFree: false` plus `hasPart` with `@type: WebPageElement`, `isAccessibleForFree: false` and a `cssSelector` naming the restricted region. Applies to CreativeWork subtypes (Article, NewsArticle, Blog, Course, HowTo, Review, WebPage, Comment, Message). Google states this markup "helps Google differentiate paywalled content from the practice of cloaking, which violates spam policies" — i.e. serving less content to a crawler is only safe when declared.
- **[OpenAI crawlers and user agents](https://developers.openai.com/api/docs/bots)** — OpenAI (vendor-doc, URL verified 2026-08-20)
  - Exact UA strings and published IP-range JSONs (re-verified 2026-10-19). OAI-SearchBot (`Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) … Chrome/131.0.0.0 Safari/537.36; compatible; OAI-SearchBot/1.4; +https://openai.com/searchbot`) → https://openai.com/searchbot.json. GPTBot (…compatible; GPTBot/1.4; +https://openai.com/gptbot) → https://openai.com/gptbot.json. ChatGPT-User (…compatible; ChatGPT-User/1.0; +https://openai.com/bot) → https://openai.com/chatgpt-user.json. OAI-AdsBot → https://openai.com/adsbot.json. All four JSON endpoints return HTTP 200 (curl-verified). No mention of Web Bot Auth. Note Google-Extended has no UA at all, so it cannot be probed by request.

## Limits

- Every probe leaves the scanner's own address with an AI crawler's name in the User-Agent. It shows how the site answers a request that names the AI crawler. It does not show what the real crawler receives.
- Real bots are told apart by network or signature, not by the string. Cloudflare grants verified status to a bot that "declares who it is deterministically, through a cryptographic Web Bot Auth signature, a published IP list with a stable user-agent, or reverse DNS" ([Cloudflare verified bots policy](https://developers.cloudflare.com/bots/concepts/bot/verified-bots/policy/) (verified 2026-10-19)). OpenAI publishes one IP-range file per bot, for example https://openai.com/gptbot.json and https://openai.com/chatgpt-user.json ([OpenAI crawlers and user agents](https://developers.openai.com/api/docs/bots) (verified 2026-10-19)). Google, whose crawlers this audit does not probe, illustrates the same rule: it documents a reverse-DNS check, or a match against its published IP ranges ([Verifying Google crawlers and fetchers](https://developers.google.com/crawling/docs/crawlers-fetchers/verify-google-requests) (verified 2026-10-19)). The scanner can present none of these.
- The delta this audit reports is UA-keyed. A site that serves the real crawler by verified identity can give it a different page than the probe gets.
- A thinner 200 can be bot management aimed at unidentified clients. For GPTBot, a training crawler, Cloudflare's AI bot policies apply "to Verified bots with that behavior and matching unverified bots", so a Training policy reaches unverified requests naming a training crawler ([Cloudflare Block AI bots](https://developers.cloudflare.com/bots/additional-configurations/block-ai-bots/) (verified 2026-12-24)). The legacy Block AI bots setting is gone from the page. Cloudflare's own example rules do exactly this: `(cf.bot_management.verified_bot)` skips all remaining custom rules, so "Known good bots ... bypass all custom rules", and `(cf.bot_management.score lt 30 and not cf.bot_management.verified_bot)` blocks other automated traffic ([Cloudflare Challenge bad bots](https://developers.cloudflare.com/waf/custom-rules/use-cases/challenge-bad-bots/) (verified 2026-10-20)). Super Bot Fight Mode likewise gives "Definitely automated traffic", "Likely automated traffic" and "Verified bots" separate responses ([Cloudflare Super Bot Fight Mode](https://developers.cloudflare.com/bots/get-started/super-bot-fight-mode/) (verified 2026-10-20)), so the verified crawler can get the full page while unidentified bots get less.
- The control User-Agent separates the two. If the unrecognised control bot gets the same reduced page as the crawler request, the delta warns. "The same" is checked against the crawler's page: the control text falls short of the browser text, is 80% to 125% of the crawler text's length, and shares its shingles at 0.7 or more. A control that gets some other reduction, such as a challenge or an empty shell, shows nothing, and the delta still fails. If the control bot gets the full page, the reduction is keyed on the crawler's name and still fails. A rule keyed on the name and on verified identity together, serving a stub to look-alikes only, still reads as a name-keyed delta; see Deferred.
- A thin 200 that carries a bot-challenge marker is not compared. It is a refusal, which `access-crawl-control/ai-crawler-edge-parity` reports.

## Example failure

An article renders 6,200 chars of body text to Chrome. The same URL fetched as `GPTBot/1.4` returns 200 with 480 chars — headline, dek, and a subscribe prompt — and the page's JSON-LD NewsArticle omits `isAccessibleForFree` entirely. A request naming GPTBot gets a stub that no structured data explains.

## Scoring

**Grade: C** — The declaration has one documented consumer, Google, and Google's rule is about Google's own crawlers. The paywalled-content page asks publishers to "make sure Googlebot, and Googlebot-News if applicable, can access your page" ([Paywalled content structured data](https://developers.google.com/search/docs/appearance/structured-data/paywalled-content), verified 2026-12-26). Google's spam policy defines cloaking as "presenting different content to users and search engines with the intent to manipulate search rankings" ([Spam policies for Google web search](https://developers.google.com/search/docs/essentials/spam-policies), verified 2026-12-26). This audit probes GPTBot, ClaudeBot and PerplexityBot, not Googlebot. A stub served to a request naming GPTBot is not content served to Google, and no AI vendor documents reading `isAccessibleForFree` or penalising an undeclared delta. Declaring a crawler-specific delta to AI crawlers is a convention with no documented consumer, which is grade C. The tier is informative: every verdict below is reported at weight 0 and moves no score.

An undeclared delta keyed on the crawler's name, a declared selector that matches nothing, or a bot-only longer page fails at High. An undeclared delta whose reduced page the unrecognised control bot gets as well (80% to 125% of the crawler text's length, shingle similarity at least 0.70) warns at Medium. A declared delta whose selector resolves passes.

## Implementation deviations

- Three crawler UAs and three sampled URLs. The sketch said 3-5 URLs. Probes are shared with the other UA-parity audits through `sharedUaProbes`.
- URLs come from the sitemap sample only (`sampleEntries`, even stride), so a re-scan compares the same pages. On a subpath homepage the shared sitemap gatherer keeps only same-origin URLs under that directory.
- A `soft-block` probe is compared, not discarded: it is exactly the delta this audit judges. Every other block class is `access-crawl-control/ai-crawler-edge-parity`'s finding.
- `isAccessibleForFree` is read as a boolean and as the strings "false"/"False".
- The `cssSelector` is resolved with cheerio against the body the browser baseline received.
- An unparseable selector counts as resolving to nothing.
- PerplexityBot is sent as the full string Perplexity documents (https://docs.perplexity.ai/docs/resources/perplexity-crawlers, verified 2026-10-19).
- The ClaudeBot string is observed, not vendor-documented. Anthropic's crawler page names the token but publishes no User-Agent string (https://support.claude.com/en/articles/8896518-does-anthropic-crawl-data-from-the-web-and-how-can-site-owners-block-the-crawler, verified 2026-10-19). A finding for it reports how the site answers a request that carries that observed string.
- Since 2026-10-20 an undeclared delta triggers one control fetch per URL, through `sharedControlProbe`, the same arm and cache `operability-safety/agent-ua-content-divergence-diff` uses. A site with no delta pays no extra request. The control text must fall short of the browser text by this audit's own thresholds (0.6 length, 0.7 shingle similarity), and match the crawler text: 0.8 to 1.25 of its length and 0.7 shingle similarity. A missing, refused or over-limit control arm shows no bot management, so the crawler comparison stands. Before 2026-10-20 there was no control arm, and such a delta failed.
- Since 2026-10-20 a probe that `probeChallenge` in `packages/core/src/gatherers/ua-parity.ts` reads as a challenge is not compared. A challenge marker counts only when the browser body does not carry it too, since Akamai and Imperva inject their script paths into ordinary pages.
- The control arm applies only to an undeclared delta. A declared `cssSelector` that matches nothing fails whoever got the reduced page, because it is a finding about the markup.
- A control 200 that `responseChallenge` reads as a challenge (a `cf-mitigated` header, an Anubis page, or a challenge marker the browser body does not carry) is a refusal, not bot-management evidence. It is the same reading `probeChallenge` gives a probe.
- The browser baseline is a Mac Chrome UA on the current Stable major, 155 (https://chromiumdash.appspot.com/fetch_releases?channel=Stable&platform=Mac&num=1, verified 2026-10-19). It was Chrome 140 before 2026-10-19.
- Since 2026-10-19 the probe strings are read from the bot registry (`packages/core/src/bot-registry.ts`) rather than kept in the gatherer. The strings this audit sends are unchanged.
- Since 2026-10-19 messages, titles and `details` strings say how the site answers a request whose User-Agent names a bot, never that the bot itself is blocked or sees a page. The verdicts did not change.

## Deferred

- **Probe strings updated (2026-12-26).** The drift found on 2026-12-24 is fixed: the browser baseline in `packages/core/src/constants.ts` now sends Chrome/159, the current Stable for Mac, and the bot registry sends Perplexity's current strings, `Mozilla/5.0 (compatible; PerplexityBot/1.0; +https://perplexity.ai/perplexitybot)` and `Mozilla/5.0 (compatible; Perplexity-User/1.0; +https://perplexity.ai/perplexity-user)`.

- **No JavaScript execution.** A restricted body injected after hydration reads
  as a selector that resolves to nothing. A headless browser would settle it.
- **The thresholds are fixed** at a 0.6 length ratio and 0.7 shingle
  similarity. Boilerplate-heavy pages can cross either line without a real
  delta. Both metrics are always reported.
- **Only the first complete declaration is read.** A page with several
  CreativeWork nodes is judged on the first that validates.
- **The inverse case is reported, not diagnosed.** Bot text materially longer
  than browser text is flagged. Telling keyword stuffing from an expanded print
  view needs a human.
- **A stub served only to unverified look-alikes of the named crawler fails.**
  The control bot names no crawler, so it cannot show a rule that keys on the
  crawler's name and on verified identity together. Only a request from the
  crawler's published addresses would.
- **The control match is strict for short stubs.** Five-word shingles move fast
  on a page under about 50 words: one differing word, such as a request id or a
  timestamp, in a 30-word stub gives a similarity near 0.68. A bot-management
  stub that carries per-request noise then fails as name-keyed, which is the
  behaviour before the control arm existed. A word-set comparison for short
  texts would settle it.

## Review history

- 2026-12-26: grade A, scored, weight 1.0 → grade C, informative, weight 0.
  The only consumer source is Google's paywalled-content page, which names
  Googlebot and Googlebot-News, and Google's cloaking policy is about
  content served to search engines. The audit probes AI crawler names
  only, so the A grade did not cover its population. The Example failure's
  claim that ChatGPT and Perplexity cite the stub had no source and was
  removed. Added `google-spam` for the cloaking definition. Verdict logic
  unchanged.
- 2026-12-26: re-read under the policy change that counts a documented
  Google Search or Bing consumer toward a grade. Grade C holds. Google is a
  documented consumer of the declaration, but for its own crawlers: "make
  sure Googlebot, and Googlebot-News if applicable, can access your page"
  ([Paywalled content structured data](https://developers.google.com/search/docs/appearance/structured-data/paywalled-content),
  verified 2026-12-26). The C grade did not rest on Google being a search
  engine. It rests on the population: the audit probes GPTBot, ClaudeBot and
  PerplexityBot and never Googlebot, so a stub served to a request naming
  GPTBot is not content served to Google. No source says that stub costs the
  site anything at Google or Bing. A Googlebot probe would bring the audit
  inside the source, but a spoofed Googlebot request is not what Google
  receives either, so that change needs its own review.
