---
audit: access-crawl-control/robots-ai-group-shadowing
category: access-crawl-control
source_file: packages/core/src/audits/access-crawl-control/robots-ai-group-shadowing.ts
slug: robots-ai-group-shadowing
evidence_grade: A
tier: scored
disposition: "new in v2 — graduated from proposal 2026-08-22"
reviewed: 2026-12-24
graduated: 2026-08-22
sources:
  - rfc9309
  - openai-crawlers-user-agents
  - openai-searchbot-ips
  - anthropic-crawlers
  - anthropic-bots-json
  - perplexity-crawlers-doc
  - meta-crawlers
  - amazonbot-docs
  - mistral-robots-docs
  - duckduckgo-duckassistbot
  - youbot-docs
  - allenai-crawler
  - diffbot-robots-txt
  - brave-search-crawler
  - google-common-crawlers
  - apple-applebot-docs
  - commoncrawl-ccbot
  - lh-config
  - lh-ard-pr
  - oss-github
---

# robots-ai-group-shadowing

> Shipped in v2. Evidence grade **A** · scored tier · unique · implementation: `static-fetch`

## What it checks

Detects the RFC 9309 group-precedence trap: adding any named group for an AI product token silently voids every rule in the `User-agent: *` group for that bot. Parse robots.txt into groups; merge groups sharing a product token (§2.2.1) but never merge a named group with `*`. The tokens read are every documented AI row in the bot registry (`packages/core/src/bot-registry.ts`), 27 as of 2026-10-19: GPTBot, OAI-SearchBot, ChatGPT-User, OAI-AdsBot, Google-Extended, Google-CloudVertexBot, ClaudeBot, Claude-User, Claude-SearchBot, Applebot-Extended, CCBot, PerplexityBot, Perplexity-User, Meta-ExternalAgent, Meta-ExternalFetcher, Meta-WebIndexer, Amazonbot, Amzn-SearchBot, Amzn-User, DuckAssistBot, AI2Bot, MistralAI-Training, MistralAI-User, MistralAI-Index, YouBot, Diffbot and Diffbot-User. Each one can carry an explicit group. For each one that does, build a probe path set P: every Allow/Disallow pattern literal appearing in any group, plus '/', plus up to 200 sitemap URLs. Evaluate each p in P twice — under the merged named group R_T and under the wildcard group R_star — using RFC 9309 longest-match-wins, Allow-wins-on-tie. Report three distinct failure classes. (a) SHADOWED-PROTECTION, high: p is Disallowed by R_star but Allowed by R_T — a path the operator meant to keep out of crawlers is open to this AI bot. (b) EMPTY-GROUP, critical. R_T contains zero Allow or Disallow rules — only Crawl-delay, Sitemap, or comments. Per §2.2.1 the bot matches this group and obeys its zero rules. The wildcard is never consulted, so the entire site including every wildcard-disallowed path is open. (c) UNINTENDED-BLOCK, critical: R_star allows '/' but R_T disallows '/' — usually a copy-pasted block template that silently removed the site from that engine. Output a per-token table of divergent paths and the class.

## Claimed mechanism (falsifiable)

RFC 9309 §2.2.1 states the wildcard group is consulted only 'if no matching group exists'. For any site with a named AI-bot group, the wildcard group's Disallow rules therefore provably do not apply to that bot. The operator's stated intent, expressed once in `*`, diverges from the enforced policy by exactly the symmetric difference of the two rule sets. Falsifiable by construction: given robots.txt R and token T, the set of paths where R_T and R_star disagree is computable and either empty or not.

## Evidence

