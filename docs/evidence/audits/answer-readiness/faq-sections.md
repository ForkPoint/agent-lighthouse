---
audit: answer-readiness/faq-sections
category: answer-readiness
source_file: packages/core/src/audits/answer-readiness/faq-sections.ts
slug: faq-sections
evidence_grade: C
disposition: "keep — fix required"
reviewed: 2026-08-21
sources:
  - schema-faqpage
  - semrush-ai-overviews-study
  - geo-sfe-structural-arxiv
  - google-faqpage-structured-data
  - google-ai-features-trust
  - google-ai-optimization-mythbusting
  - openai-crawlers-user-agents
  - cseo-bench-arxiv
---

# faq-sections (`9.1`)

> answer-engine · source `faq-sections.ts` · review verdict **fix** · evidence grade **C** · disposition: **keep — fix required**

## What it checks

Looks for readable FAQ labels and expandable questions with answer text on the sampled pages. Reports optional FAQ structure where it is observed.

## Limits

This is a heuristic for readable labels and question accordions. It cannot confirm whether a site's FAQ is outside the sample or uses a different language or layout. `FAQPage` markup is reported separately by [faqpage-schema](../structured-data/faqpage-schema.md). Google retired FAQ rich results in May 2026 ([Search Central updates](https://developers.google.com/search/updates), verified 2026-12-26).

## How it scores

This check has zero score weight. When the sampled pages show no FAQ evidence, the result is not applicable.

Grade C holds under the search-consumer policy. Google Search was the one documented consumer of FAQ structure, and it retired the feature: "The FAQ rich result feature is no longer shown in Google Search results" ([Search Central updates](https://developers.google.com/search/updates), verified 2026-12-26). Google's AI optimization guide adds that Google Search does not use special markup for its AI features ([AI optimization guide](https://developers.google.com/search/docs/fundamentals/ai-optimization-guide), verified 2026-12-26). No Google Search page documents reading an on-page FAQ label or accordion, which is what this check detects.

## Evidence

_No dedicated evidence signal was researched for this audit in the 2026-08-20 pass. Its tier assignment falls to the taxonomy design; unproven mechanisms default to informative per the [evidence policy](../../policy.md)._

## Evidence (2026-08-21)

**Mechanism claim:** A page carrying `FAQPage` JSON-LD or an on-page question/answer block has its Q&A pairs extracted as discrete units and cited by AI answer engines more often than the same content written as continuous prose.

**Grade: C** — `FAQPage` is a ratified schema.org type with very wide adoption. But its one documented consumer withdrew the feature for almost every site, and no AI answer-engine vendor documents reading it. The "Q&A blocks are the top extraction target" claim is nowhere measured.

**Evidence:**

- schema.org defines the type — "A FAQPage is a WebPage presenting one or more 'Frequently asked questions' (see also QAPage)" — and reports adoption of 10M+ domains in its November 2026 aggregation of Google's web index (1M–10M in July 2026) — https://schema.org/FAQPage (verified 2026-12-24)
- Question-shaped demand on AI answer surfaces is real: Semrush's 200,000-keyword study found "how", "what" and "is" the most common starters, with 35% of desktop and 32% of mobile AI Overview keywords being questions and 80%/76% informational — https://www.semrush.com/blog/ai-overviews-study/ (verified 2026-08-21)
- Structured formats generally extract better than prose: GEO-SFE reports "structured formats (lists, tables) demonstrate 43% higher extraction accuracy than equivalent prose", within an overall 17.3% citation-rate improvement (p<0.001, Cohen's d = 0.64) — https://arxiv.org/html/2603.29979v1 (verified 2026-08-21)

**Counter-evidence:** Google narrowed FAQ rich results in August 2023 to well-known, authoritative government and health websites, then stopped showing them on 7 May 2026 and removed the FAQPage rich-result documentation on 15 June 2026. The single documented `FAQPage` consumer no longer renders anything for any site (https://developers.google.com/search/updates#removing-faq-rich-result, verified 2026-12-26). Google's AI optimization guide, where its AI-features page now redirects, states "You don't need to create new machine readable files, AI text files, markup, or Markdown to appear in Google Search", and "Structured data isn't required for generative AI search, and there's no special schema.org markup you need to add" (https://developers.google.com/search/docs/fundamentals/ai-optimization-guide, verified 2026-12-26). OpenAI's crawler documentation describes OAI-SearchBot, GPTBot and ChatGPT-User purely by purpose and never mentions any markup, FAQ or otherwise (https://developers.openai.com/api/docs/bots). And C-SEO Bench found that "Most current C-SEO methods are not only largely ineffective but also frequently have a negative impact on document ranking" (https://arxiv.org/abs/2506.11097). GEO-SFE never isolates FAQ blocks from other structured formats, so the 43% figure does not transfer to this signal on its own. All URLs verified 2026-08-21.

## Implementation deviations

- CSS class and ID names alone do not establish FAQ content.
- A question in a native accordion counts when expanding it would expose readable answer text.
- An FAQ heading is reported as a label. The check does not validate the questions and answers beneath it.
- The structured-data audit owns detection of the retired `FAQPage` signal.

## Review history

- 2026-12-26: re-reviewed under the policy change that counts documented Google Search and Bing consumers toward a grade (`docs/evidence/policy.md`, "Search engines count as consumers"). Grade C holds. The only search consumer, FAQ rich results, is retired ("The FAQ rich result feature is no longer shown in Google Search results", https://developers.google.com/search/updates, verified 2026-12-26), and a retired feature does not earn a grade.
