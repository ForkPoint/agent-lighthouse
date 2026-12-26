---
audit: answer-readiness/named-author
category: answer-readiness
source_file: packages/core/src/audits/answer-readiness/named-author.ts
slug: named-author
evidence_grade: C
disposition: "keep — fix required"
reviewed: 2026-08-21
sources:
  - google-article-structured-data
  - google-helpful-content
  - geo-critical-survey-arxiv
  - google-ai-features-trust
---

# named-author (`10.1`)

> generative-engine · source `named-author.ts` · review verdict **fix** · evidence grade **C** · disposition: **keep — fix required**

## What it checks

The v7 runner selects article-purpose pages for this check. A `general` declaration does not establish article purpose. Detection can use Open Graph article metadata or primary article prose without author, date, or Article schema fields. Schema-only evidence remains a hint. Detected matches remain informative; a precise `article` declaration uses the existing audit tier.

The audit looks for a named author on article pages. It reads JSON-LD `author` on article nodes first, then `<meta name="author">`, then the first element whose class contains `author` or `byline`, then a `rel="author"` link. The first name that is not generic (Staff, Admin, Team, Editor and similar) passes. No named author fails.

Google encourages bylines "where readers might expect" them and documents `author.name` in Article markup. No AI vendor documents weighting content by a named author.

## Evidence

_No dedicated evidence signal was researched for this audit in the 2026-08-20 pass. Its tier assignment falls to the taxonomy design; unproven mechanisms default to informative per the [evidence policy](../../policy.md)._

## Evidence (2026-08-21)

**Mechanism claim:** Replacing a generic author label ("Staff", "Admin", "Team") with a named person in schema.org `author` / the visible byline raises the page's confidence or citation rate in generative answer engines.

**Grade: C** — the field itself is a documented Google Search input, with wide adoption. But no vendor documents any AI answer engine reading author identity, and no study measures a citation delta for named against generic authorship. The "AI trust scoring" half of the claim is convention, not proof.

**Evidence:**

- Google documents that it parses `author` markup, and prescribes its shape. "To help Google best understand and represent the author of the content, we recommend following these best practices when specifying authors in markup". "In the `author.name` property, only specify the name of the author. Don't add any other piece of information", "Use the `Person` type for people, and the `Organization` type for organizations." This is a named consumer reading the exact field the audit inspects, and it independently justifies rejecting byline blobs and Organization authors — https://developers.google.com/search/docs/appearance/structured-data/article (verified 2026-12-26)
- Google's content guidance treats a real byline as an expected quality signal. It states: "We strongly encourage adding accurate authorship information, such as bylines to content where readers might expect it." Two of its self-assessment questions ask the same thing. "Do pages carry a byline, where one might be expected?" And: "Is this content written or reviewed by an expert or enthusiast who demonstrably knows the topic well?" — https://developers.google.com/search/docs/fundamentals/creating-helpful-content (verified 2026-12-26)

**Counter-evidence:** The 2026 critical GEO survey rates authority-flavoured signals as the weakest family it reviewed. "Authoritative tone" has "weak and unstable" support, and "may conflict with credibility". The survey finds no dedicated research on E-E-A-T signals for generative engines at all (https://arxiv.org/html/2607.14035v1, verified 2026-08-21). Google's AI optimization guide states that "optimizing for generative AI search is optimizing for the search experience, and thus still SEO", and that "there's no special schema.org markup you need to add" (https://developers.google.com/search/docs/fundamentals/ai-optimization-guide, verified 2026-12-26). Nothing published distinguishes the _named_ case from the _generic_ case in any engine's behaviour; the documented consumption proves the field is read, not that its value changes an outcome.

## How it scores

This check is informative and has zero score weight. It runs on article pages only.

Grade C holds under the search-consumer policy. Google Search does read the field: "To help Google best understand and represent the author of the content, we recommend following these best practices" ([Article structured data](https://developers.google.com/search/docs/appearance/structured-data/article), verified 2026-12-26). It also encourages bylines "where readers might expect it" ([Creating helpful content](https://developers.google.com/search/docs/fundamentals/creating-helpful-content), verified 2026-12-26). Neither page names a Search feature that uses the author, and the Article page says "There are no required properties". Neither page treats a generic label such as "Staff" differently from a person's name, and that distinction is the one this check makes. Google adds that "E-E-A-T itself isn't a specific ranking factor". A documented read of the field, with no documented use or cost for the value tested, is not enough for grade B.

## Implementation deviations

- A generic name is matched only when it is the whole value. A byline that reads "By Staff" or "Staff Writer" counts as named.
- The byline text is the whole text of the first `[class*="author"]` element. An author bio box passes with its full text as the name, and a class such as `authorization` also matches.
- `<meta name="author">` counts as a byline here, although Google does not read that tag (see `meta-author`).

## Review history

- 2026-12-26: re-reviewed under the policy change that counts documented Google Search and Bing consumers toward a grade (`docs/evidence/policy.md`, "Search engines count as consumers"). Grade C holds. Google reads `author` markup "to help Google best understand and represent the author", and encourages bylines, but it names no Search feature that uses the author, lists no required Article property, and documents nothing about generic names. The check flags a missing or generic author, and no source says either costs a site anything. Re-fetched both Google pages (verified 2026-12-26). Borderline: a reviewer could argue B for an audit that only checked for a byline's presence; this one tests named against generic, which no source covers.
