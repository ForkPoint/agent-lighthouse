---
audit: access-crawl-control/ai-content-declaration
category: access-crawl-control
source_file: packages/core/src/audits/access-crawl-control/ai-content-declaration.ts
slug: ai-content-declaration
evidence_grade: D
disposition: "kept — rewritten to the real directive names 2026-08-22 (Plan 4, Task 16)"
reviewed: 2026-12-24
recommended_tier: experimental
consumers: []
consumers_note: "no AI vendor documents recognizing noai, noimageai, or tdm-reservation"
signals:
  - name: "AI content declaration meta tags (noai, noimageai, tdm-reservation, ai-generated)"
    grade: D
    domain: meta-head
sources:
  - openai-crawlers-user-agents
  - anthropic-crawlers
  - ietf-aipref-attach-draft
  - w3c-tdmrep-final-report
  - ietf-aipref-vocab-09
  - originality-noai-adoption
  - google-special-tags
  - iptc-synthetic-media-guidance
---

# ai-content-declaration (`4.13`)

> access-crawl-control · source `ai-content-declaration.ts` · evidence grade **D** · tier **experimental** (weight 0) · rewritten from an invented meta name to the AIPREF `Content-Usage` attachment and the noai/noimageai convention — see below

## What it checks

Where a site declares how AI systems may use its content. The IETF AIPREF work attaches that preference to a `Content-Usage` response header or a robots.txt rule and explicitly leaves the HTML head out of scope; the head-level `noai`/`noimageai` convention has real adoption but no documented consumer. The audit reports what a site declares and where, and never treats declaring nothing as a defect.

| State                                                           | Result                                        |
| :-------------------------------------------------------------- | :-------------------------------------------- |
| a `Content-Usage` response header or robots.txt rule (AIPREF)   | `pass`                                        |
| `noai` or `noimageai`, as its own meta name or a `robots` token | `warn` — declared, but no documented consumer |
| `<meta name="ai-content-declaration">`                          | `warn` — no specification defines this name   |
| no declaration                                                  | `na`                                          |

The audit never fails. `tdm-reservation` is read by `access-crawl-control/tdm-rep`, not here.

Earlier versions of this audit demanded `<meta name="ai-content-declaration">` and said GPTBot and ClaudeBot read it. No specification defines that name, and neither vendor documents reading it. OpenAI and Anthropic document robots.txt for their crawlers (https://developers.openai.com/api/docs/bots, https://support.claude.com/en/articles/8896518-does-anthropic-crawl-data-from-the-web-and-how-can-site-owners-block-the-crawler, both verified 2026-10-17).

## Evidence

### Signal: AI content declaration meta tags (noai, noimageai, tdm-reservation, ai-generated) — grade D (meta-head)

**Mechanism:** A head-level AI declaration (<meta name="noai">, <meta name="tdm-reservation" content="1">, or an ai-generated declaration) causes AI crawlers to change training/ingestion behavior or causes AI systems to label the content. Falsifiable: no AI vendor recognizes any of these names, and the active standards work explicitly attaches preferences somewhere other than the HTML head.

**Evidence:** Two distinct things live here and both are pre-consumer. (1) Opt-out declarations. The W3C TDMRep Community Group Final Report (2 Feb 2024) does formally define <meta name="tdm-reservation" content="1|0"> and <meta name="tdm-policy" content="URL">, positioned as a technical answer to EU DSM Article 4. But it is explicitly "not a W3C Standard", and its only implementation remark is that the header method is "already integrated in the swpawning.ai API" (Spawning); it names no AI vendor that reads the meta tag. The DeviantArt-origin noai/noimageai convention has measurable adoption: 88,000+ domains as of June 2026, 87.8% of them via the meta-tag placement, meta adoption up 26.5% month-over-month (Originality.AI). (2) AI-generated declarations: there is no HTML head standard at all — IPTC's Digital Source Type (trainedAlgorithmicMedia) targets the XMP packet embedded in image/video files or a C2PA manifest, not the page head.

**Counter-evidence:** Decisive. The IETF AIPREF attachment draft (19 Aug 2026; re-checked in its 2026-12-14 revision) is Standards Track, authored by Google and Mozilla, and updates RFC 9309. It defines exactly two attachment mechanisms: the Content-Usage HTTP response header, and a Content-Usage rule in robots.txt. It defines no HTML meta element and no link relation — 'Embedded Preferences' is acknowledged and left out of scope. So the standards trajectory is running away from the head, not toward it. Google's supported-meta-tags list omits noai and tdm-reservation; Originality.AI's own study concludes "Major AI companies point elsewhere ... rather than honoring the noai meta tag specifically." OpenAI's crawler docs document robots.txt only. Anthropic's crawler article (checked 2026-12-24) documents robots.txt and, since 2026-10-30, an IETF AIPREF no-training signal; it documents no head-level name.txt only. Keep as experimental with a plainly worded caveat that these tags currently express intent with no known enforcing consumer, and track AIPREF for the header/robots.txt path — do not present them to users as protection.

## Implementation deviations

- Verdict order follows the evidence. An AIPREF `Content-Usage` header or robots.txt rule passes. `noai` / `noimageai` warn, with the caveat in the message. The invented `ai-content-declaration` name warns as invented. Nothing declared is not applicable. The audit cannot fail.
- `noai` is read as a standalone `<meta name>` and as a token of `<meta name="robots">`. The DOM is queried directly, because the parsed meta map drops valueless tags. Tokens are split so `noarchive` is not read as `noai`.
- The audit does not judge the value of the invented meta name. No specification defines a valid value. A test pins that a URL value and a prose value get the same verdict.
- `tdm-reservation` and `tdm-policy` are not read here. `access-crawl-control/tdm-rep` owns them, and a test pins a `tdm-reservation`-only site as not applicable.
- The audit copy names no AI vendor as a consumer. A test asserts `GPTBot` and `ClaudeBot` appear nowhere in its meta.
- An empty robots.txt `Content-Usage:` rule declares nothing. The rule's value is read from its own line only, so an empty rule is skipped and a later non-empty rule is read.
- `defaultPriority` is `low`. Grade D, tier `experimental`, weight 0.
- The evidence gate (`requires`) declines the audit when the scan read no response from the site. A bot wall's site-wide headers are not reported as the site's declaration.
- Re-check trigger: if `Content-Usage` is ratified and a named crawler documents honoring it, re-examine the grade. The pass branch already targets the ratified form.

## Deferred

- The `guidance.code` sample used to write `Content-Usage: ai-train=n`. The AIPREF vocabulary key is `train-ai`; `ai-train` is the Content Signals key. The sample reads `train-ai=n` since 2026-12-26 (checked against draft-ietf-aipref-vocab and draft-ietf-aipref-attach, 2026-12-24).

## Review history

- 2026-12-26: an empty robots.txt `Content-Usage:` rule passed. The pattern let whitespace cross the line break, so the next line (`Allow: /`) was read as the preference. The value is now read from the rule's own line. Verdict correction, no grade or tier change.
- 2026-12-26: re-read under the policy change that counts a documented Google Search or Bing consumer toward a grade. Grade D holds. Google's supported-meta-tags page lists no `noai`, `noimageai` or `Content-Usage` and says "Google will ignore `meta` tags that it doesn't support" (https://developers.google.com/search/docs/crawling-indexing/special-tags, verified 2026-12-26). No Bing page documents reading these signals either. No search engine documents the consumer the grade lacks.
