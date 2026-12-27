---
audit: machine-discovery/no-broken-links
category: machine-discovery
source_file: packages/core/src/audits/machine-discovery/no-broken-links.ts
slug: no-broken-links
evidence_grade: B
disposition: "keep — graded on the broken-links signal (2026-12-26)"
reviewed: 2026-12-27
recommended_tier: scored
consumers:
  - GPTBot / ChatGPT-User / OAI-SearchBot
  - ClaudeBot
  - Applebot (documented to throttle on errors)
  - "browsing agents (ChatGPT agent, Operator-class CUA agents)"
signals:
  - name: Soft-404 / SPA catch-all rewrite (HTTP 200 for everything) as a false-result source
    grade: A
    domain: technical-infra
  - name: Broken links / high 4xx-5xx rate on internally linked URLs
    grade: B
    domain: discovery-infra
sources:
  - google-fix-search-javascript
  - google-http-status-codes
  - google-http-status
  - google-crawl-budget-docs
  - vercel-rise-of-ai-crawler
  - oncrawl-ai-bot-logs
  - applebot-doc
  - cloudflare-crawl-refer-ratio
  - browserarena-arxiv
  - google-rel-ugc
---

# no-broken-links (`1.20`)

> content-discoverability · source `no-broken-links.ts` · evidence grade **B** · tier **scored** (weight 0.6)

## What it checks

Samples the first 20 distinct internal `<a href>` links the scanned pages carry, in document order, that robots.txt lets the scanner fetch, and requests each with redirects followed. A link that answers 400 or more, or ends in a redirect loop or at the redirect limit, is broken. More than half broken fails at high priority; any broken warns at medium. No internal link at all warns. Links with no HTTP response leave the sample incomplete, which is not applicable unless a broken link was already seen.

Broken internal links create dead ends for crawlers and spend fetches on nothing.

## Evidence

### Signal: Soft-404 / SPA catch-all rewrite (HTTP 200 for everything) as a false-result source — grade A (technical-infra)

**Mechanism:** A server that returns HTTP 200 with an application shell for URLs that do not exist causes two distinct harms. Crawlers spend capacity on valueless error pages, and may index them. And any automated audit that infers file existence from a 2xx status produces false positives — reporting llms.txt, robots.txt, feeds or .md mirrors as 'present' when the origin merely echoed the SPA shell. Falsifiable form: request a guaranteed-nonexistent path; if the response is 2xx with body content resembling the site shell, every existence check on that origin is unreliable until content-based verification is applied.

