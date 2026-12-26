---
audit: operability-safety/contact-form
category: operability-safety
source_file: packages/core/src/audits/operability-safety/contact-form.ts
slug: contact-form
evidence_grade: C
disposition: "keep — fix required"
reviewed: 2026-12-24
recommended_tier: informative
consumers:
  - "Google Search (Organization contactPoint/telephone/email influence the knowledge panel and the merchant brand profile — not an AI feature)"
  - "Browsers and OS dialers (tel: per RFC 3966)"
  - none-known for any AI agent as a documented task-completion affordance
signals:
  - name: "Contact and service endpoint discoverability (tel:/mailto: links, server-rendered contact forms, schema.org ContactPoint) for agent task completion"
    grade: C
    domain: discovery-infra
sources:
  - schema-contactpoint
  - google-organization-structured-data
  - rfc-3966-tel-uri
  - vercel-rise-of-ai-crawler
  - browserarena-arxiv
  - google-ai-features-trust
  - google-ai-optimization-mythbusting
---

# contact-form (`5.15`)

> operability-safety · source `contact-form.ts` · review verdict **fix** · evidence grade **C** · disposition: **keep — fix required**

## What it checks

AI agents increasingly handle tasks like "contact this company for a quote" on behalf of users. Without a machine-submittable contact form, agents cannot complete these requests, sending users to competitors who have one. Provide an HTML form or an API endpoint.

## How it scores

**Grade: C** — no search engine or AI vendor documents reading an HTML contact form or a contact path in an OpenAPI document, which is what this audit tests. Google Search does read contact details, but from Organization markup, not from forms: `contactPoint` is "The best way for a user to contact your business, if applicable", and for merchants the markup can "influence more details in your merchant knowledge panel and brand profile", "such as return policy, address, and contact information" ([Organization structured data](https://developers.google.com/search/docs/appearance/structured-data/organization), verified 2026-12-26). The page covers phone and email only and never mentions contact forms. Counting search engines as consumers therefore does not raise the grade.

The tier is informative, weight 0. A scan with no sampled page, or with an unfetched contact link, is not applicable. A site with no form and no contact link still fails, at weight 0, so no verdict moves the score.

## Evidence

### Signal: Contact and service endpoint discoverability (tel:/mailto: links, server-rendered contact forms, schema.org ContactPoint) for agent task completion — grade C (discovery-infra)

**Mechanism:** Exposing contact affordances in server-rendered HTML — tel: and mailto: URIs, a non-JS-dependent contact form, and schema.org ContactPoint on the Organization — increases the rate at which AI agents extract correct contact details and complete contact/booking tasks. Falsifiable: if agents complete contact tasks at the same rate on sites with and without machine-readable contact endpoints, the claim fails.

**Evidence:** The specification layer is solid. ContactPoint is a core schema.org type carrying telephone, email, contactType, areaServed and hoursAvailable, and it is reported on 1M–10M domains. Google explicitly documents supporting contactPoint — 'The best way for a user to contact your business' — along with telephone, email and address on Organization. tel: is a ratified IETF Standards Track URI scheme (RFC 3966). The strongest AI-specific argument is derivative rather than direct, and it comes from the rendering gap. Vercel and MERJ established that GPTBot and ClaudeBot fetch but never execute JavaScript. A phone number or contact form injected client-side is therefore absent from what those crawlers see, while a server-rendered tel: link is trivially extractable. Google's generative-AI guide separately notes that 'Google Business Profiles can help your products and services be visible' — an off-site contact/service surface with a documented AI-adjacent role.

**Counter-evidence:** No AI vendor documents consuming ContactPoint, tel:, or mailto: for task completion. Google's AI optimization guide states outright that no special schema.org markup is needed for generative AI search, and its Organization page ties contact properties to knowledge-panel display with no AI claim. Architecturally the premise is questionable for the leading agent. ChatGPT agent operates over screenshots of a virtual browser, and interacts through a simulated mouse and keyboard. It engages the rendered form visually rather than parsing machine-readable endpoints, so machine-readable contact metadata is not on its execution path at all. BrowserArena's live-web evaluation finds agent failures concentrated in CAPTCHAs, pop-up banners and direct URL navigation, i.e. in interaction friction rather than in missing contact metadata, so removing modals and keeping forms server-rendered likely matters far more than adding ContactPoint JSON-LD. Keep this informative: the markup is cheap and correct, but no measured agent-completion lift exists.

## Implementation deviations

- Only sampled pages are scanned, so a contact form on an unsampled page is not observed.
- A form counts as a contact form when its action, method, input names, types or labels contain any of `contact`, `inquiry`, `enquiry`, `lead`, `get-in-touch`, `getintouch`, `reach-out`, `message`, `feedback` or `support` as a word. No letter may precede it, and only `s`, `us` or `form` may follow before the next non-letter. `/contact-us`, `/contactus` and `/api/leads` count; `/leaderboard` does not.
- An OpenAPI document counts when a POST path contains one of the same words.
- A scan with no sampled page is `notApplicable`.
- When no sampled page has a contact form and no OpenAPI path matches, the audit reads same-origin links.
- A link whose path or text names a contact page (`contact`, `kontakt`, `support`, `inquiry`, `enquiry`, `get in touch`, `reach out`) and that the scan did not fetch makes the verdict `notApplicable`.
- The finding names up to three such links. A site with no form and no such link still fails.

## Review history

- **2026-12-26:** indicators match as words, not substrings, so a form posting
  to `/leaderboard` no longer counts as a lead form. An empty scan returns
  `notApplicable` instead of `fail`, per the na-contract.
- **2026-12-26 (review):** Review of the combined fix: camelCase field names are split before the word match, so `contactName`, `messageBody` and `inquiryType` count again.
- 2026-12-26: re-checked under the policy change that counts documented Google Search and Bing consumers toward a grade (docs/evidence/policy.md, "Search engines count as consumers"). Google reads contact details from Organization markup, not from HTML forms, so the grade holds at C, informative. Added a published How it scores section.

## Deferred

- Follow the unscanned contact link within a bounded fetch budget, so the form there is observed rather than inferred.
- A genuine absence still fails at high priority, though no documented consumer backs the grade-C claim. Moving it to `notApplicable` or `warn` is a separate decision.
