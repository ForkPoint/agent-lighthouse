---
audit: machine-discovery/in-content-links
category: machine-discovery
source_file: packages/core/src/audits/machine-discovery/in-content-links.ts
slug: in-content-links
evidence_grade: B
disposition: "rewritten + merged 2026-08-22 (Plan 4, Task 4) — absorbs internal-cross-linking (10.11)"
reviewed: 2026-12-26
recommended_tier: scored
consumers:
  - Googlebot → AI Overviews / AI Mode (crawls only <a href> links)
signals:
  - name: "Internal linking depth and absence of orphan pages (every indexable page reachable via crawlable <a href>)"
    grade: A
    domain: discovery-infra
sources:
  - google-links-crawlable
  - vercel-rise-of-ai-crawler
  - google-ai-optimization-mythbusting
  - google-ai-features-trust
  - oncrawl-ai-bot-logs
  - openai-crawlers-user-agents
  - anthropic-crawler-docs
  - perplexity-crawlers-docs
---

# in-content-links (`1.15`, `10.11`)

> machine-discovery · source `in-content-links.ts` · rewritten, absorbs internal-cross-linking (10.11) · evidence grade **B** · tier **scored** (weight 0.6)

## What it checks

Distinct internal destinations linked **from the page's own content** — anchors inside `<main>`/`<article>` (or the body when neither exists), minus anything under `nav`, `header`, `footer`, `aside` or the equivalent ARIA roles.

A destination is counted once per page, keyed on host-without-`www` plus lower-cased path with no trailing slash, query or fragment. Same-page fragments, self-links, the site root and `/…/page/N` pagination do not count, and non-HTTP schemes (`mailto:`, `tel:`, `javascript:`) are ignored.

Only the links are counted. `nofollow` is not read, neither as a page-level meta robots directive nor as a per-link `rel` value.

| State                                               | Result                    |
| :-------------------------------------------------- | :------------------------ |
| every page has ≥ 2 distinct in-content destinations | `pass`                    |
| some pages below the bar                            | `warn`, priority `low`    |
| _no_ page has a single in-content internal link     | `fail`, priority `medium` |
| no pages scanned                                    | `na`                      |

## Evidence

### Signal: Internal linking depth and absence of orphan pages (every indexable page reachable via crawlable <a href>) — grade A (discovery-infra)

**Mechanism:** A page may be reachable only through JavaScript navigation, a button, or no internal link at all. Crawlers that parse HTML without executing scripts do not discover it, so it never becomes eligible for AI citation. Converting navigation to <a href> elements makes it discoverable. Falsifiable: if orphaned or JS-only-linked pages are indexed and cited at the same rate as linked pages, the claim fails.

**Signal grade: A** (not this audit's grade, see How it scores) — Google states the constraint verbatim — "Generally, Google can only crawl your link if it's an `<a>` HTML element with an `href` attribute" (verified 2026-10-17) — and lists the forms it does not recommend: `<a routerLink>`, `<span href>`, `<a onclick>`. A vendor stating a hard requirement, with the failing forms listed, is the grade-A bar. The audit does not extend that to a claim that unlinked pages are unreachable: Oncrawl's production logs show ChatGPT fetching from model memory rather than the link graph, including 988 requests returning 404 for paths the model invented. Links are the documented discovery route, not the only one.

**Evidence:** Google states the hard constraint verbatim: 'Google can only crawl your link if it's an <a> HTML element with an href attribute'. It adds that 'Google uses links as a signal when determining the relevancy of pages and to find new pages to crawl'. It lists the forms it does not recommend: <a routerLink>, <span href>, <a onclick>. The empirical layer makes this sharper for LLM crawlers specifically. Across roughly a billion requests, Vercel and MERJ found that no major AI crawler executes JavaScript. GPTBot fetches JS files in 11.50% of requests and Claude in 23.84%, but neither executes them. Only Gemini and AppleBot render. A site whose navigation is client-side rendered is therefore a link-less void to GPTBot and ClaudeBot even though Googlebot copes. Google's own generative-AI guide closes the loop: 'The way Google Search finds and processes your pages remains the core of how our AI systems access your data.'

**Counter-evidence:** AI crawlers do not rely exclusively on the live link graph. Oncrawl's production log analysis documents ChatGPT crawling from model memory rather than links. 988 ChatGPT-User requests returned 404 on a single retailer's site within a few hours, because the model invented product-listing paths. OAI-SearchBot crawled non-existent pagination URLs, with no corresponding site change. That means an unlinked page can still be hit if the model has memorized or hallucinated its URL, and conversely a well-linked page can be skipped. No AI vendor publishes its link-following policy. The specific quantitative claim that AI crawlers access orphaned legacy URLs at a rate '40% higher' than search bots comes from SEO gray literature with no reproducible methodology and should not be cited.

## How it scores

**Grade: B** — The grade-A quote covers the form of a link, not what this audit counts. Google says "Generally, Google can only crawl your link if it's an <a> HTML element (also known as anchor element) with an href attribute" ([Google: crawlable links](https://developers.google.com/search/docs/crawling-indexing/links-crawlable), verified 2026-12-26). The audit counts distinct in-content destinations per page and sets a bar of two. Google's same page says "There's no magical ideal number of links a given page should contain" and does not separate body links from navigation or footer links. It asks only that owners "link to those pages in context", a recommendation about understanding, not a documented penalty. The part the audit adds over Google is measured, not documented. Vercel found "none of the major AI crawlers currently render JavaScript", so ChatGPT and Claude crawlers "can't read client-side rendered content" ([The rise of the AI crawler](https://vercel.com/blog/the-rise-of-the-ai-crawler), verified 2026-12-26). Only server-rendered `<a href>` links reach them. Strong measurement plus vendor guidance that does not set the bar is grade B.

The tier is scored at weight 0.6. Some pages below two in-content destinations warn at low priority. No page with a single in-content internal link fails at medium.

## Implementation deviations

- **Absorbs `internal-cross-linking` (10.11).** Its dossier is kept at
  [merged/machine-discovery/internal-cross-linking.md](../../merged/machine-discovery/internal-cross-linking.md).
  Its B evidence was weaker. Since 2026-12-26 the audit carries grade B, see
  How it scores.
- **A page with no server-rendered in-content links is a true finding.** The
  evidence says the major AI crawlers do not execute JavaScript. The site-wide
  `fail` still needs every scanned page to be linkless.
- **The two-destination bar and the content-versus-chrome split are not
  Google's.** Google's links page (verified 2026-12-24) says "There's no
  magical ideal number of links a given page should contain", sets only the
  inbound rule that "Every page you care about should have a link from at
  least one other page on your site", and does not separate body links from
  navigation or footer links; it says only that the words around a link
  matter. The grade-A quote covers `<a href>` crawlability. The bar of two
  in-content destinations per page is this audit's choice.
- **`nofollow` is not read.** Page-level meta robots and per-link `rel` are
  different mechanisms, and Google treats `rel=nofollow` as a hint. That
  belongs in a dedicated check, not a link count.

## Review history

- 2026-12-26: grade A, scored, weight 1.0 → grade B, scored, weight 0.6.
  The A quote proves `<a href>` crawlability. It does not cover the
  in-content scope or the two-destination bar, which the deviations already
  record as the audit's own. Google's links page, re-fetched, still says
  "There's no magical ideal number of links". Vercel's no-JavaScript finding
  was re-fetched and holds. The retailer named in the Oncrawl
  counter-evidence is now described generically. Verdict logic unchanged.
