---
audit: structured-data/speakable-schema
category: structured-data
source_file: packages/core/src/audits/structured-data/speakable-schema.ts
slug: speakable-schema
evidence_grade: B
disposition: "kept — rewritten to a news/article-gated check 2026-08-22 (Plan 4, Task 12)"
reviewed: 2026-12-24
signals:
  - name: "`speakable` selects the sentences an assistant reads aloud"
    grade: B
    domain: structured-data
sources:
  - applebot-doc
  - google-speakable-doc
  - schemaorg-speakable
---

# speakable-schema (`3.9`)

> structured-data · source `speakable-schema.ts` · evidence grade **B** · tier **scored** (weight 0.6) · news/article-gated coverage check

## What it checks

The runner selects article pages. Within that selection the audit requires an English document language and a top-level NewsArticle or news subtype. These are conservative signals of English news content. Generic articles and pages with missing language evidence are outside this check. Detected pages stay advisory.

Google Assistant can use speakable to select sections of a news article to read aloud. The beta covers English-language news publishers and U.S. Google Home users. Marking a section does not guarantee playback.

Google Assistant is the only documented consumer. An earlier description also named Alexa and Siri. No primary source supports that claim: Apple's Applebot documentation does not name `speakable`, and Amazon publishes no `speakable` documentation.

## Evidence

### Signal: `speakable` selects the sentences an assistant reads aloud — grade B (structured-data)

**Mechanism:** For supported news queries, Google Assistant can read text aloud. The `speakable` property identifies suitable sections, such as a headline or short summary.

**Grade: B** — Google names the consuming agent on a live page, which is documented consumer behaviour, but the same page calls the feature beta and limits it to one country, one language and one content type. A vendor feature its own vendor labels provisional is a grade-B mechanism, not a grade-A one.

**Evidence:**

- Google Search Central's speakable page, last updated 2026-09-08, names the consumer and the behaviour. "When users ask for news about a specific topic, the Google Assistant returns up to three articles from around the web and supports audio playback using TTS for sections in the article with speakable structured data" — https://developers.google.com/search/docs/appearance/structured-data/speakable (verified 2026-12-24)
- The property is defined by schema.org on `Article` and `WebPage`. Schema.org names three addressing forms: an id-value URL reference, `cssSelector` and `xpath`. Google documents only `cssSelector` and `xPath` ("Use either `cssSelector` or `xPath`; don't use both") — https://schema.org/speakable (verified 2026-12-24)

**Counter-evidence:** The same Google page states "This feature is in beta and subject to change", and scopes it to "users in the U.S. that have Google Home devices set to English, and publishers that publish content in English", news content only. No other consumer exists: Apple's Applebot documentation names exactly one schema.org property, `isAccessibleForFree`, and no `speakable` (https://support.apple.com/en-us/119829, verified 2026-12-24); Amazon publishes no `speakable` documentation at all. The widely repeated claim that Alexa and Siri read `speakable` has no primary source, and a regression test now asserts that neither name appears in this audit's copy. The consumer is also on a stated migration path: Google announced on 2025-08-20 that "Over time, Gemini for Home will replace Google Assistant on existing speakers and displays", with no successor statement about `speakable`. If that transition completes without one, this audit loses its consumer entirely rather than one grade.

## Implementation deviations

- The language and article type filters are local selection rules. Google documents the audience and use case. It does not require either signal for detection. A publisher that omits either declaration can be missed.

- The audit uses HTML lang (en or an en subtag) and top-level NewsArticle types, including graph members. A scan with no eligible pages returns
  `notApplicable`.
- Every eligible news page must carry a `SpeakableSpecification`. Partial coverage
  warns, no coverage fails.
- `cssSelector` and `xpath` both count, as a single string or an array. A
  blank string, an empty array, or a specification with no selector does not
  count.
- A bare id-value reference (`"speakable": "#headline"`), valid in schema.org,
  does not count, because Google documents only the two selector forms.
- A specification that carries both `cssSelector` and `xpath` counts, though
  Google asks for one or the other.
- The NewsArticle gate reads top-level nodes and `@graph` members only. A
  NewsArticle nested under another node, such as a WebPage `mainEntity`, does
  not bring the page into scope.
- The audit's description says that without speakable the assistant "often
  vocalizes navigation or boilerplate". No cited source documents that.
  Verified 2026-12-24.
- Eligibility uses the exact names of [NewsArticle and its subtypes](https://schema.org/NewsArticle).
  The audit accepts bare names and full HTTP or HTTPS Schema.org type URLs.
  Bare names can use the default vocabulary, a Schema.org context or an explicit
  Schema.org `@vocab`. The audit does not expand complex JSON-LD contexts.
- Only recognized [Article](https://schema.org/Article) and
  [WebPage](https://schema.org/WebPage) types and their subtypes can supply
  `speakable`. A matching suffix on a type such as `JobPosting` is insufficient.
- Only Google Assistant is named as a consumer. A test asserts the audit copy
  never names Alexa or Siri.

## Deferred

- Re-check trigger: Google announced on 2025-08-20 that Gemini for Home will
  replace Google Assistant on speakers and displays. If that completes with no
  speakable successor statement, the audit loses its consumer. Re-grade it to
  informative or sunset it. The trigger is also in the source file header.
