---
audit: answer-readiness/publication-date
category: answer-readiness
source_file: packages/core/src/audits/answer-readiness/publication-date.ts
slug: publication-date
evidence_grade: C
disposition: "informative"
tier: informative
reviewed: 2026-12-26
sources:
  - google-publication-dates
  - ahrefs-freshness-17m
  - seer-recency-study
  - geo-critical-survey-arxiv
  - google-helpful-content
---

# publication-date (`10.9`)

> generative-engine · source `publication-date.ts` · evidence grade **C** · informative tier

## What it checks

Reports a publication date identified by a publication label, datePublished or article:published_time. An update date, upload date or unlabelled date does not establish publication. The dates-on-content audit owns scoring for the byline date.

## How it scores

Informative, grade C, weight 0. The verdict is shown in the report and never moves a score. It records publication evidence without adding a separate score for the byline outcome dates-on-content already scores.

**Grade C.** Google asks sites to "specify the `datePublished` and/or `dateModified` fields", and "doesn't depend on a single date factor" [google-publication-dates] (verified 2026-12-26). A publication date and an update date serve the same byline feature, which dates-on-content scores. No source documents a consumer that needs the publication date as distinct from an update date. The recency studies measure page age, not the field: Ahrefs dated pages "using the date the articles were first seen by our crawler" [ahrefs-freshness-17m] (verified 2026-12-26). A signal with no documented consumer of its own is grade C.

## Implementation deviations

- The audit checks date presence only. It does not compare a visible date with the structured value.
- The first article page with a publication-specific value supplies the observation.
- The byline and publication audits share date validation and labelled-text extraction.
- Visible date matching uses the article audits’ common date pattern.

## Evidence

_No dedicated evidence signal was researched for this audit in the 2026-08-20 pass. Its tier assignment falls to the taxonomy design; unproven mechanisms default to informative per the [evidence policy](../../policy.md)._

## Evidence (2026-08-21)

**Mechanism claim:** A page that exposes a determinable publication date is date-attributable to consumers that act on dates. Google displays it as a byline date, and AI assistants cite measurably fresher pages. An undated page cannot be placed on the recency axis at all.

**Grade: C** — Google is a documented consumer of the date fields, but of either field, for the byline date that dates-on-content scores. Two large datasets measure a recency skew in AI citations, but they date pages by other means, the evidence is correlational, and the platforms disagree with each other.

**Evidence:**

- Google documents reading the date and acting on it: "When Google can determine the byline date of your page or video, it can expose this information in Search results, if this information is considered to be useful to the user". It also asks that "the date (and optional time and timezone) match between the equivalent user-visible and structured values". This audit checks only that a date is present; it does not test that agreement — https://developers.google.com/search/docs/appearance/publication-dates (verified 2026-12-26)
- Ahrefs analysed 16.975M cited URLs across AI surfaces and organic results. AI-cited pages average 1,064 days since publication, against 1,432 for organic SERP results — about 25.7% fresher. ChatGPT citations are the strongest at 958 days, then Copilot at 1,056, Gemini at 1,118 and Perplexity at 1,166 — https://ahrefs.com/blog/do-ai-assistants-prefer-to-cite-fresh-content (verified 2026-12-26). Publication age is measured from "the date the articles were first seen by our crawler", not from the page's markup.
- Seer Interactive's ChatGPT bot log-file study over 5,000+ dated URLs: "Nearly 65% of log hits were for content published within the past year", 79% within two years, 89% within three — https://www.seerinteractive.com/insights/study-ai-brand-visibility-and-content-recency (verified 2026-08-21)
- The 2026 critical survey rates recency as moderately supported, with effects for "time-sensitive or commercial queries" — https://arxiv.org/html/2607.14035v1 (verified 2026-08-21)

**Counter-evidence:** The two largest datasets contradict each other on Google AI Overviews. Ahrefs measures AI Overviews citing pages averaging 1,432 days, statistically indistinguishable from the 1,416-day organic baseline. Seer reports that "About 85% of AIO's citations are from 2023–2025", the strongest recency bias it found. Platform-specific recency claims are therefore unsafe. Both datasets are correlational: fresher pages may simply cover fresher topics, and the average AI-cited page is still 2.9 years old, making recency a tilt rather than a gate. The survey calls dates "useful but non-universal signals". Google's guidance also treats date manipulation as an anti-pattern, asking whether site owners are "changing the date of pages to make them seem fresh when the content has not substantially changed?" (https://developers.google.com/search/docs/fundamentals/creating-helpful-content, verified 2026-08-21). These studies do not establish an independent outcome for the publication field.

## Review history

- 2026-12-26 — grade B to C; tier stays informative, weight stays 0. The dossier already said the studies "do not establish an independent outcome for the publication field". Re-fetched Google's publication-dates page and the Ahrefs study. Google reads `datePublished` and/or `dateModified`; Ahrefs dated pages by crawler first-seen date. Grade and tier now agree with the evidence policy.
- 2026-12-26: re-reviewed under the policy change that counts documented Google Search and Bing consumers toward a grade (`docs/evidence/policy.md`, "Search engines count as consumers"). Grade C holds. Google Search is a documented consumer of article dates, but it reads them together: "specify the `datePublished` and/or `dateModified` fields" (https://developers.google.com/search/docs/appearance/publication-dates, verified 2026-12-26). That byline-date mechanism is scored once, by dates-on-content. The 13.0.0 reason for C was not "only a search engine reads it", so the policy change does not move it.
