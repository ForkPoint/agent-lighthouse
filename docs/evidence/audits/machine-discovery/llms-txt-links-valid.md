---
audit: machine-discovery/llms-txt-links-valid
category: machine-discovery
source_file: packages/core/src/audits/machine-discovery/llms-txt-links-valid.ts
slug: llms-txt-links-valid
evidence_grade: C
disposition: "keep — fix required"
reviewed: 2026-12-24
recommended_tier: informative
tier_rationale: "Recommended scored; ships informative. The B rested on a signal whose mechanism covers checks this audit does not perform. Re-graded C / informative / weight 0 (evidence sweep, 2026-08-24)."
consumers:
  - "Google Lighthouse 13.3+ (llms-txt audit: H1, markdown-link, 50-char checks)"
  - DebugBear agentic-browsing suite
  - "none-known for blockquote, descriptions, or link validity"
signals:
  - name: /llms.txt existence at domain root (llmstxt.org proposal)
    grade: C
    domain: llms-txt
  - name: "llms.txt content quality conventions (H1, blockquote summary, sectioned links with descriptions, link validity)"
    grade: B
    domain: llms-txt
sources:
  - llmstxt-spec-link
  - llmstxt-repo
  - lighthouse-llms-txt-audit-source
  - lighthouse-llms-txt-gatherer-source
  - chrome-lighthouse-llms-txt-doc
  - google-ai-optimization-mythbusting
  - google-ai-features-trust
  - sej-google-llms-txt-speculative
  - sel-google-llms-txt-no-effect
  - perplexity-crawlers-docs
  - openai-crawlers-user-agents
  - rankability-adoption-tracker
  - otterly-llmstxt-experiment
  - evil-martians-llm-traffic
  - dries-buytaert-markdown-llmstxt
  - wislr-48day-log-study
  - maxaeo-citation-study
  - chrome-lighthouse-agentic-browsing
  - debugbear-llms-txt-audit-doc
  - sej-lighthouse-markdown-links
  - ahrefs-llmstxt-study
---

# llms-txt-links-valid (`1.5`)

> content-discoverability · source `llms-txt-links-valid.ts` · review verdict **fix** · evidence grade **C** · tier **informative** (weight 0) · disposition: **keep — fix required**

## What it checks

Whether the links inside a published `/llms.txt` resolve to HTTP 200. Up to 20 links are checked, spread across the file. A link that is refused or unanswered (0, 401, 403, 429) counts as unverifiable, not broken.

## Why it matters

