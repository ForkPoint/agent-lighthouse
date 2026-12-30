---
audit: access-crawl-control/no-blanket-block
category: access-crawl-control
source_file: packages/core/src/audits/access-crawl-control/no-blanket-block.ts
slug: no-blanket-block
evidence_grade: B
disposition: "keep — fix required"
reviewed: 2026-12-30
recommended_tier: scored
consumers:
  - OAI-SearchBot
  - PerplexityBot
  - Claude-SearchBot
  - DuckAssistBot
  - MistralAI-Index
  - Meta-WebIndexer
signals:
  - name: "Blanket-blocking all AI bots (User-agent: * Disallow: / for AI tokens, or long AI-bot denylists) as a negative signal"
    grade: B
    domain: robots-ai-crawlers
sources:
  - openai-crawlers-user-agents
  - perplexity-bots-docs
  - pebblous-blocking-citation-gap
  - consent-in-crisis-arxiv
  - cloudflare-ai-crawler-purpose-industry
  - tollbit-robots-noncompliance
  - rfc-9309
  - google-robots-txt-spec
  - amazonbot-docs
---

# no-blanket-block (`2.22`)

> crawler-permissions · source `no-blanket-block.ts` · review verdict **fix** · evidence grade **B** · disposition: **keep — fix required**

## What it checks

Can a crawler governed by the wildcard group in robots.txt fetch the site root? A crawler with a matching named group follows that group instead. A site may intentionally restrict access.

## How it scores

A wildcard rule that denies access to `/` fails. A file with a user-agent group or sitemap directive passes if the wildcard rules allow the root. The check uses the most specific matching rule and resolves ties in favor of Allow.

The check is not applicable when the scan has no response, the response status is neither HTTP 200 nor a server error, or the body has no user-agent groups or sitemap directives. A failed read cannot establish whether a file exists or what it permits.

A robots.txt that answers a server error warns at `high` priority. [RFC 9309](https://www.rfc-editor.org/rfc/rfc9309.html) says a crawler "MUST assume complete disallow" while the file is unreachable because of a server error. [Google](https://developers.google.com/crawling/docs/robots-txt/robots-txt-spec) stops crawling the site for the first 12 hours, then uses the last good copy it has for up to 30 days (both verified 2026-12-30). The scan reads the file twice, before the pages and again during the audits, and warns only when both reads answer 5xx. It warns rather than fails for two reasons. The error may still be brief. And crawlers differ: [Amazon](https://developer.amazon.com/amazonbot) documents that its bots use a copy from the last 30 days, or treat a file they cannot fetch as absent (verified 2026-12-30). OpenAI, Anthropic, Perplexity and Apple document nothing on this case.

A 429 is not applicable, although Google treats it like a 5xx. It may be a limit on this scan's own requests. A 503 from a bot wall is not applicable for the same reason.

## Evidence

### Signal: Blanket-blocking all AI bots (User-agent: * Disallow: / for AI tokens, or long AI-bot denylists) as a negative signal — grade B (robots-ai-crawlers)

**Mechanism:** Blocking answer/search-side AI agents (OAI-SearchBot, PerplexityBot, Claude-SearchBot, MistralAI-Index, DuckAssistBot, Meta-WebIndexer) measurably reduces referral traffic and vendor-stated answer eligibility, while blocking training-side agents (GPTBot, ClaudeBot, CCBot, Google-Extended, Applebot-Extended, MistralAI-Training, meta-externalagent) has near-zero measured effect on citation presence. An undifferentiated blanket block therefore pays the full visibility cost while capturing almost none of the intended protection.

**Grade: B** — The answer-side half of the claim has direct vendor statements behind it. OpenAI: "Sites that are opted out of OAI-SearchBot will not be shown in ChatGPT search answers." Perplexity recommends allowing PerplexityBot "to ensure your site appears in search results". The traffic cost has been measured independently. What holds the grade at B is that this audit's claim is broader than any single vendor sentence. It is about the aggregate effect of a blanket block across a mixed population of training and answer agents. No vendor documents that effect, and no study isolates it. The counter-case is also real and recorded: blocking is a legitimate rights choice, and Cloudflare's crawl-to-refer data makes the economic argument for blocking training crawlers a serious one.

**Evidence:** The strongest direct vendor claim: OpenAI states 'Sites that are opted out of OAI-SearchBot will not be shown in ChatGPT search answers.' Perplexity mirrors it from the allow side: 'To ensure your site appears in search results, we recommend allowing PerplexityBot'. Quantified traffic cost: Zhao (Rutgers) & Berman (Wharton) measured large publishers that blocked crawlers losing 23.1% of total traffic monthly in the Dec 2025 version, revised to roughly -7% weekly in the Apr 2026 version. The training-side block is measurably futile. A BuzzStream and XOFU analysis of 4M AI citations across 3,600 prompts found citation retention among blocking sites of 92.3% for Google-Extended, 88.2% for GPTBot, 82.4% for OAI-SearchBot and 70.6% for ChatGPT-User. It concluded that 'Even the sites that blocked training bots still accounted for about 95% of ChatGPT's citation sources.' The summary finding — 'visitors are lost while citations remain' — is exactly the asymmetry an audit should score. Blocking is also no longer differentiating: Consent in Crisis found restrictions rendering 28%+ of the most actively maintained C4 sources fully restricted in a single year.

**Counter-evidence:** Blocking is a legitimate rights choice, not a defect, and the audit must not frame it as an error. Publishers with licensing deals or a copyright strategy block deliberately. Cloudflare's crawl-to-refer data — Anthropic at about 50,000:1, OpenAI at 887:1 — shows the economic case for blocking training crawlers is real. Blocking is also partly self-executing at best: TollBit H1 2026 found ~15% of AI page-fetchers reached disallowed URLs anyway, so a block neither reliably protects nor is it fully costly. The correct audit posture is to flag UNDIFFERENTIATED blanket blocks (search-side and training-side treated identically) as a likely-unintended configuration, and to report deliberate, differentiated blocking neutrally.

## Review history

- 2026-12-30: a block that only some parsers see warns instead of failing. In
  `User-agent: *`, `Crawl-delay: 10`, `User-agent: ExampleBot`,
  `Disallow: /`, RFC 9309 and Google's parser apply the last rule to both
  agents. Protego and CPython apply it only to the second. See
  [the robots.txt research note](../../research/robots-txt-parsing-and-agent-text.md).
- 2026-12-30: a lasting 5xx robots.txt warns. It used to be not applicable, so
  the owner was told nothing. The per-crawler audits still return not
  applicable, so one broken file yields one finding. Grade unchanged.
