---
audit: answer-readiness/og-image-alt
category: answer-readiness
source_file: packages/core/src/audits/answer-readiness/og-image-alt.ts
slug: og-image-alt
evidence_grade: C
disposition: "keep — fix required"
reviewed: 2026-08-21
recommended_tier: informative
consumers:
  - Facebook/Meta
  - LinkedIn
  - Slack
  - Discord
  - iMessage unfurlers (per OGP spec)
  - none-known for any AI answer engine
signals:
  - name: "Open Graph og:description and og:image"
    grade: C
    domain: meta-head
sources:
  - ogp-me-spec
  - google-title-link-docs
  - google-site-names-docs
  - google-image-seo-docs
  - applebot-doc
  - openai-crawlers-user-agents
  - anthropic-crawlers
  - perplexity-crawlers-docs
---

# og-image-alt (`4.9`)

> meta-tags · source `og-image-alt.ts` · review verdict **fix** · evidence grade **C** · disposition: **keep — fix required**

## What it checks

The audit reads the first scanned page. When `og:image` is set, a non-empty `og:image:alt` passes and a missing one fails. When `og:image` is absent, the result is `notApplicable`.

The Open Graph protocol defines `og:image:alt` as a description of the image. Link-preview unfurlers read Open Graph tags. No AI answer engine documents reading `og:image:alt`.

## Evidence

### Signal: Open Graph og:description and og:image — grade C (meta-head)

**Mechanism:** og:description and og:image are read by AI answer engines and used to populate the preview card / thumbnail shown next to a citation. Falsifiable: no vendor doc from any AI engine names either property, and no published log or output study demonstrates their use.

**Evidence:** The OGP spec establishes og:description and og:image as standard, near-universally deployed properties with real social-unfurler consumers. Their mechanism is well understood and cheap to satisfy. AI answer surfaces do render thumbnails and blurbs alongside citations, which makes the claim plausible.

**Counter-evidence:** Plausible is all it is. Google names only og:title and og:site_name in its documentation — og:description is conspicuously absent from the snippet-sources doc, and og:image is absent from image-appearance docs. Apple's Applebot page describes "a representative image" for snippet-enabled pages without attributing it to og:image. OpenAI, Anthropic and Perplexity say nothing about Open Graph at all. Treat these as social-sharing hygiene reported for completeness, not as AI-readiness scoring inputs.

## How it scores

This check is informative and has zero score weight. A page with no `og:image` is not applicable.

Grade C holds under the search-consumer policy. Google Search reads `og:image` itself: a site can influence which preview image Google shows by providing "the og:image meta tag" ([Image SEO best practices](https://developers.google.com/search/docs/appearance/google-images), verified 2026-12-26). The same page never mentions `og:image:alt`. Its alt-text guidance is about the `alt` attribute on `<img>`. No Google Search or Bing page found documents reading `og:image:alt`, which is the property this check tests.

## Implementation deviations

- Fixed 2026-12-26: a page with no `og:image` warned. See Review history.

## Review history

- 2026-12-26: a page with no `og:image` now returns `notApplicable` instead of `warn`. The alt text describes an artifact the page does not publish, so the absent-artifact rule applies.
- 2026-12-26: re-reviewed under the policy change that counts documented Google Search and Bing consumers toward a grade (`docs/evidence/policy.md`, "Search engines count as consumers"). Grade C holds. Google reads `og:image` to pick a preview image (https://developers.google.com/search/docs/appearance/google-images, verified 2026-12-26) but documents nothing about `og:image:alt`. Added `google-image-seo-docs` to the sources, since the grade reasoning now cites it.
