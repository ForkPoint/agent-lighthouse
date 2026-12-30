---
audit: answer-readiness/about-credentials
category: answer-readiness
source_file: packages/core/src/audits/answer-readiness/about-credentials.ts
slug: about-credentials
evidence_grade: C
disposition: "informative, weight 0 (approved 2026-08-21)"
reviewed: 2026-12-28
signals:
  - name: an About page identifying who is responsible for the site
    grade: C
    domain: generative-engine
sources:
  - google-quality-rater-guidelines
  - google-organization-structured-data
  - google-helpful-content
  - google-ai-features-trust
  - geo-paper-arxiv
  - igaming-notability
  - openai-crawlers-user-agents
---

# about-credentials (`10.4`)

> generative-engine · source `about-credentials.ts` · review verdict **delete** · evidence grade **C** · disposition: **informative, weight 0 (approved 2026-08-21)**

## What it checks

Whether the site has an About page, and whether that page uses credential words such as team, experience, expertise or certified. The audit looks at seven common paths (`/about/`, `/about-us/`, `/about`, `/pages/about`, `/pages/about-us`, `/pages/our-story`, `/our-story`) and at scanned pages whose URL contains `/about`, `/our-story` or `/who-we-are`. Two or more credential words pass. One or none warns. No page at any path fails.

No vendor documents an AI system that reads an About page or scores its keywords. The check reports a convention, not a consumer path.

## Evidence

### Signal: an About page identifying who is responsible for the site — grade C (generative-engine)

**Mechanism:** Answer engines and the ranking systems feeding them assess who is responsible for a site. The About page is the conventional artifact where that is declared. A site with no page identifying its operator is therefore harder to assess than one that has it.

**Grade: C** — the convention is genuinely near-universal and Google documents raters being sent to it, but no vendor documents a _system_ reading it, and the narrower claim this audit originally scored is refuted rather than merely unproven.

**Evidence:**

- Google's Search Quality Rater Guidelines of 10 December 2026 state, in §2.5.2 "Finding Who is Responsible for the Website…": "Most websites have 'contact us' or 'about us' or 'about' pages that provide information about who owns the site." §3.3 then makes reputation research mandatory — "reputation research is required for all PQ rating tasks" — https://static.googleusercontent.com/media/guidelines.raterhub.com/en//searchqualityevaluatorguidelines.pdf (verified 2026-12-26)
- Google's Organization structured-data reference recommends placing the markup "on your home page, or a single page that describes your organization, for example the about us page" — https://developers.google.com/search/docs/appearance/structured-data/organization (verified 2026-08-21)

**Counter-evidence:** The vendor document closest to this audit inverts its original rule. The rater guidelines §5.6 warn about "claims of personal experience or expertise that seem overstated or included just to impress website visitors". They instruct that "E-E-A-T assessments should be based on the MC itself, the information you find during reputation research, verifiable credentials, etc, not just website or content creator claims of 'I'm an expert!'". A check that rewarded credential keywords on an About page therefore rewarded exactly what raters are told to discount. Four further limits weigh against it. Google states plainly that "While E-E-A-T itself isn't a specific ranking factor" (https://developers.google.com/search/docs/fundamentals/creating-helpful-content, verified 2026-08-21). Its AI optimization guide adds that "optimizing for generative AI search is optimizing for the search experience, and thus still SEO" (https://developers.google.com/search/docs/fundamentals/ai-optimization-guide, verified 2026-12-26). The KDD'24 GEO study is the strongest controlled evidence in this area, and it is explicitly confined to "textual modifications to website content" — it tests neither about pages nor site-level authority (https://arxiv.org/abs/2311.09735, verified 2026-08-21). And a 2026 single-author commercial technical report states that AI search shows "a systematic and overwhelming bias towards Earned media (third-party, authoritative sources) over Brand-owned content", with brand-owned domains "typically accounting for fewer than 15–20% of total citations"; it collects no data of its own and rests the claim on secondary sources. That is the opposite of a mechanism where self-authored credential text drives trust (https://arxiv.org/abs/2603.12282, verified 2026-12-26). The rater guidelines' own consumer is a human contractor, not an agent parsing the page. OpenAI's, Anthropic's and Perplexity's crawler documents mention neither About pages nor credentials.

## Limits

The audit reads the common about-page paths from the scan's root files first and probes only paths those reads did not answer. Both follow redirects, so a path that redirects to a working about page counts as found. A path with no HTTP response, because the request was not sent, timed out or failed in transport, is not assessed. Neither is a path that answers HTTP 401, 403, 429 or a server error, which says nothing about whether the page exists. When no about page is found and some path was not assessed, the audit returns not applicable with the causes instead of reporting the page as missing.

## Review history

- 2026-12-30: a refusal or a server error on a path no longer counts as a missing page. A site that answered 503 for its about page was reported as having none.
- 2026-12-28: the retry probe now follows redirects, as the root fetch does. Before, a site whose bare domain redirects to `www` was reported as having no about page when the first request timed out.
- 2026-12-26: re-read under the policy change that counts a documented Google Search or Bing consumer toward a grade. Grade C holds. Google's helpful-content page names "background about the author or the site that publishes it, such as through links to an author page or a site's About page" in a self-assessment list, but says "E-E-A-T itself isn't a specific ranking factor" and "Rater data is not used directly in our ranking algorithms" (https://developers.google.com/search/docs/fundamentals/creating-helpful-content, verified 2026-12-26). That is a recommendation with no documented use, which the policy does not count. The second ground also stands: the audit counts credential words, which the rater guidelines tell raters to discount.