- **[RFC 9309 — Robots Exclusion Protocol](https://www.rfc-editor.org/rfc/rfc9309.html)** — IETF (spec, URL verified 2026-08-20)
  - §2.2.1: 'Crawlers MUST use case-insensitive matching to find the group that matches the product token and then obey the rules of the group.' Groups matching the same token are combined. Critically: 'If no matching group exists, crawlers MUST obey the group with a user-agent line with the "*" value, if present.' The wildcard group is a fallback only — it is never merged with a named group. A named AI-bot group therefore fully shadows every wildcard rule.
- **[OpenAI Bots / Crawler documentation](https://developers.openai.com/api/docs/bots)** — OpenAI (vendor-doc, URL verified 2026-08-20)
  - Four distinct user agents, with separate robots.txt tokens and separate published IP-range files. OAI-SearchBot surfaces sites in ChatGPT search — https://openai.com/searchbot.json. OAI-AdsBot validates ad landing pages — https://openai.com/adsbot.json. GPTBot handles model training — https://openai.com/gptbot.json, ChatGPT-User (user-initiated actions: web visits and GPT Actions — https://openai.com/chatgpt-user.json). ChatGPT-User is the agent that fetches on a shopper's behalf. Crucially these are separately controllable: blocking GPTBot does not block OAI-SearchBot or ChatGPT-User, and vice versa.
- **[Anthropic — Does Anthropic crawl data from the web?](https://support.claude.com/en/articles/8896518-does-anthropic-crawl-data-from-the-web-and-how-can-site-owners-block-the-crawler)** — Anthropic (vendor-doc, URL verified 2026-08-20)
  - Tokens with distinct purposes: ClaudeBot (training), Claude-User (live user-initiated fetch), Claude-SearchBot (search quality), and since late 2026 Claude-Agent (Anthropic-hosted browsers acting for users; checked 2026-12-24). IP list at https://claude.com/crawling/bots.json. Anthropic states IP-based blocking 'may not work correctly or persistently guarantee an opt-out' — robots.txt product tokens are the sanctioned control surface.
- **[Lighthouse core/config/agentic-browsing-config.js (main branch)](https://raw.githubusercontent.com/GoogleChrome/lighthouse/main/core/config/agentic-browsing-config.js)** — GoogleChrome/lighthouse (repo, URL verified 2026-08-20)
  - As of 2026-12-24 the Agentic Browsing category lists 7 auditRefs: agent-accessibility-tree, webmcp-form-coverage, webmcp-registered-tools, webmcp-schema-validity, cumulative-layout-shift, llms-txt and ard-schema. It has three groups: webmcp, agent-accessibility and agent-discoverability (llms-txt, ard-schema). The 2026-08-20 read found six auditRefs and two groups. Category description says 'still under development and subject to change'. Copyright 2026 Google LLC.
- **[Lighthouse PR #17168 — new_audit(ard-schema): add Agent Resource Discovery gatherer and schema audit](https://github.com/GoogleChrome/lighthouse/pull/17168)** — GoogleChrome/lighthouse (repo, URL verified 2026-08-20)
  - Created 2026-08-10 on branch agentic-resource-discovery; retitled 'new_audit(ard-schema): add Agent Resource Discovery audit' and merged to main on 2026-08-31 (checked 2026-12-24). Adds core/audits/agentic/ard-schema.js + core/gather/gatherers/agentic/ard.js + vendored third-party/ard/ard.js ConformanceTester. At merge, discovery precedence was robots.txt 'Agentmap:' > <link rel="ai-catalog"> > Link: <...>; rel=ai-catalog HTTP header > /.well-known/ai-catalog.json fallback; main now also reads rel="ard" and /.well-known/ard.json and puts the Link header before <link> elements. Scores 1 / 0.9 (warnings only) / 0 (errors); the vendored ConformanceTester warns on entries missing representativeQueries. This is the single biggest false-uniqueness risk for any ai-catalog.json check.
- **[GitHub repository census — llms.txt / MCP / agent-readiness auditing tools](https://github.com/search?q=llms.txt+validator&type=repositories)** — GitHub (queried via GitHub REST search API) (dataset, URL verified 2026-08-20)
  - Enumerated via gh api search/repositories; star counts re-read 2026-12-26. The field is generators, not auditors: AnswerDotAI/llms-txt (2755*, the spec itself), firecrawl/llmstxt-generator (538*, archived), delucis/starlight-llms-txt (122*), thedaviddias/mcp-llms-txt-explorer (78*). Auditor-shaped projects are small: agentmarkup has 29 stars and every other one has 5 or fewer.
  - hanselhansel/context-cli — robots, llms.txt, Schema.org and content density, scored 0-100.
  - agentmarkup/agentmarkup (22 stars on 2026-08-20; 29 on 2026-12-24) — build-time generation and validation.
  - portdeveloper/llms-txt-check (1 star) — validates llms.txt against what the site actually serves.
  - mikiships/agent-trust-scan (1 star) — A2A, MCP and llms.txt endpoint validation.
  - abhi725/growth-mcp (1 star).
  - JerryZhi/AI-Crawler-Detector (5 stars) — detects server-side AI crawler blocking beyond robots.txt.
  - arturseo-geo/mcp-crawl-parity (1 star) — Googlebot against AI crawler parity, from Nginx logs.
  - No project combines active differential fetching with robots.txt policy reconciliation.

## Example failure

A retailer's robots.txt reads `User-agent: *` / `Disallow: /checkout/` / `Disallow: /account/` / `Disallow: /admin/`, and further down someone added `User-agent: GPTBot` / `Crawl-delay: 10` to slow the crawler. Per RFC 9309, GPTBot now matches its own group, that group has no path rules, and the wildcard is never read — so GPTBot is fully permitted to crawl /checkout/, /account/ and /admin/. Every existing robots.txt checker reports this file as valid, and this tool's own per-bot audits report GPTBot as 'allowed', which is technically true and exactly the problem.

## Scoring

Tier per evidence policy: **scored** — grade A meets the A/B bar required for scored audits.

## Implementation deviations

- `_robots-txt-helpers.ts` is not used. Its `categoryBlocked()` flattens rules across different bots' groups. The audit calls the strictly per-token `groupsForBot`, `hasNamedGroup` and `isPathAllowed` from `gatherers/robots.ts`.
- The wildcard baseline is evaluated by passing a token that appears in no group, over the groups filtered to `*`.
- Probe paths are every `Allow`/`Disallow` literal in any group (trailing `$` stripped, prefix before the first `*` added), plus `/`, plus the pathname of every scanned page, capped at 200. Sitemap URLs are not used.
- A reopened wildcard-protected path and an empty named group fail. A named group that blocks a bot the wildcard allowed warns, because it is often deliberate.
- The token list is read from the bot registry since 2026-10-19, not kept in the audit. Every row comes from its operator's crawler page, re-read that day: OpenAI (https://developers.openai.com/api/docs/bots), Anthropic (https://support.claude.com/en/articles/8896518-does-anthropic-crawl-data-from-the-web-and-how-can-site-owners-block-the-crawler), Google (https://developers.google.com/crawling/docs/crawlers-fetchers/google-common-crawlers), Apple (https://support.apple.com/en-us/119829), Common Crawl (https://commoncrawl.org/ccbot), Perplexity (https://docs.perplexity.ai/docs/resources/perplexity-crawlers), Meta (https://developers.facebook.com/docs/sharing/webmasters/web-crawlers/), Amazon (https://developer.amazon.com/amazonbot), DuckDuckGo (https://duckduckgo.com/duckduckgo-help-pages/results/duckassistbot), the Allen Institute (https://allenai.org/crawler), Mistral (https://docs.mistral.ai/robots), You.com (https://you.com/docs/youbot) and Diffbot (https://www.diffbot.com/docs/crawl/faq/robots-txt), all verified 2026-10-19.
- That move changed the set. Added: Google-CloudVertexBot, Meta-WebIndexer, Amzn-SearchBot, Amzn-User, MistralAI-Training, MistralAI-Index and Diffbot-User, each named by its operator. A shadowing group for one of them is now reported. Removed: Bravebot, Bytespider and cohere-ai. Brave says its crawler "does not advertise a differentiated user agent" (https://search.brave.com/help/brave-search-crawler, verified 2026-10-19). No operator page names Bytespider or cohere-ai. A group for one of those three describes no documented reader, so it is no longer judged. The mechanism and the grade are unchanged: RFC 9309 §2.2.1 group selection applies to every token alike.
- `requires` omits `rendered-body` and `sample-adequate`. The verdict comes from robots.txt. Scanned pages only add probe paths.

## Deferred

- Group merging relies on `groupsForBot` returning every group for a token. A
  typo'd token does not merge and is reported as no named group.
- **A vendor-invited training opt-out still warns.** A site that writes
  `User-agent: MistralAI-Training` / `Disallow: /` beside an open `*` group
  gets the unintended-block warning. Mistral says "Webmasters can disallow
  this user agent in their `robots.txt` file" (https://docs.mistral.ai/robots,
  verified 2026-10-19), and OpenAI says each of its settings "is independent
  of the others" (https://developers.openai.com/api/docs/bots, verified
  2026-10-19). Since 2026-10-19 the registry adds more training tokens, so
  more sites can see this warning. The warning already applied to GPTBot,
  CCBot and Google-Extended. Exempting rows whose registry purpose is
  training would move verdicts on a scored-A audit, so it needs its own
  change.

## Review history

- 2026-12-30: a named group with only `Crawl-delay` that stands above another
  group now warns. RFC 9309 gives it the rules of the group below, so the trap
  exists only in parsers that start a new group there. It used to fail. A
  group with no rules that ends the file still fails.
