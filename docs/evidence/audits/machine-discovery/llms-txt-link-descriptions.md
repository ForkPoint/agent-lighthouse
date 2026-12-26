---
audit: machine-discovery/llms-txt-link-descriptions
category: machine-discovery
source_file: packages/core/src/audits/machine-discovery/llms-txt-link-descriptions.ts
slug: llms-txt-link-descriptions
evidence_grade: C
disposition: "keep — fix required"
reviewed: 2026-12-24
sources:
  - llmstxt-spec-link
  - llms-txt-core-source
  - llms-txt-pypi
  - lighthouse-llms-txt-audit-source
  - google-ai-optimization-mythbusting
  - evil-martians-llm-traffic
  - openai-crawlers-user-agents
  - perplexity-crawlers-docs
  - ahrefs-llmstxt-study
---

# llms-txt-link-descriptions (`1.4`)

> content-discoverability · source `llms-txt-link-descriptions.ts` · review verdict **fix** · evidence grade **C** · disposition: **keep — fix required**

## What it checks

How many markdown links in `/llms.txt` carry a description after the URL, in the form `- [Name](url): description`. The format makes descriptions optional.

## Why it matters

No AI vendor documents reading llms.txt or llms-full.txt from a website at runtime. An [Ahrefs study of 137,210 domains](https://ahrefs.com/blog/llmstxt-study/) (verified 2026-10-18) found that 97% of llms.txt files received no requests in a month. AI tools never asked for a missing file. Tools a user points at the file, such as documentation helpers in coding agents, can still read it. Link descriptions are optional in the format.

## How it scores

Informative, weight 0. Every result carries an `unconsumed` notice: no AI vendor documents reading this file. The audit never warns or fails. An absent file is not applicable. A file that is present passes, and links without descriptions, or a file with no links, are named in the pass message, with the note that it does not affect AI agents.

Google Search is not a consumer either, so the 14.0.0 search-consumer policy does not raise the grade. Google says site owners do not need "AI text files" to appear in Search, and that publishing an llms.txt file "will neither harm nor help your site's visibility or rankings in Google Search, as Google Search ignores them" ([AI optimization guide](https://developers.google.com/search/docs/fundamentals/ai-optimization-guide), verified 2026-12-26). This review found no Bing documentation that names the file. The grade stays C: the file is a live community convention, and no search engine or AI vendor documents reading it.

## Evidence

_No dedicated evidence signal was researched for this audit in the 2026-08-20 pass. Its tier assignment falls to the taxonomy design; unproven mechanisms default to informative per the [evidence policy](../../policy.md)._

## Evidence (2026-08-21)

**Mechanism claim:** An agent reading `/llms.txt` uses the `: description` note after each link to decide which of the linked pages to fetch, so links without a note cause the agent to fetch pages it would otherwise skip.

**Grade: C** — the note is a spec-defined optional element, and the format's reference parser exposes it as a per-link `desc` field. Vendor tooling, Chrome Lighthouse included, treats the link list itself as the point of the file. But no vendor documents a named agent pruning fetches on the basis of those notes.

**Evidence:**

- The llms.txt spec defines the link entry as "a required markdown hyperlink `[name](url)`, then optionally a `:` and notes about the file" — the description is part of the format, and explicitly optional — https://llmstxt.org/ (verified 2026-08-21)
- The reference implementation emits each link as an object with `title`, `url` and an optional `desc`, so the note is a first-class parsed field rather than free text — https://raw.githubusercontent.com/AnswerDotAI/llms-txt/main/llms_txt/core.py (verified 2026-08-21)
- (Historical: removed in v2, per https://llmstxt.org/changes.html.) The `llms_txt2ctx` CLI built on that parser expands the listed links into a single LLM context document, which is the concrete consumption path the audit's rationale assumes — https://pypi.org/project/llms-txt/ (verified 2026-08-21)
- Chrome's agentic-browsing Lighthouse audit fails an llms.txt that contains no markdown links at all. The test was `/\[.+\]\(.+\)/` and is `/\[[^[\]\r\n]+\]\([^)\r\n]+\)/` on 2026-12-24, and the message is "File does not appear to contain any links". That corroborates that the described link list, not the prose, is the payload — https://github.com/GoogleChrome/lighthouse/blob/main/core/audits/agentic/llms-txt.js (verified 2026-08-21)

**Counter-evidence:** The same Lighthouse audit stops at "contains at least one link" and checks nothing about descriptions, so even the one vendor-shipped llms.txt checker does not treat the note as required (https://github.com/GoogleChrome/lighthouse/blob/main/core/audits/agentic/llms-txt.js, verified 2026-08-21). The spec marks the note "optional" (https://llmstxt.org/, verified 2026-08-21), so the audit's 50%-described FAIL threshold has no basis in any published source. Google states Search ignores llms.txt and that no AI text file is needed for its generative features (https://developers.google.com/search/docs/fundamentals/ai-optimization-guide, verified 2026-08-21). Measured traffic shows about 770 llms.txt fetches in May–July 2026, a count that included browser opens. In September–October, 47 of 593 direct fetches came from named AI assistants, 43 of them Claude Code, while agents took `Accept:`-negotiated Markdown on 56% of page reads — i.e. the observed agent path bypasses llms.txt (https://evilmartians.com/chronicles/which-ai-actually-reads-your-site-two-months-of-llm-traffic-measured, verified 2026-12-26). OpenAI (https://developers.openai.com/api/docs/bots) and Perplexity (https://docs.perplexity.ai/docs/resources/perplexity-crawlers) mention llms.txt on their crawler pages only as the index of their own documentation. Neither says its crawlers read another site's llms.txt (both verified 2026-10-18).

## Implementation deviations

- **Report only, from 2026-10-18.** The 2026-10-18 consumer review (policy.md, "Informative or obsolete") keeps this audit informative with an `unconsumed` notice and removes every warn and fail. Fewer than half described used to fail, and partial coverage or no links used to warn. All three now pass with the counts in the message.
- **Relative links count, from 2026-12-26.** Inline links with a relative
  target, such as `[Home](/)`, are counted through the shared
  `extractMarkdownLinks` parser's `includeRelative` option. A repeated URL
  counts once. The bare-URL bullet form `- **Label**: https://… — note` is
  counted too. Links with another scheme, such as `mailto:`, are not
  counted, though Chrome Lighthouse's link test would match them, so a file
  whose only links are `mailto:` links is still reported as having none.
  `llms-txt-links-valid` and `no-broken-ai-endpoints` still read absolute
  links only.

## Review history

- 2026-12-26: the shared parser kept only absolute `http(s)` links, so a
  file whose links were all relative passed with "No links found" and a
  message saying Chrome Lighthouse flags it, though Lighthouse matches
  relative links. The audit now counts relative links.
- 2026-12-26: re-checked under the policy change that counts documented Google Search and Bing consumers toward a grade (docs/evidence/policy.md, "Search engines count as consumers"). Google documents ignoring llms.txt and no Bing documentation names it, so the grade holds at C, informative.
