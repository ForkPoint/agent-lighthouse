---
audit: agentic-commerce/landed-cost-and-returns
category: agentic-commerce
source_file: packages/core/src/audits/agentic-commerce/landed-cost-and-returns.ts
slug: landed-cost-and-returns
evidence_grade: A
tier: scored
disposition: "new in v2 — graduated from proposal 2026-08-22"
reviewed: 2026-12-24
graduated: 2026-08-22
sources:
  - acp-openapi-checkout
  - acp-sellers
  - openai-feed-spec-confirm
  - google-return-policy
  - schemaorg-shipping
  - google-merchant-listing
---

# Landed-Cost and Returns Machine Readability

> Shipped in v2. Evidence grade **A** · scored tier · partial overlap · implementation: `static-fetch`

## What it checks

Checks the readability of shipping details and return policies published for a sampled product offer. Shipping details can specify cost, handling time and transit time or state that shipping is unavailable. A structured return policy can give a finite window, an unlimited window, or state that returns are not permitted.

## Limits

The audit reads page markup. It does not validate an ACP checkout session or a submitted product feed. Unpublished shipping details and return policy markup do not set a verdict. A malformed artifact is assessed when present.

## Claimed mechanism (falsifiable)

Falsifiable claim. ACP makes `fulfillment_options` and `totals` REQUIRED on every CheckoutSession. The seller, not the agent, is responsible for 'calculating all amounts (item prices, discounts, taxes, shipping)'. Totals must break down into typed entries, including `fulfillment` and `tax`, before status can reach `ready_for_payment`. Upstream of that, the OpenAI feed `shipping` field, where an integration is configured for it, is exactly `country:region:service_class:price`, and the returns fields are accepts_returns, return_deadline_in_days (positive integer) and return_policy URL. The feed tuple carries no delivery days, so delivery time reaches an agent only through markup such as Google's `deliveryTime`, which Google lists as required on `OfferShippingDetails`. Agents rank competing offers on landed cost and delivery date, both of which are numbers. A merchant that publishes shipping and returns only as prose on a /shipping page supplies no number, so it either loses the comparison or forces a headless-browser fallback. Disproof condition: agents consistently ranking offers correctly from prose-only shipping pages.

## Evidence

