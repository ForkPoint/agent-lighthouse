---
audit: agentic-commerce/acp-policy-link-surface
category: agentic-commerce
source_file: packages/core/src/audits/agentic-commerce/acp-policy-link-surface.ts
slug: acp-policy-link-surface
evidence_grade: C
tier: informative
disposition: "new in v2 — graduated from proposal 2026-08-22"
reviewed: 2026-12-26
graduated: 2026-08-22
sources:
  - acp-openapi-checkout
  - openai-feed-spec-confirm
  - acp-checkout-spec
  - acp-sellers
  - openai-commerce-accept-payments
---

# ACP Link-Surface Completeness (the 8 required policy link types)

> Shipped in v2. Evidence grade **C** · informative tier (weight 0) · unique · implementation: `multi-page`

## What it checks

Verifies the merchant can populate the `links` array that every ACP CheckoutSession response is required to carry, by resolving each of the 8 enum link types to a stable, HTTPS, no-JS-required, non-soft-404 URL. The URL may sit on any domain and may be an HTML page or a PDF.

## Claimed mechanism (falsifiable)

Falsifiable claim: ACP spec 2026-04-17 makes `links` one of the 9 REQUIRED fields on every CheckoutSession response, with type enum {terms_of_use, privacy_policy, return_policy, shipping_policy, contact_us, about_us, faq, support}. A merchant that cannot produce a resolvable HTTPS URL for each type cannot return a complete CheckoutSession to an ACP agent. Disproof condition: if a merchant with no reachable ToS URL is observed transacting via ACP checkout, the check is wrong.

As of 2026-12-26 no vendor documents an agent that reads the `links` array. The claim stands on the specification alone.

## Evidence

