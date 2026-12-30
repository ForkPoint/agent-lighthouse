---
audit: access-crawl-control/duckassistbot
category: access-crawl-control
source_file: packages/core/src/audits/access-crawl-control/duckassistbot.ts
slug: duckassistbot
evidence_grade: A
disposition: "keep — fix required"
reviewed: 2026-12-24
recommended_tier: scored
consumers:
  - DuckAssistBot
signals:
  - name: DuckAssistBot allow/block state in robots.txt
    grade: A
    domain: robots-ai-crawlers
sources:
  - rfc-9309
  - duckduckgo-duckassistbot
  - knownagents-directory
---

# duckassistbot (`2.19`)

> crawler-permissions · source `duckassistbot.ts` · review verdict **fix** · evidence grade **A** · disposition: **keep — fix required**

## What it checks

Reads the robots.txt rules that apply to DuckAssistBot — its own group if it has one, otherwise the catch-all — and reports whether they let it fetch the site root. A named group is not required: under RFC 9309 §2.2.1 an open catch-all grants the same access.

## Evidence

### Signal: DuckAssistBot allow/block state in robots.txt — grade A (robots-ai-crawlers)

**Mechanism:** Disallowing DuckAssistBot removes the site as a real-time source for DuckDuckGo's AI-assisted answers (effective after ~72 hours) without affecting organic DuckDuckGo search rankings; the crawl is documented as never used for model training.

**Grade: A** — DuckDuckGo's help page is unusually precise. It publishes the token, and states that the crawler "crawls pages in real-time for our AI-assisted answers" and that "This data is not used in any way to train AI models". It even names the enforcement lag: a disallow takes effect after roughly 72 hours. A vendor documenting the token, the use and the timing is well past the grade-A bar. The practical stakes are small, since the bot does not appear in Cloudflare Radar's named top-five breakdowns, but that is a question of volume rather than of evidence.

**Evidence:** DuckDuckGo publishes an unusually precise help page. It names the token, 'DuckAssistBot/1.2; (+http://duckduckgo.com/duckassistbot.html)', and the purpose: 'DuckAssistBot is a web crawler for DuckDuckGo Search that crawls pages in real-time for our AI-assisted answers'. It rules out training use: 'This data is not used in any way to train AI models'. It states the latency of an opt-out. A disallow 'will take effect after 72 hours and DuckAssistBot will stop crawling your site'. It also gives a decoupling guarantee: 'Opting out of DuckAssistBot does not impact organic search rankings.' All three audit-relevant facts — compliance, latency and non-training use — are vendor-stated and falsifiable.

**Counter-evidence:** DuckAssistBot does not appear in Cloudflare Radar's named AI-crawler top-five breakdowns, so its traffic volume — and therefore the practical stakes of allowing or blocking it — is small relative to GPTBot/ClaudeBot/ChatGPT-User. The 72-hour enforcement lag means a disallow is not immediate.

## Implementation deviations

The shared base class `_crawler-bot-audit.ts` grades access, not the shape of the file.

- The audit passes when the rules that apply to DuckAssistBot permit `/`: its own group, the catch-all, or no applicable group. Under RFC 9309 §2.2.1 an open catch-all grants the same access a named group would.
- The message names which of the three applied. A disallow that reaches the token fails.
- An unreadable robots.txt is not applicable: missing, non-200, an empty body, or a 200 that parses to no groups and no sitemaps. RFC 9309 §2.3.1.3 lets a crawler access everything when the file is unavailable.
- The fail remedy warns that a named `Allow: /` group replaces the catch-all for that bot and drops its catch-all `Disallow` lines.

## Deferred

- **A 5xx robots.txt.** RFC 9309 §2.3.1.4 tells a crawler to assume a complete
  disallow when robots.txt is unreachable. This audit reports any non-200 as
  not applicable and does not grade that case.

## Review history

- 2026-12-30: a block that only some parsers see warns instead of failing. In
  `User-agent: *`, `Crawl-delay: 10`, `User-agent: ExampleBot`,
  `Disallow: /`, RFC 9309 and Google's parser apply the last rule to both
  agents. Protego and CPython apply it only to the second. See
  [the robots.txt research note](../../research/robots-txt-parsing-and-agent-text.md).