- **[openapi.agentic_checkout.yaml (spec version 2026-04-17)](https://raw.githubusercontent.com/agentic-commerce-protocol/agentic-commerce-protocol/main/spec/2026-04-17/openapi/openapi.agentic_checkout.yaml)** — Agentic Commerce Protocol (spec, URL verified 2026-08-20)
  - CheckoutSession carries nine REQUIRED fields and three enums.
  - Required fields: id, status, currency, line_items, totals, fulfillment_options, messages, links, capabilities.
  - `links[].type`, expanded to 8 values: terms_of_use, privacy_policy, return_policy, shipping_policy, contact_us, about_us, faq, support.
  - `status`, 11 values: incomplete, not_ready_for_payment, requires_escalation, authentication_required, ready_for_payment, pending_approval, complete_in_progress, completed, canceled, in_progress, expired.
  - `totals[].type`, 12 values: items_base_amount, items_discount, subtotal, discount, fulfillment, tax, fee, gift_wrap, tip, store_credit, total, amount_refunded. Message error codes extended with low_stock, quantity_exceeded, coupon_invalid, coupon_expired, minimum_not_met, maximum_exceeded, region_restricted, age_verification_required, approval_required, unsupported, not_found, conflict, rate_limited, expired, intervention_required. API-Version is YYYY-MM-DD, required on all requests. Response headers Idempotency-Key and Request-Id are required echoes.
- **[ACP Getting Started: Sellers](https://agenticcommerce.dev/docs/getting-started/sellers)** — Agentic Commerce Protocol (spec, URL verified 2026-08-20)
  - Seller obligations: implement the five HTTPS/JSON checkout endpoints; calculate all amounts (item prices, discounts, taxes, shipping); manage inventory and availability; process payments through their PSP; fulfil orders. Sellers must declare capabilities in every checkout response, including payment handlers (handler id, name, version, PSP reference, configuration) and optional extensions. Sellers must validate payment handler IDs against declared capabilities and manage state transitions to ready_for_payment.
- **[OpenAI Product Feed Specification](https://developers.openai.com/commerce/specs/file-upload/products)** — OpenAI (vendor-doc, URL verified 2026-12-24)
  - Nine required fields per row: item_id, title, description, url, brand, seller_name, image_url, availability, price. `target_countries` is also required. Titles and descriptions should "aim for at most 150 and 5,000 characters".
  - `availability` takes in_stock, out_of_stock, pre_order, backorder or unknown; an omitted or unrecognised value rejects the row.
  - Variants: one row per selection, with a distinct item_id, a shared group_id, listing_has_variations=true and a variant_dict of the selected options.
  - gtin and mpn are optional; a supplied gtin needs 8, 12, 13 or 14 digits and a valid check digit. A sale_price must be strictly below price.
  - Returns fields: accepts_returns, return_deadline_in_days, return_policy (URL). seller_privacy_policy and seller_tos are "Conditionally required for checkout".
  - The page no longer describes a Google-compatible profile, `identifier_exists` or `availability_date` (checked 2026-12-24).
- **[Return policy (MerchantReturnPolicy) structured data](https://developers.google.com/search/docs/appearance/structured-data/return-policy)** — Google (vendor-doc, URL verified 2026-08-20)
  - Attachable at Organization level (hasMerchantReturnPolicy) and at Offer level. Required: EITHER applicableCountry (ISO 3166-1 alpha-2, up to 50) + returnPolicyCategory, or merchantReturnLink. returnPolicyCategory enum: MerchantReturnFiniteReturnWindow, MerchantReturnNotPermitted, MerchantReturnUnlimitedWindow. merchantReturnDays (integer) becomes REQUIRED when category is MerchantReturnFiniteReturnWindow. Recommended: returnMethod (ReturnByMail/ReturnInStore/ReturnAtKiosk), returnFees (FreeReturn/ReturnShippingFees/ReturnFeesCustomerResponsibility), refundType (FullRefund/ExchangeRefund/StoreCreditRefund), returnShippingFeesAmount, itemDefectReturnLabelSource, returnPolicyCountry, restockingFee.
- **[schema.org OfferShippingDetails](https://schema.org/OfferShippingDetails)** — schema.org (spec, URL verified 2026-08-20)
  - Properties: deliveryTime (ShippingDeliveryTime — carries handlingTime and transitTime), shippingRate (MonetaryAmount or ShippingRateSettings), shippingDestination (DefinedRegion), shippingOrigin (DefinedRegion), doesNotShip (Boolean), hasShippingService (ShippingService), weight, height, width, depth, validForMemberTier. Note handlingTime/transitTime are nested under deliveryTime, not direct properties — an auditor must traverse offers.shippingDetails.deliveryTime.{handlingTime,transitTime}.
- **[Merchant listing (Product) structured data](https://developers.google.com/search/docs/appearance/structured-data/merchant-listing)** — Google (vendor-doc, URL verified 2026-08-20)
  - Required: name, image, offers; within offers price (or priceSpecification.price) and priceCurrency (3-letter ISO 4217). Recommended: gtin|gtin8|gtin12|gtin13|gtin14, mpn, sku, availability, priceValidUntil (ISO 8601), itemCondition, url, validFrom/validThrough, hasMerchantReturnPolicy, shippingDetails (OfferShippingDetails), aggregateRating, review, description, brand. Policies are recommended at Organization level.

## Example failure

A PDP carries hasMerchantReturnPolicy with only merchantReturnLink pointing at a prose /returns page, and shippingDetails with a shippingRate but no deliveryTime. An agent asked 'which of these three arrives before Friday and can I send it back' can answer for neither, so it recommends a competitor whose markup carries transitTime maxValue 2 and merchantReturnDays 60.

## Scoring

Tier per evidence policy: **scored** — grade A meets the A/B bar required for scored audits.

## Implementation deviations

- The audit reads product pages selected by the runner. It uses the first sampled product offer with published shipping or return policy markup. An offer-specific return policy takes precedence over an Organization or OnlineStore policy found on those product pages. It issues no sample fetches.
- A return policy can declare one country or an array of up to 50 country codes.
- Offers come from the merged `structuredData` (JSON-LD and microdata),
  through the shared `resolveProducts`.
- `unitCode` accepts `DAY` and `D`. Any other unit is treated as absent.
- The feed string uses `maxValue` for handling and transit days.
  `service_class` comes from the `OfferShippingDetails` `name`, defaulting to
  `standard`. `region` comes from `addressRegion` and stays empty when absent.
- The feed string in `found` still has six positions,
  `country:region:service_class:price:handling_days:transit_days`. The OpenAI
  feed spec now documents four and says "Handling-day and transit-day suffixes
  are not part of this supported tuple" (checked 2026-12-24). The string is
  display only; it sets no verdict.
- A `deliveryTime` that lacks either `handlingTime` or `transitTime` fails.
  Google's merchant listing documentation lists `deliveryTime` as required
  and both nested properties as recommended, so this is stricter than Google.
- A `merchantReturnLink`-only policy warns and never passes. Its other shape
  problems are not reported on top.
- `returnPolicyCategory` is accepted bare or as a schema.org URL. Only the last
  path segment is compared.

## Deferred

- `returnFees` and `returnMethod` are not scored. Both are recommended, not
  required.
