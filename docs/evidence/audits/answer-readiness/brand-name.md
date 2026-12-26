---
audit: answer-readiness/brand-name
category: answer-readiness
source_file: packages/core/src/audits/answer-readiness/brand-name.ts
slug: brand-name
evidence_grade: C
disposition: "keep — fix required"
reviewed: 2026-08-21
recommended_tier: informative
consumers:
  - "Google Search (documented: site-name selection and Knowledge Panel)"
  - none-known for AI-citation selection specifically
signals:
  - name: "Brand name consistency across page, markup, and metadata"
    grade: C
    domain: geo-authority
sources:
  - google-site-names-docs
  - google-organization-structured-data
  - ahrefs-brand-correlation
  - semrush-technical-seo-ai
  - semrush-most-cited-domains
  - google-ai-features-trust
  - geo-critical-survey-arxiv
---

# brand-name (`10.6`)

> generative-engine · source `brand-name.ts` · review verdict **fix** · evidence grade **C** · disposition: **keep — fix required**

## What it checks

The audit collects candidate brand names from JSON-LD (`Organization`, `LocalBusiness` and `Corporation` names, `Article`, `BlogPosting`, `WebPage` and `WebSite` names and their `publisher` names) and from `og:site_name`. It tries each name, and each name with a trailing legal suffix such as Inc. or LLC removed, as a whole word against the body text of every scanned page. A match passes. No match fails. No candidate name warns.

Google documents `WebSite` structured data and `og:site_name` as inputs to the site name it shows. No AI vendor documents matching schema names to body text.

## Evidence

### Signal: Brand name consistency across page, markup, and metadata — grade C (geo-authority)

**Mechanism:** Using one consistent brand/organization name across the page title, visible content, og:site_name and Organization/WebSite structured data improves machine entity resolution and thereby increases the likelihood of the brand being cited by AI answer engines.

**Evidence:** The entity-resolution half is documented, precisely and verbatim, by Google — just for a different outcome than AI citation. Google's site-names doc gives a ranked signal list (WebSite structured data > og:site_name > <title> > headings > other home page text) and instructs: 'Use your site name consistently across your home page. Make sure whatever you use as the site name in structured data is consistent with how you refer to your site in other sources on your home page that our system considers.' The Organization doc reinforces it: 'Use the same name and alternateName that you're using for your site name.' It also confirms that these properties influence the Knowledge Panel. On the AI side, Ahrefs' 75,000-brand study found that off-site brand signals dominate AI Overview visibility. Brand web mentions score 0.664 Spearman, brand anchors 0.527 and brand search volume 0.392 — roughly 3x backlinks at 0.218. Brands in the top mention quartile earn far more AI Overview mentions. Semrush found Organization schema on 25% (ChatGPT) / 34% (AI Mode) of cited pages. So entity clarity is plausibly load-bearing; the on-page consistency check is cheap and standards-conformant.

**Counter-evidence:** The evidence measures a different variable than the audit does. Ahrefs measured off-site brand mentions, a reputation quantity built over years. It did not measure on-page name consistency, which no study has isolated. Ahrefs explicitly states 'correlation ≠ causation', and that 'all the factors we studied revealed moderate to very weak correlations'. Google's documented use of name consistency is for site-name DISPLAY and Knowledge Panel, not AI citation, and Google's AI optimization guide says outright that 'there's no special schema.org markup you need to add' for generative AI search (verified 2026-12-26). The 2026 critical survey rates no brand lever among the tactics it reviews; it notes only that third-party mentions 'may expand the ecosystem of retrievable evidence' (verified 2026-12-26). Most damaging of all, Semrush's 100M-citation study shows citation share moving at platform level rather than with brand attributes; the study says its data does not show why, and a Semrush lead suggests platforms are trying 'to avoid over-citing on certain websites'. Reddit collapsed from about 60% of ChatGPT responses in early August 2025 to about 10% by mid-September, and Wikipedia from about 55% to under 20%. Both moves took weeks, with no change in either brand's on-page markup. Correlational, unisolated, and swamped by platform policy: informative only.

## Implementation deviations

- The text searched is the whole `<body>` minus `script`, `style`, `noscript` and `template`, not only `<main>` as the expected-value string says.
- A `WebPage` or `Article` `name` counts as a brand candidate. A page whose own title appears in its body therefore passes even when no organization is named.
- Matching uses `\b` word boundaries, so a name that starts or ends with a non-word character (`C++`) cannot match.

## Deferred

- **Re-scope to Google's site-name rule (2026-12-26).** Google documents the consumer this audit is near. A scored version would read the home page only, take the `WebSite` `name` (and `alternateName`) as the declared site name, and check it against `og:site_name`, `<title>` and headings there. A declared name the home page never uses would warn or fail on Google's stated cost, that a less confident system "may sometimes generate site names using other sources". A home page with no `WebSite` markup would be not applicable. That is a new measurement, not a verdict fix, so it is a separate change.

## Review history

- 2026-12-26: re-read under the policy change that counts a documented Google Search or Bing consumer toward a grade. Grade C holds. Google reads the site name: "WebSite structured data is most important, if you want to specify a preference", and "Our site name system will also consider content in og:site_name, <title>, heading elements, and other text on a home page". It asks owners to "Use your site name consistently across your home page", and says "The WebSite structured data must be on the home page of the site" ([Site names in Google Search](https://developers.google.com/search/docs/appearance/site-names), verified 2026-12-26). The audit does not test that. It takes names from `Organization`, `Article`, `WebPage` and `publisher` nodes on any scanned page, passes when any of them appears in any page's body, so a page whose own title is in its text passes, and it warns when no candidate exists. Those verdicts sit outside the source. See Deferred.
