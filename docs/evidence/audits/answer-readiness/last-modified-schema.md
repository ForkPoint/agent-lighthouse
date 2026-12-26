---
audit: answer-readiness/last-modified-schema
category: answer-readiness
source_file: packages/core/src/audits/answer-readiness/last-modified-schema.ts
slug: last-modified-schema
evidence_grade: C
disposition: "informative"
tier: informative
reviewed: 2026-12-26
recommended_tier: informative
consumers:
  - Google Search (documented consumer of datePublished/dateModified structured data)
  - ChatGPT / OAI-SearchBot (empirically strongest recency bias)
  - Perplexity
  - Gemini
  - Copilot
signals:
  - name: Publication and updated dates (datePublished / dateModified) effect on AI citation
    grade: C
    domain: geo-authority
sources:
  - ahrefs-freshness-17m
  - seer-recency-study
  - google-publication-dates
  - google-article-structured-data
  - google-helpful-content
  - geo-critical-survey-arxiv
---

# last-modified-schema (`10.10`)

> generative-engine · source `last-modified-schema.ts` · evidence grade **C** · informative tier

## What it checks

Reports dateModified on sampled article structured data and compares it with datePublished when supplied. The publication and modification values can match on initial publication. A dateModified value is optional.

## How it scores

Informative, grade C, weight 0. The verdict is shown in the report and never moves a score. The dates-on-content audit scores the documented byline date mechanism.

**Grade C.** Google documents reading these fields together: it asks sites to "specify the `datePublished` and/or `dateModified` fields", and "doesn't depend on a single date factor" [google-publication-dates] (verified 2026-12-26). Either field serves the byline date, and dates-on-content already scores that. No source documents a consumer that reads `dateModified` on its own, or that treats a page with only `datePublished` as worse. The recency studies do not reach the field: Ahrefs dated pages "using the date the articles were first seen by our crawler", not by their markup [ahrefs-freshness-17m] (verified 2026-12-26). A signal with no documented consumer of its own is grade C.

## Evidence

### Signal: Publication and updated dates (datePublished / dateModified) effect on AI citation — grade C (geo-authority)

**Mechanism:** Exposing accurate, machine-readable datePublished/dateModified (in structured data and matching visible text) makes a page eligible for the measurable recency preference that AI answer engines exhibit, raising citation probability relative to pages with no discoverable date.

**Grade: C** — for the field this audit checks. The page-recency evidence below would be grade B for a claim about fresh content; it does not measure the `dateModified` field. Ahrefs analysed 16.975M cited URLs across six surfaces and found AI-cited pages average 1,064 days old against 1,432 for organic results — 25.7% fresher — and Seer Interactive reproduced a recency preference on an independent dataset. No vendor documents reading `datePublished` or `dateModified` for answer selection, so nothing here reaches A. The two largest datasets also disagree about Google AI Overviews: Ahrefs found no freshness advantage there at all, Seer found the strongest one. At least one is wrong, so the audit makes no platform-specific claim.

**Evidence:** This is the best-evidenced signal in the domain on the empirical side, at large scale and across independent datasets. Ahrefs analysed 16.975M cited URLs across six surfaces: AI-cited pages average 1,064 days old vs 1,432 for organic results — 25.7% fresher; ChatGPT is strongest at 958 days. Seer Interactive analysed 5,000+ dated URLs using ChatGPT bot log files: ~65% of hits went to past-year content, 79% to the last two years, 89% to the last three, and only 6% to content older than six years. Google's publication-dates doc confirms Google is a documented consumer of these fields, and requires that 'the date... match between the equivalent user-visible and structured values'. It also notes that 'Google doesn't depend on a single date factor because all factors can be prone to issues' — which is exactly why supplying an unambiguous machine-readable date is the actionable part. The 2026 critical survey rates dates/recency as having moderate replicated support. Scoring the PRESENCE and consistency of a correct date is well-founded.

**Counter-evidence:** The two largest datasets disagree on Google AI Overviews. Ahrefs found AIO cites pages averaging 1,432 days, no fresher than organic, and the weakest recency bias of all platforms. Seer reported that AIO had the strongest bias, at about 85% from 2023–2025. At least one is wrong, so platform-specific recency claims are unsafe. The average AI-cited page is still 2.9 years old, so recency is a tilt, not a gate. Seer's own caveat: Energy and instructional/decking content showed 10–15-year-old pages still drawing AI bot traffic, and the study concludes query intent matters more than mechanical recency optimization. The critical survey finds recency helps time-sensitive queries but 'lacks universality'. Critically, all of this is correlational — fresh pages may simply cover fresher topics. And Google explicitly names date-churn as an anti-pattern: 'Are you changing the date of pages to make them seem fresh when the content has not substantially changed?' Ahrefs' author adds that 'low-quality, irrelevant content that's updated every day will not have a magic positive effect.' The recommendation follows: score date presence, correctness and visible-to-structured agreement, and do not score date recency — recency rewards exactly the manipulation Google penalises.

## Review history

- 2026-12-26 — grade B to C; tier stays informative, weight stays 0. The B was earned for page recency, not for the `dateModified` field, and the How it scores section already said the studies "do not demonstrate a separate effect of a dateModified field". Re-fetched Google's publication-dates page and the Ahrefs study. Google reads `datePublished` and/or `dateModified`; Ahrefs dated pages by crawler first-seen date. Grade and tier now agree with the evidence policy.
- 2026-12-26: re-reviewed under the policy change that counts documented Google Search and Bing consumers toward a grade (`docs/evidence/policy.md`, "Search engines count as consumers"). Grade C holds. Google Search is a documented consumer of article dates, but it reads them together: "specify the `datePublished` and/or `dateModified` fields" (https://developers.google.com/search/docs/appearance/publication-dates, verified 2026-12-26). That byline-date mechanism is scored once, by dates-on-content. The 13.0.0 reason for C was not "only a search engine reads it", so the policy change does not move it.