No AI vendor documents reading llms.txt or llms-full.txt from a website at runtime. An [Ahrefs study of 137,210 domains](https://ahrefs.com/blog/llmstxt-study/) (verified 2026-10-18) found that 97% of llms.txt files received no requests in a month. AI tools never asked for a missing file. Tools a user points at the file, such as documentation helpers in coding agents, can still read it.

## How it scores

Informative, weight 0. Every result carries an `unconsumed` notice: no AI vendor documents reading this file. The audit never warns or fails. An absent file is not applicable. A file that is present passes, and broken links, or a file with no links, are named in the pass message, with the note that it does not affect AI agents.

Google Search is not a consumer either, so the 13.1.0 search-consumer policy does not raise the grade. Google says site owners do not need "AI text files" to appear in Search, and that publishing an llms.txt file "will neither harm nor help your site's visibility or rankings in Google Search, as Google Search ignores them" ([AI optimization guide](https://developers.google.com/search/docs/fundamentals/ai-optimization-guide), verified 2026-12-26). This review found no Bing documentation that names the file. The grade stays C: the file is a live community convention, and no search engine or AI vendor documents reading it.

## Evidence

### Signal: /llms.txt existence at domain root (llmstxt.org proposal) — grade C (llms-txt)

**Mechanism:** Publishing a well-formed /llms.txt at the domain root causes major AI crawlers and agents (GPTBot, ClaudeBot, PerplexityBot, OAI-SearchBot, Google-Extended) to fetch it and use it to navigate the site, measurably increasing retrieval coverage or citation rate. FALSIFIABLE TEST: AI-crawler request rate to /llms.txt in server logs, and matched-pair citation-rate lift.

**Evidence:** Refuted as a retrieval mechanism, and supported only as a signal of convention-following. The spec is real and actively maintained: llmstxt.org v2 (2026-08-10, now v2.1), about 2.8k GitHub stars on 2026-12-24. Adoption is non-trivial too — 8.7% of the Tranco top-1,000 in June 2026 and 9.3% in the September 2026 rescan, and about 10.13% across a 300k-domain SE Ranking sample. All four major AI labs publish one, with HTTP 200 verified on Anthropic, OpenAI, Perplexity, Cloudflare, Stripe, GitHub and Vercel. Google Chrome ships a real llms-txt audit in Lighthouse 13.3's Agentic Browsing category — the audit and gatherer source were read directly. But no vendor anywhere documents an agent consuming it. Four independent log studies converge on near-zero AI-crawler interest. Otterly saw 84 of 62,100 requests over 90 days (0.1%). Evil Martians saw about 770 fetches across 218,568 agent requests (May to July 2026, as the post read after its October 2026 update). Dries Buytaert saw 52 requests in a month, and 'every one came from SEO audit tools'. Wislr watched 48 days and 19 bots, and recorded 'zero hits from GPTBot, ClaudeBot, PerplexityBot, or any other AI crawler.' A July 2026 note on that post says a six-month re-test changed its llms.txt finding; the re-test is not cited here. MaxAEO's 2,400-domain matched-pair study found citation rates of 11.8% with the file against 11.6% without — +0.2pp, inside the noise band.

**Counter-evidence:** Google Search Central explicitly names the file: 'LLMS.txt files and other special markup: You don't need to create new machine readable files... Doing so will neither harm nor help your site's visibility or rankings in Google Search, as Google Search ignores them.' John Mueller: 'it's purely speculative for now (the file has existed for years, yet none of the AI systems use it).' Gary Illyes: Google does not support it and has no plans to. Perplexity's crawler doc names only robots.txt. OpenAI's crawler doc never mentions it. No W3C or IETF standing — a search of w3.org found only unrelated AI groups. The widely-repeated 'June 2026 W3C proposal to standardize llms.txt' appears to be SEO blogspam with no primary source. Crucially, Lighthouse itself returns notApplicable (score 1) on HTTP 404 — even Google does not penalize absence. Beware the vendor-incentive trap: the main pro-adoption data comes from Mintlify and Profound, who sell llms.txt tooling, with no published methodology.

### Signal: llms.txt content quality conventions (H1, blockquote summary, sectioned links with descriptions, link validity) — grade B (llms-txt)

**Mechanism:** An llms.txt that conforms to structural conventions is machine-parseable and passes automated validation, whereas a malformed one fails. Split precisely: (a) H1 present, (b) at least one `[text](url)` markdown link, (c) length >= 50 chars are enforced by a real shipping consumer; (d) blockquote summary, (e) per-link descriptions, (f) link validity are spec-optional with no known enforcing consumer. FALSIFIABLE TEST: run the exact Lighthouse regexes against the file.

**Evidence:** This is the best-evidenced llms.txt signal because it has an exact, documented, shipping consumer whose rules were read in source rather than inferred. Lighthouse core/audits/agentic/llms-txt.js (Copyright 2026 Google LLC) applies three precise tests: hasH1 = /^[^\S\r\n]*#[^\S\r\n]+.+/m, hasLink = /\[[^[\]\r\n]+\]\([^)\r\n]+\)/, and isTooShort = content.length < 50 (as read 2026-12-24). It scores 1 only if all three pass. The failure strings are 'File is missing a required H1 header', 'File does not appear to contain any links' and 'File is suspiciously short'. This is verifiable and reproducible, independently corroborated by DebugBear and by an SEJ case where a file that listed paths as `Label: /path` failed until each entry was wrapped in markdown link syntax. The spec backs (a): the H1 is 'the only required section'. Auditing conformance is therefore defensible even though the underlying file's value to agents is not — this signal grades the parseability claim, which is true, not the retrieval claim, which is refuted.

**Counter-evidence:** Sharply scope this signal. The blockquote convention is optional in the spec, unchecked by Lighthouse, and not universally followed even by exemplars. Across 7 major vendor files measured for this dossier, all 7 had an H1 and markdown links, but only 5 had a blockquote. Anthropic and Stripe both omit it, so failing sites for a missing blockquote would fail Anthropic's own file. Lighthouse checks no link validity, no per-link descriptions, and no section structure. SEJ's caveat is the honest frame: 'The audit checks whether your file is mechanically parseable. It does not check whether the file describes your website usefully.' And parseability is worth little when the consumer population is near-empty — Lighthouse is an auditor, not an agent, and it scores a 404 as notApplicable. Link-validity checking is also expensive at scale (Vercel's file has 1,872 links).

## Limits

The audit checks at most 20 links, taken evenly from the start to the end of
the file, with 4 requests in flight at a time. Each link is fetched with
redirects followed. A link that answers 401, 403 or 429, or does not answer,
is reported as unverifiable, not broken: the answer is about the scanner, not
the link. When no checked link can be verified, the result is not applicable.

## Implementation deviations

- **Grade C, informative, weight 0.** The B signal's consumer enforces the H1,
  one-link and length rules. Link validity is spec-optional with no known
  enforcing consumer, and Chrome Lighthouse fetches no link.
- **Outcomes.** No llms.txt is not applicable; `llms-txt-exists` owns
  existence. Broken links and a file with no links are named in a pass (see
  the 2026-10-18 entry). When every checked link is unverifiable, the result
  is not applicable.
- **The link check is bounded** so a long file cannot trip the site's WAF and
  cost other audits their evidence.
- **Links are probed wherever they point.** Each absolute link that passes
  `isSafeUrl` is probed with redirects followed, including links to other
  origins. A link that fails `isSafeUrl` is dropped before sampling, so the
  `found` text can read "3 of 5 link(s) checked" with no broken link.
- **`ctx.wafProtection` is not read.** The unverifiable class covers the same
  answers link by link.
- **Report only, from 2026-10-18.** The 2026-10-18 consumer review (policy.md, "Informative or obsolete") keeps this audit informative with an `unconsumed` notice and removes every warn and fail. Broken links and a file with no links used to warn. Both now pass, with the broken URLs kept in the message and in `found`.

## Deferred

- Relative links. `extractMarkdownLinks` keeps absolute links only, so a file
  of relative links still reads as "No links found".

## Review history

- 2026-12-26: re-checked under the policy change that counts documented Google Search and Bing consumers toward a grade (docs/evidence/policy.md, "Search engines count as consumers"). Google documents ignoring llms.txt and no Bing documentation names it, so the grade holds at C, informative.