- **[openapi.agentic_checkout.yaml (spec version 2026-04-17)](https://raw.githubusercontent.com/agentic-commerce-protocol/agentic-commerce-protocol/main/spec/2026-04-17/openapi/openapi.agentic_checkout.yaml)** — Agentic Commerce Protocol (spec, URL verified 2026-12-26)
  - `CheckoutSessionBase.required` lists id, status, currency, line_items, totals, fulfillment_options, messages, links, capabilities. The repository README says the specification "is currently in `beta`".
  - CheckoutSession carries nine REQUIRED fields and three enums.
  - Required fields: id, status, currency, line_items, totals, fulfillment_options, messages, links, capabilities.
  - `links[].type`, expanded to 8 values: terms_of_use, privacy_policy, return_policy, shipping_policy, contact_us, about_us, faq, support.
  - `status`, 11 values: incomplete, not_ready_for_payment, requires_escalation, authentication_required, ready_for_payment, pending_approval, complete_in_progress, completed, canceled, in_progress, expired.
  - `totals[].type`, 12 values: items_base_amount, items_discount, subtotal, discount, fulfillment, tax, fee, gift_wrap, tip, store_credit, total, amount_refunded. Message error codes extended with low_stock, quantity_exceeded, coupon_invalid, coupon_expired, minimum_not_met, maximum_exceeded, region_restricted, age_verification_required, approval_required, unsupported, not_found, conflict, rate_limited, expired, intervention_required. API-Version is YYYY-MM-DD, required on all requests. Response headers Idempotency-Key and Request-Id are required echoes.
- **[OpenAI Product Feed Specification](https://developers.openai.com/commerce/specs/file-upload/products)** — OpenAI (vendor-doc, URL verified 2026-12-26)
  - Nine required fields per row: item_id, title, description, url, brand, seller_name, image_url, availability, price. `target_countries` is also required.
  - `is_eligible_checkout` opts a row into checkout only when search eligibility is also true.
  - `seller_privacy_policy` and `seller_tos` are "Conditionally required for checkout". These are feed fields; the page does not mention ACP, the CheckoutSession or its `links` array.
  - Returns fields: accepts_returns, return_deadline_in_days, return_policy (URL). A `sale_price` must be strictly below `price`.
  - "Checkout requires a separately enabled integration. Setting an eligibility flag does not complete checkout onboarding."
- **[ACP Checkout reference](https://www.agenticcommerce.dev/docs/reference/checkout)** — Agentic Commerce Protocol (spec, URL verified 2026-12-26)
  - "The Checkout API is designed for ChatGPT-driven checkout processes." That is the only consumer the page names, and OpenAI no longer documents it (next entry).
  - The merchant-hosted checkout endpoints live under `/checkout_sessions`.
  - `links` is a required array of `Link` objects. `Link.type` is a required enum: terms_of_use, privacy_policy, return_policy, shipping_policy, contact_us, about_us, faq, support.
  - The OpenAI page this entry used to cite, `developers.openai.com/commerce/specs/checkout/`, now answers 301 to `/commerce/guides/accept-payments` (checked 2026-12-26).
- **[Accept payments — OpenAI commerce guide](https://developers.openai.com/commerce/guides/accept-payments)** — OpenAI (vendor-doc, URL verified 2026-12-26)
  - Describes ChatGPT Wallet on the merchant's own checkout: "ChatGPT Wallet works out of the box with existing checkout pages and payment forms." and "No Wallet-specific integration is required."
  - It does not mention the Agentic Commerce Protocol, Instant Checkout, `checkout_sessions` or a `links` array. Neither does the OpenAI commerce index at https://developers.openai.com/commerce/ (verified 2026-12-26).
- **[ACP Getting Started: Sellers](https://agenticcommerce.dev/docs/getting-started/sellers)** — Agentic Commerce Protocol (spec, URL verified 2026-08-20)
  - Seller obligations: implement the five HTTPS/JSON checkout endpoints; calculate all amounts (item prices, discounts, taxes, shipping); manage inventory and availability; process payments through their PSP; fulfil orders. Sellers must declare capabilities in every checkout response, including payment handlers (handler id, name, version, PSP reference, configuration) and optional extensions. Sellers must validate payment handler IDs against declared capabilities and manage state transitions to ready_for_payment.

## Limits

A link is judged only on an HTTP response. A probe that was not sent, timed out or failed before any response is not assessed, and the result names the cause. When a hard-gate link is not assessed, checkout eligibility is not assessed either: the audit claims neither exclusion nor a complete surface. A confirmed 404, a soft 404 and a 200 page without policy text still fail.

A bot challenge is not assessed either, when the redirect route or the vendor's challenge header proves it.

**Counter-evidence:** The only consumer ACP names is ChatGPT, and OpenAI's own commerce documentation no longer describes the ACP checkout. ChatGPT now completes purchases on the merchant's existing checkout page through its cloud browser, which reads the page, not a CheckoutSession. No other vendor documents reading the `links` array.

## Example failure

A Shopify store renders its refund policy at /policies/refund-policy but the PDP only links it from a JS-hydrated footer drawer, so raw HTML contains no href to it; return_policy resolves to nothing and the merchant's CheckoutSession `links` array ships incomplete. Worse case: /terms 301-redirects cross-domain to a Zendesk help centre that returns 403 to non-browser clients — terms_of_use fails the hard gate and the `links` array cannot carry a terms URL.

## Scoring

**Grade: C** — ACP is a published specification, maintained by OpenAI and Stripe and marked beta, and it requires `links` on every CheckoutSession. But no vendor documents an agent that reads the array: OpenAI's checkout specification page now redirects to a ChatGPT Wallet guide that never mentions ACP. A specification with no documented consumer is a convention, not proven behaviour. Tier per evidence policy: **informative**, weight 0. The audit still reports which policy links resolve, and a broken hard-gate link still returns `fail`, but no site's score moves on it.

## Implementation deviations

- The no-JS guard compares text to body size. Under 500 characters of text
  with a body over 2,000 characters is a client-rendered shell. Under 500
  characters with a small body is a thin page. Scripts, styles and templates
  are removed before the text is measured.
- Classification is path-first, anchor-text-second. An opaque path is still
  classified by its label. The first match in document order wins per type.
- `resolvePolicyLinks(ctx)` is exported from the package root.
  `agent-ua-commerce-parity` reuses it.
- No same-domain rule. No cited source asks for one: the ACP `Link` schema
  asks only for `url: string, format: uri`. A link may point at any domain and
  redirect across domains. Every hop still passes `isSafeUrl()` and counts
  toward the 3-redirect cap. The target must be HTTPS and answer 200.
- A target served as `application/pdf` passes when its body starts with
  `%PDF-`. Its text is not extracted, because core carries no PDF parser. The
  soft-404 and text-floor checks apply to HTML targets only. Any other content
  type fails.
- The audit reads the pages already in the scan context. It issues no PDP
  fetches of its own.

## Deferred

- `<link rel>` policy hints are not read. Every candidate comes from `<a href>`.

## Review history

- 2026-12-26: grade A moved to C, tier scored to informative. The A rested on ChatGPT consuming ACP checkout sessions. `developers.openai.com/commerce/specs/checkout` now answers 301 to an "Accept payments" guide for ChatGPT Wallet on existing checkout pages, and neither that guide nor the OpenAI commerce index mentions ACP, Instant Checkout or `checkout_sessions`. The ACP site still says "The Checkout API is designed for ChatGPT-driven checkout processes", and its repository marks the spec beta. With no documented consumer of `links`, the grade is C. Added the `openai-commerce-accept-payments` record. The verdict messages still name Instant Checkout; rewording them is a patch left open (done the same day, next entry).
- 2026-12-26 (wording): the impact text and the hard-gate failure message no longer say the catalogue is excluded from Instant Checkout. OpenAI no longer documents ACP checkout, so the text now reports spec conformance only. Verdict unchanged.
