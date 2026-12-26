---
audit: access-crawl-control/crawl-delay
category: access-crawl-control
source_file: packages/core/src/audits/access-crawl-control/crawl-delay.ts
slug: crawl-delay
evidence_grade: B
disposition: "scored at grade B on Bing's documented cost (2026-12-26)"
reviewed: 2026-12-26
recommended_tier: scored
consumers:
  - Bingbot (Microsoft Bing; documents reading it and the indexing cost)
  - ClaudeBot / Claude-User / Claude-SearchBot (Anthropic; honours it, no documented cost)
  - YouBot (honours it, no documented cost)
  - CCBot (Common Crawl; honours it, no documented cost)
signals:
  - name: Crawl-delay directive in robots.txt
    grade: B
    domain: robots-ai-crawlers
sources:
  - bing-crawl-delay-bingbot-2012
  - bing-crawl-delay-msnbot-2009
  - rfc9309
  - google-robots-txt-spec
  - amazonbot-docs
  - anthropic-crawlers
  - youbot-docs
  - commoncrawl-faq
  - apple-applebot-docs
---

# crawl-delay (`2.24`)

> access-crawl-control · source `crawl-delay.ts` · evidence grade **B** · tier **scored** (weight 0.6)

## What it checks

The `Crawl-delay` values Bingbot reads from a site's robots.txt, and whether any is above 10 seconds. Bingbot reads the wildcard group and any `bingbot` or `msnbot` group. Other crawlers' groups are not judged. Anthropic, Common Crawl and You.com honour the directive, but no source says a long delay costs the site anything with them. Google, Amazon and Apple document that they ignore it.

| State                                                     | Result                  |
| :-------------------------------------------------------- | :---------------------- |
| no robots.txt                                             | `na`                    |
| robots.txt sets no `Crawl-delay`                          | `na`                    |
| `Crawl-delay` set only outside `*`, `bingbot` or `msnbot` | `na`                    |
| every `Crawl-delay` Bingbot reads is 10 s or less         | `pass`                  |
| any `Crawl-delay` Bingbot reads is above 10 s             | `fail`, priority `high` |

The directive is not part of RFC 9309, so its absence is not a defect.

## Claimed mechanism (falsifiable)

**Mechanism:** Bingbot crawls a site at most once per `Crawl-delay` window, so a long delay caps the pages it fetches each day, and fewer pages crawled may mean less content in Bing's index. Falsifiable: Bing would have to stop honouring the directive or say the cap does not affect indexing.

## Evidence

### Signal: Crawl-delay directive in robots.txt — grade B (robots-ai-crawlers)

**Mechanism:** A Crawl-delay line throttles fetch rate only for the specific crawlers that implement it. It is not part of RFC 9309, and the largest consumers explicitly do not support it. Its presence cannot be scored as a general readiness improvement.