**Signal grade: A** (not this audit's grade, see How it scores) — Vendor-documented and verifiable by construction. Google names the failure mode exactly: "When a SPA is using client-side JavaScript to handle errors they often report a 200 HTTP status code instead of the appropriate status code. This can lead to error pages being indexed and possibly shown in search results." The second harm needs no citation at all. A checker that infers a file exists from a 2xx status reports `llms.txt` or a feed as present on a site that serves an application shell for every path — a defect in the measurement itself. What is not documented is any AI vendor's own soft-404 heuristic, so the audit claims wasted fetches, not a ranking penalty.

**Evidence:** Documented vendor behaviour, and additionally verifiable by construction. Google names the exact failure mode: 'When a SPA is using client-side JavaScript to handle errors they often report a 200 HTTP status code instead of the appropriate status code. This can lead to error pages being indexed and possibly shown in search results', with the prescribed fixes being a redirect to a URL that genuinely returns 404, or a robots noindex. Google's status-code reference defines a soft 404 as content that 'suggests an error... an empty page or an error message' returned with a 2xx code. The crawl-budget guide states flatly that 'Soft 404 pages will continue to be crawled, and waste your budget.' Vercel's measurements show AI crawlers are far more exposed to that waste than Googlebot: 34.82% of ChatGPT fetches and 34.16% of Claude fetches land on 404s, against 8.22% for Googlebot. For the audit tool itself the mechanism is not probabilistic at all — a 200-for-everything origin defeats status-based existence probes deterministically, so soft-404 detection must run as a precondition gate before any other file-presence audit is trusted.

**Counter-evidence:** No AI vendor publishes its own soft-404 heuristic. The specific detection thresholds are therefore Google-derived, and the claim that GPTBot or ClaudeBot penalise soft 404s is not directly documented. What is documented is that they waste a third of their fetches on error responses. Detection also has a false-positive risk of its own: a legitimately-configured site may return 200 for a probe path that happens to exist, and some CDNs return 200 with a custom error body by design. The audit should therefore verify via body content (shell fingerprint, absence of expected markers) and not by status code alone, and should report soft-404 as a confidence-degrading condition rather than a page-quality failure.

### Signal: Broken links / high 4xx-5xx rate on internally linked URLs — grade B (discovery-infra)

**Mechanism:** Internal links and sitemap entries pointing at 4xx/5xx URLs consume AI crawl budget on dead fetches and cause task-executing agents to abandon navigation, so reducing them raises the ratio of successful content fetches per crawl. Falsifiable: if a site's AI-crawler 404 rate and citation coverage are unaffected by fixing internal broken links, the claim fails.

**Grade: B** — The best-measured signal in the domain: Vercel and MERJ found ChatGPT spends 34.82% of its fetches on 404 pages and Claude 34.16%, against Googlebot's 8.22%. Roughly a third of all LLM-crawler effort on a site lands on nothing. It stays at B rather than A because of an attribution problem the audit states openly: those figures count URLs the crawlers _requested_, and Oncrawl shows a large share are model-hallucinated or stale-memory paths the site never linked. So the headline number does not isolate the effect of on-site broken links, and the audit claims wasted crawl budget rather than a measured citation loss.

**Evidence:** This is the best-measured signal in the domain. Vercel and MERJ found ChatGPT spends 34.82% of its fetches on 404 pages and 14.36% following redirects, and Claude 34.16% on 404s — against Googlebot's 8.22% and 1.49%. Roughly a third of all LLM-crawler effort on a site is landing on nothing. Apple documents the consequence as vendor policy: "Applebot's crawl rate adjusts automatically when a site slows down or returns errors." It adds that 'Identifying content that doesn't need to be crawled lowers infrastructure costs for site owners'. Error rate directly throttles how much of your site Apple fetches. Oncrawl's production logs show the acute form: 988 ChatGPT-User requests returning 404 concentrated over a few hours on a single retailer. Cloudflare's crawl-to-refer data establishes why the waste matters economically — AI platforms already fetch orders of magnitude more HTML than they refer back, so every dead fetch is pure cost. On the agent side, BrowserArena's live-web evaluation identifies direct URL navigation as one of three consistent failure categories, concluding that current web agents are brittle on real-world navigation. A redirect loop is the same dead end with no status code. Google's guide to HTTP and network errors states that its crawlers follow up to 10 redirect hops, ignore content from a redirecting URL, and process only the final target. A loop, or a chain longer than the scanner's 20-hop limit, has no final target within those hops, so a crawler that follows it gets nothing to process.

**Counter-evidence:** An attribution caveat must be published with the claim. The Vercel 404 rates measure URLs the crawlers requested. Oncrawl shows that a large share of those are model-hallucinated or stale-memory paths which the site never linked — 'ChatGPT inventing URLs'. So the headline 34.82% figure does not isolate the effect of on-site broken links, and fixing every internal 404 would not bring it near Googlebot's 8.22%. No study demonstrates that repairing internal broken links raises AI citation rate. Google's nofollow guidance separately notes pages 'may be found through other means', reinforcing that the crawler's URL set is not solely derived from your link graph. The correct scored claim is crawl-efficiency and agent-navigation reliability, not citation lift; serving a proper 404/410 and maintaining redirects is the actionable core.

## How it scores

**Grade: B** — The audit is graded on the signal it tests: broken internal links. That signal is measured, not documented as a penalty. Vercel found "ChatGPT spends 34.82% of its fetches on 404 pages", "Claude shows similar patterns with 34.16% of fetches hitting 404s", and Googlebot "spends only 8.22% of fetches on 404s" ([The rise of the AI crawler](https://vercel.com/blog/the-rise-of-the-ai-crawler), verified 2026-12-26). Apple states that "Applebot's crawl rate adjusts automatically when a site slows down or returns errors" ([About Applebot](https://support.apple.com/en-us/119829), verified 2026-12-26). The Vercel figures count URLs the crawlers requested, many of them never linked by the site, so they do not isolate on-site broken links. Strong empirical measurement with an attribution gap is grade B. The grade-A soft-404 signal above is about status codes on URLs that do not exist, which this audit does not test.

The tier is scored at weight 0.6. More than half of the sampled links broken fails at high priority. Any broken link warns at medium.

## Limits

Relative links use the first HTML base URL, falling back to the final document URL when the base is absent or invalid. The audit samples the first 20 distinct internal links with confirmed scanner permission. Links excluded before sampling are reported separately and do not consume sample slots. A redirect that cannot be followed leaves the selected sample incomplete. It checks the scanner’s robots.txt permissions before requesting each link and following each redirect. A 404 or 410 for robots.txt permits the probe. An unread file, a disallowed path or an origin without matching robots evidence leaves the link unassessed. Only observed HTTP responses and failed redirect chains enter the broken-link ratio. A failed chain is a confirmed loop, or a chain that still redirects at the fetcher's 20-hop limit. Both are navigation failures, even when no page answers at the end. An unsent probe, timeout, safety refusal, or other result without an HTTP response provides no evidence of a broken link. The audit reports incomplete coverage. It returns not applicable when no responses are available or when a partial sample has no observed error. Observed 4xx and 5xx responses remain findings even when other probes are unavailable. Each probe starts without cookies and keeps only the cookies set inside its own redirect chain. A page that redirects to itself until a cookie set on an earlier page comes back reads as a loop. A browser that visited that earlier page sends the cookie and does not loop. A crawler or agent that opens the link directly loops the same way the probe does.

## Implementation deviations

- **Graded on the broken-links signal since 2026-12-26.** The audit judges
  status codes on linked URLs. Before 2026-12-26 it carried the grade A of
  the soft-404 signal, which it does not test.
- **Refusals are not broken links.** A 401, 403 or 429 refuses the scanner. It
  does not show that the URL is dead, so it is reported as not assessed.
- **Subdomains count as internal** but are probed only when robots evidence
  for that host exists; otherwise they are excluded and named.

## Review history

- 2026-12-27: a 401, 403 or 429 no longer counts as a broken link. The evidence is about links that lead to a 404, and a refusal of the scanner is not one. A 404, 410, 5xx or a redirect loop still counts.
- 2026-12-26: grade A, scored, weight 1.0 → grade B, scored, weight 0.6.
  The dossier's own deviations already said the A came from the soft-404
  signal, which this audit does not test, and graded the broken-links signal
  B. Vercel's figures and Apple's error-throttling line were re-fetched and
  still read as quoted. Verdict logic unchanged.
