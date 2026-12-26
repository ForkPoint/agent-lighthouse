---
audit: answer-readiness/author-same-as
category: answer-readiness
source_file: packages/core/src/audits/answer-readiness/author-same-as.ts
slug: author-same-as
evidence_grade: C
disposition: "keep — fix required"
reviewed: 2026-08-21
recommended_tier: informative
consumers:
  - "Google Search (documented: author markup for Article rich results and author disambiguation; content-creator reputation is central to human quality rating)"
  - none-known for AI-citation selection specifically
signals:
  - name: "Named author with credentials, author pages, and sameAs identity links"
    grade: C
    domain: geo-authority
sources:
  - google-qrg-2025
  - google-helpful-content
  - google-article-structured-data
  - schemaorg-sameas
  - google-ai-features-trust
  - geo-paper-arxiv
  - geo-critical-survey-arxiv
  - anthropic-crawlers
  - ahrefs-brand-correlation
  - semrush-technical-seo-ai
---

# author-same-as (`10.2`)

> generative-engine · source `author-same-as.ts` · review verdict **fix** · evidence grade **C** · disposition: **keep — fix required**

## What it checks

The v7 runner selects article-purpose pages for this check. A `general` declaration does not establish article purpose. Detection can use Open Graph article metadata or primary article prose without author, date, or Article schema fields. Schema-only evidence remains a hint. Detected matches remain informative; a precise `article` declaration uses the existing audit tier.

The audit reads JSON-LD on scanned pages. It passes when an article's `author`, or any `Person` node, carries a `sameAs` URL that starts with `http://` or `https://`. Otherwise it fails. Google's Article documentation offers `sameAs` as one way to disambiguate an author. No AI vendor documents reading author `sameAs` links.

## Evidence

### Signal: Named author with credentials, author pages, and sameAs identity links — grade C (geo-authority)

**Mechanism:** A page can carry a named human author with stated credentials, a linked author or bio page, and schema.org Person sameAs links to external identity references such as Wikidata, LinkedIn or ORCID. The claim is that such a page is more likely to be selected and cited by AI answer engines than an otherwise-identical page with no byline.

**Evidence:** The identity half of this signal is genuinely documented — just not by any AI engine. Google's Search Quality Rater Guidelines of 10 December 2026, verified by direct PDF read on 2026-12-26, structure Page Quality around content-creator identity. Four sections carry it:

- §2.5.2 'Finding Who is Responsible for the Website and Who Created the Content on the Page'
- §3.3.4 'Reputation of the Content Creators'
- §4.5.1 'Inadequate Information about the Website or Content Creator for the Purpose of the Page'
- Google's helpful-content doc states verbatim: 'We strongly encourage adding accurate authorship information, such as bylines to content where readers might expect it'. It then asks: 'Do pages carry a byline, where one might be expected?'. Google's Article structured-data doc documents author.name and author.url. author.url is 'a web page that uniquely identifies the author of the article... an "about me" page, or a bio page'. The doc offers sameAs as an alternative for author disambiguation. schema.org's ratified sameAs term is defined as 'URL of a reference Web page that unambiguously indicates the item's identity.' Google states that AI Overviews run on core Search with no special optimization, so these quality signals plausibly reach AI Overview source selection transitively. Audit value is real: a byline plus resolvable Person markup is cheap, standards-conformant, and carries no downside.

**Counter-evidence:** No AI vendor documents author credentials as a citation input. Anthropic's crawler doc (verified) contains zero guidance on content selection — no mention of authorship, credentials, dates, schema or authority. Google's AI optimization guide says 'optimizing for generative AI search is optimizing for the search experience, and thus still SEO', and that 'there's no special schema.org markup you need to add' (verified 2026-12-26). The GEO paper's nearest analogue is the 'Authoritative' rewrite, which scored 21.3 against a 19.3 baseline (+10.4% PAWC). Its authors conclude: 'to the contrary we find no significant improvement, demonstrating that Generative Engines are already somewhat robust to such changes.' The 2026 critical survey never mentions authorship, author credentials or E-E-A-T, and it rates the nearest tactic it reviews, an 'Authoritative tone', as 'Weak and unstable' (verified 2026-12-26). Ahrefs' 75K-brand study measured no author-level variable at all, and Semrush's 5M-cited-URL technical study did not test author markup. Every claim that sameAs-attributed authors 'perform better in AI retrieval' traces to vendor marketing blogs with no published methodology. Grade C, not B: plausible mechanism, real standards adoption, zero controlled evidence of an AI-citation effect.

## Implementation deviations

- Any `Person` node with an http(s) `sameAs` passes, even one that is not an article's author, such as a founder on an about page.
- An article whose `author` is a plain string, or which has no `author` at all, fails. The missing byline is not split out as not applicable.
- `sameAs` values are matched by prefix and are not resolved or validated.

## Deferred

- **Re-scope to what Google reads (2026-12-26).** A scored version would judge the Article `author` node only, not any `Person` on the page. An `author.url` or `sameAs` that is a valid URL would pass, because Google treats the two as alternatives. An author node with neither would warn. An article with no author markup would be not applicable, because Google requires no property. That version could earn grade B. It overlaps `structured-data/author-schema` and `answer-readiness/author-page`; one audit should own it. The `description` and guidance copy ("AI RAG systems cross-reference author identity") has no source and should go with it.

## Review history

- 2026-12-26: re-read under the policy change that counts a documented Google Search or Bing consumer toward a grade. Grade C holds, and this is the closest call. Google's Article documentation reads the author link: `author.url` is "A link to a web page that uniquely identifies the author of the article", "You can use the sameAs property as an alternative", and "Google can understand both sameAs and url when disambiguating authors". It also says "There are no required properties" (https://developers.google.com/search/docs/appearance/structured-data/article, verified 2026-12-26). The search-only reason for C is gone. The verdicts still sit outside the source. The audit passes on any `Person` node with `sameAs`, author or not. It fails an author that carries `url` but no `sameAs`, which Google accepts. It fails an article with no author markup, which Google does not require. Scoring it would charge weight for things no source says cost anything. Moving it needs a rewrite of the gate, recorded under Deferred, not a verdict fix.