**Evidence:** Bing documents the consumer and the cost. Bingbot honours Crawl-delay "whether it is defined in the most specific set of directives or in the default one". The value "defines the size of a time window (from 1 to 30 seconds) during which BingBot will crawl your web site only once". "The higher your crawl delay is, the fewer pages BingBot will crawl", and "As crawling fewer pages may result in getting less content indexed, we usually do not recommend it" (https://blogs.bing.com/webmaster/May-2012/To-crawl-or-not-to-crawl,-that-is-BingBot-s-questi, verified 2026-12-26). The 10-second line is Bing's: "We recommend against using any value higher than 10", because a higher value would "severely affect the ability of the bot to effectively crawl your site for index freshness" (https://blogs.bing.com/webmaster/2009/08/10/crawl-delay-and-the-bing-crawler-msnbot, verified 2026-12-26).

Among other crawlers, support is split and each side is vendor-documented. Supporting: Anthropic explicitly names support for 'the non-standard Crawl-delay extension to robots.txt' for its bots (https://support.claude.com/en/articles/8896518-does-anthropic-crawl-data-from-the-web-and-how-can-site-owners-block-the-crawler, verified 2026-10-17); You.com states 'YouBot fully respects robots.txt directives, including user-agent specific rules and crawl-delay settings'; Common Crawl states 'We obey the Crawl-delay parameter for robots.txt' (https://commoncrawl.org/faq, verified 2026-12-26). Not supporting: Google states 'Google supports the following fields (other fields such as crawl-delay aren't supported)' — only user-agent, allow, disallow and sitemap (https://developers.google.com/search/docs/crawling-indexing/robots/robots_txt, verified 2026-10-17); Amazon states of Amazonbot 'They do not support the crawl-delay directive.'; Apple states 'Applebot does not follow crawl-delay.' (https://support.apple.com/en-us/119829, verified 2026-10-18)

**Counter-evidence:** RFC 9309 defines no crawl-delay directive at all — the only accommodation is §2.2.4, which merely permits crawlers to 'interpret other records that are not part of the robots.txt protocol'. There is no interoperable value semantics (seconds vs. requests-per-second is unspecified), no vendor consensus, and the two highest-volume AI crawlers in Cloudflare's data (GPTBot, ClaudeBot's operator aside) publish no crawl-delay commitment. OpenAI, Perplexity, Meta, Mistral and DuckDuckGo document no crawl-delay support in either direction. A crawl-delay line is at best a per-vendor hint; its presence or absence is never scored. The 10-second line comes from the 2009 MSNBot post, which describes the value as relative throttling rather than seconds; the 2012 post describes a window of 1 to 30 seconds and gives no line of its own.

## How it scores

**Grade: B** — Bing documents that Bingbot reads `Crawl-delay` and what a long value costs: "crawling fewer pages may result in getting less content indexed" ([Bing Webmaster Blog, May 2012](https://blogs.bing.com/webmaster/May-2012/To-crawl-or-not-to-crawl,-that-is-BingBot-s-questi), verified 2026-12-26). A documented search-engine consumer counts toward a grade (`docs/evidence/policy.md`, "Search engines count as consumers"). The grade is B, not A, because the 10-second line rests on a 2009 post about MSNBot ([Bing Webmaster Blog, August 2009](https://blogs.bing.com/webmaster/2009/08/10/crawl-delay-and-the-bing-crawler-msnbot), verified 2026-12-26) that describes the value differently from the 2012 post. Bing states the cost as "may", and the line is a recommendation, not a measured cut-off. The audit is scored at weight 0.6.

Only the groups Bingbot reads are judged: the wildcard and any `bingbot` or `msnbot` group. A delay above 10 seconds there fails at priority high. A long delay addressed only to another crawler is not applicable. No source says it costs the site anything.

## Example finding

robots.txt has `User-agent: *` / `Crawl-delay: 30`. Bingbot crawls at most one page every 30 seconds, about 2,880 pages a day. The audit fails and asks for 10 seconds or less.

## Implementation deviations

- A missing robots.txt and a robots.txt with no `Crawl-delay` are not applicable. Both used to warn or pass, which judged a directive that was not there.
- Groups addressed only to Google crawlers (a product token that starts with `google`, ends with `-google` or contains `-google-`, such as `Googlebot-Image`, `AdsBot-Google` or `AdsBot-Google-Mobile`), Amazonbot, Applebot or Applebot-Extended are not judged. They used to fail above 10 s, although those crawlers document that they ignore the directive.
- The copy used to say a large delay holds content back from AI search for "days or weeks". No source supports that, and it was removed.
- Since 2026-12-26 only the wildcard, `bingbot` and `msnbot` groups are judged, matched on the product token. Groups for Anthropic's crawlers, CCBot, YouBot and any other named crawler used to fail above 10 s. They are now not applicable, because the audit is scored and no source documents a cost for them.

## Deferred

- **Bing's current help pages are not cited.** The Bing Webmaster Tools help pages on Crawl Control and crawl error alerts render only with JavaScript, so their text could not be fetched and quoted (2026-12-26). The two Bing Webmaster Blog posts carry the evidence.
- **Diffbot also documents crawl-delay.** Its robots.txt page says crawls follow robots.txt by default, "including the disallow and crawl-delay directives" (https://www.diffbot.com/docs/crawl/faq/robots-txt, checked 2026-12-24). The audit does not name Diffbot.

## Review history

- 2026-12-26: grade C, informative, weight 0 → grade B, scored, weight 0.6. The policy now counts a documented Google Search or Bing consumer toward a grade. Bing documents that Bingbot reads `Crawl-delay` and that "crawling fewer pages may result in getting less content indexed" (2012 post, verified 2026-12-26). The judged groups were narrowed to the ones Bingbot reads; groups for other crawlers are now not applicable. Added `bing-crawl-delay-bingbot-2012` and `bing-crawl-delay-msnbot-2009`. Replaced `commoncrawl-ccbot`, which says nothing about crawl-delay, with the new `commoncrawl-faq` record the quote comes from.
