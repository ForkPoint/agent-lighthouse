---
audit: machine-discovery/no-broken-ai-endpoints
category: machine-discovery
source_file: packages/core/src/audits/machine-discovery/no-broken-ai-endpoints.ts
slug: no-broken-ai-endpoints
evidence_grade: C
disposition: "informative — no documented consumer for manifest links (2026-12-26)"
reviewed: 2026-12-27
recommended_tier: informative
consumers:
  - Cloudflare AI Crawl Control / Bot Management
  - site-operator WAF rules
  - GPTBot
  - ClaudeBot
  - PerplexityBot (as blocked parties)
signals:
  - name: Soft-404 / SPA catch-all rewrite (HTTP 200 for everything) as a false-result source
    grade: A
    domain: technical-infra
  - name: "WAF / bot-management blocking AI agents (Cloudflare AI Crawl Control, default blocks, pay-per-crawl 402)"
    grade: A
    domain: technical-infra
sources:
  - google-fix-search-javascript
  - google-http-status-codes
  - google-crawl-budget-docs
  - vercel-rise-of-ai-crawler
  - cloudflare-ai-crawl-control-overview
  - cloudflare-pay-per-crawl
  - cloudflare-content-independence-day
  - cloudflare-ai-options-2026
  - cloudflare-googlebot-to-gptbot-2025
  - cloudflare-perplexity-stealth-crawlers
  - cloudflare-web-bot-auth
  - cloudflare-crawl-refer-ratio
  - ietf-web-bot-auth-architecture-05
  - google-ai-optimization-mythbusting
---

# no-broken-ai-endpoints (`8.18`)

> technical-readiness · source `no-broken-ai-endpoints.ts` · evidence grade **C** · tier **informative** (weight 0)

## What it checks

Collects the absolute URLs listed in `/.well-known/ai-catalog.json` (`services[].url`), `/llms.txt` (markdown links and bare URLs) and `/navigation.json` (every `url` or `href` key), checks the first 20 that pass `isSafeUrl`, and reports which answer with an error. A HEAD is tried first, then a GET; a URL containing `/mcp` or `/api/` that still answers 400 or more is also sent a JSON-RPC `initialize` POST. Any status from 200 to 399 counts as reachable.

| State                                     | Result |
| :---------------------------------------- | :----- |
| none of the three files is published      | `na`   |
| a file is published but lists no URL      | `warn` |
| every listed URL fails the address check  | `warn` |
| every checked URL is reachable            | `pass` |
| some checked URLs answer 400+ or nothing  | `warn` |
| every checked URL answers 400+ or nothing | `fail` |

No cited source documents an agent that reads these files and then distrusts them after a broken link. The two grade-A signals below are about soft 404s and WAF blocking, not about links inside a manifest.

## How it scores

**Grade: C** — No cited source documents an agent that reads `ai-catalog.json`, `llms.txt` or `navigation.json` and is worse off for a broken URL in one. The two grade-A signals below are about something else. Google's soft-404 line is about Google Search indexing error pages: SPAs "often report a `200` HTTP status code instead of the appropriate status code. This can lead to error pages being indexed and possibly shown in search results" ([Fix Search-related JavaScript problems](https://developers.google.com/search/docs/crawling-indexing/javascript/fix-search-javascript), verified 2026-12-26). The page never mentions these manifests or AI agents. The Cloudflare material is about edge blocking of crawlers, not links inside a manifest. The policy grades `llms.txt` itself C, and `machine-discovery/llms-txt-links-valid`, which checks the same llms.txt links, is C and informative. The URLs in `ai-catalog.json` are graded separately by `agent-interfaces/ai-catalog-urls`. Housekeeping with no documented consumer cost is grade C.

The tier is informative. Every verdict in the table above is reported at weight 0 and moves no score.

Counting search engines as consumers does not change this. The soft-404 guidance is about Googlebot indexing an error page that answers `200`. It does not say Google reads URLs from `ai-catalog.json`, `llms.txt` or `navigation.json`, and the page names none of those files (verified 2026-12-26). Google says Search ignores llms.txt: it "will neither harm nor help your site's visibility or rankings in Google Search" ([AI optimization guide](https://developers.google.com/search/docs/fundamentals/ai-optimization-guide), verified 2026-12-26).

## Evidence

### Signal: Soft-404 / SPA catch-all rewrite (HTTP 200 for everything) as a false-result source — grade A (technical-infra)

**Mechanism:** A server that returns HTTP 200 with an application shell for URLs that do not exist causes two distinct harms. Crawlers spend capacity on valueless error pages, and may index them. And any automated audit that infers file existence from a 2xx status produces false positives — reporting llms.txt, robots.txt, feeds or .md mirrors as 'present' when the origin merely echoed the SPA shell. Falsifiable form: request a guaranteed-nonexistent path; if the response is 2xx with body content resembling the site shell, every existence check on that origin is unreliable until content-based verification is applied.

**Signal grade: A** (not this audit's grade, see How it scores) — Vendor-documented and verifiable by construction. Google names the failure mode exactly: "When a SPA is using client-side JavaScript to handle errors they often report a 200 HTTP status code instead of the appropriate status code. This can lead to error pages being indexed and possibly shown in search results." The second harm needs no citation at all. A checker that infers a file exists from a 2xx status reports `llms.txt` or a feed as present on a site that serves an application shell for every path — a defect in the measurement itself. What is not documented is any AI vendor's own soft-404 heuristic, so the audit claims wasted fetches, not a ranking penalty.

**Evidence:** Documented vendor behaviour, and additionally verifiable by construction. Google names the exact failure mode: 'When a SPA is using client-side JavaScript to handle errors they often report a 200 HTTP status code instead of the appropriate status code. This can lead to error pages being indexed and possibly shown in search results', with the prescribed fixes being a redirect to a URL that genuinely returns 404, or a robots noindex. Google's status-code reference defines a soft 404 as content that 'suggests an error... an empty page or an error message' returned with a 2xx code. The crawl-budget guide states flatly that 'Soft 404 pages will continue to be crawled, and waste your budget.' Vercel's measurements show AI crawlers are far more exposed to that waste than Googlebot: 34.82% of ChatGPT fetches and 34.16% of Claude fetches land on 404s, against 8.22% for Googlebot. For the audit tool itself the mechanism is not probabilistic at all — a 200-for-everything origin defeats status-based existence probes deterministically, so soft-404 detection must run as a precondition gate before any other file-presence audit is trusted.

**Counter-evidence:** No AI vendor publishes its own soft-404 heuristic. The specific detection thresholds are therefore Google-derived, and the claim that GPTBot or ClaudeBot penalise soft 404s is not directly documented. What is documented is that they waste a third of their fetches on error responses. Detection also has a false-positive risk of its own: a legitimately-configured site may return 200 for a probe path that happens to exist, and some CDNs return 200 with a custom error body by design. The audit should therefore verify via body content (shell fingerprint, absence of expected markers) and not by status code alone, and should report soft-404 as a confidence-degrading condition rather than a page-quality failure.

### Signal: WAF / bot-management blocking AI agents (Cloudflare AI Crawl Control, default blocks, pay-per-crawl 402) — grade A (technical-infra)

**Mechanism:** Edge bot-management sitting in front of the origin can deny AI crawlers and agents outright, or gate them behind payment, so a site with perfect content structure can still be entirely invisible to AI systems. Falsifiable form: fetch the same URL with an AI-crawler User-Agent versus a browser User-Agent; divergent status codes (403 / 401 / 402 / challenge page for the former) prove an access gate independent of content quality.

**Signal grade: A** (not this audit's grade, see How it scores) — Vendor-documented at a scale that changes the default posture of the web. Cloudflare changed its default to block AI crawlers on 1 July 2025. It has announced that from 15 September 2026, new domains on ad-displaying sites block Training and Agent class bots by default. A named intermediary publishing what it blocks, and when, is well past the grade-A bar — a site with perfect structure can be entirely invisible behind it. How it is audited is deliberately narrow, because User-Agent probing is unreliable in both directions: Cloudflare documented Perplexity impersonating Chrome from unlisted IPs at 3–6M requests a day, and scrapers routinely spoof GPTBot.

**Evidence:** Fully documented vendor behaviour at large scale. Cloudflare changed its default to block AI crawlers on 1 July 2025 (the announcement does not say the change was limited to new domains), making permission the default posture across a very large share of the web. It has since announced a change for 15 September 2026. New domains will block 'Training' and 'Agent' class bots by default on ad-displaying pages, while leaving 'Search' allowed, and has extended managed robots.txt with a `use` signal (immediate / reference / full). Pay-per-crawl operationalises the gate in HTTP. Crawlers 'either present payment intent via request headers for successful HTTP 200 access, or receive an HTTP 402 Payment Required response with pricing', Critically, an existing WAF or Bot Management block rule overrides pay-per-crawl's charge behaviour, and silently converts a monetizable crawl into a hard block. Adoption context: of 3,816 top-10k domains with robots.txt, ~14% carried AI-bot directives; GPTBot was the most-disallowed at 312 domains. Verification is moving to cryptography — Cloudflare's Web Bot Auth implements RFC 9421 HTTP Message Signatures with Signature-Input / Signature / Signature-Agent headers and a JWKS key directory at /.well-known/http-message-signatures-directory.

**Counter-evidence:** Two caveats that shape how this must be audited. (1) User-Agent-based probing is unreliable in both directions: Cloudflare documented Perplexity using a Chrome-impersonating stealth crawler on unlisted IPs across rotating ASNs at 3–6M requests/day to evade no-crawl directives, and conversely malicious scrapers routinely spoof GPTBot. An audit that merely sets a UA header measures the WAF's UA rules, not real agent access — genuine verification requires the vendors' published IP ranges (openai.com/gptbot.json, claude.com/crawling/bots.json, perplexity.com/perplexitybot.json) or Web Bot Auth signatures. (2) Blocking is often a deliberate, rational business decision, not a defect. Cloudflare's crawl-to-refer data puts Anthropic at about 71,000 crawls per HTML referral in the June 2025 window, with the caveat that Claude's native app sends no Referer. That makes uncompensated crawl a real cost. The audit should REPORT the gate neutrally as 'AI agents are blocked here' rather than scoring it as a failure, since the site owner may have chosen it.

## Implementation deviations

- **Refusals are not broken links.** A 401, 403 or 429 refuses the scanner. It
  does not show that the URL is dead, so it is reported as not assessed.
- **Relative llms.txt links are not checked.** The shared markdown-link
  parser and the bare-URL regex read absolute URLs only.
- **The `ai-catalog.json` shape is `services[].url`.** The ARD file at
  `/.well-known/ard.json` is not read.
- **A list that `isSafeUrl()` emptied warns, not passes.** The message names
  how many URLs were listed and says none could be requested.
- **No published manifest is not applicable.** That covers ai-catalog.json,
  llms.txt and navigation.json. A 200 whose body opens as an HTML document
  counts as absent (`isRootArtifact`). A published file that lists no URLs
  still warns.

## Review history

- 2026-12-27: a URL that answers 406 counts as live. The endpoint exists and only refuses the media type of a plain GET.
- 2026-12-27: a refused or unanswered fallback POST no longer hides a 404 the GET received.
- 2026-12-27: a URL that answers 401, 403 or 429, or that the scan never requested because it had paused the site, is reported as not assessed instead of broken.
- 2026-12-26: grade A, scored, weight 1.0 → grade C, informative, weight 0.
  The grade came from two signals the audit does not test: soft 404s in
  Google Search and WAF blocking. The dossier already said no source
  documents a consumer for manifest links. The guidance no longer claims
  agents "lose trust in your entire manifest", which had no source.
  Verdict logic and result priorities unchanged.
- 2026-12-26: re-checked under the policy change that counts documented Google Search and Bing consumers toward a grade (docs/evidence/policy.md, "Search engines count as consumers"). No search engine documents reading the URLs in these manifests, so the grade holds at C, informative.
