---
audit: agentic-commerce/product-transaction-certainty
category: agentic-commerce
source_file: packages/core/src/audits/agentic-commerce/product-transaction-certainty.ts
slug: product-transaction-certainty
evidence_grade: A
disposition: "keep — fix required"
reviewed: 2026-12-24
sources:
  - google-merchant-listing
  - google-auto-item-updates
  - google-product-snippet
  - openai-feed-spec-confirm
  - agentic-commerce-protocol
  - google-merchant-spec
  - openai-commerce-index
  - google-ai-features-trust
  - google-product-variants
---

# product-transaction-certainty (`3.24`)

> agentic-commerce · source `product-transaction-certainty.ts` · review verdict **fix** · evidence grade **A** · disposition: **keep — fix required**

## What it checks

AI shopping assistants need more than a product name and price to make an authoritative recommendation. Before they commit a user to a purchase, they must know whether the item is in stock, how long the quoted price is valid, and what the return policy is. A Product schema that only carries name and price forces agents to guess at availability, quote potentially stale prices, and stay silent on returns — all of which erode transactional certainty in agentic commerce flows. Complete your Offer with availability, priceValidUntil, and a valid price + priceCurrency pair, and attach hasMerchantReturnPolicy to the Product or Offer.

## Limits

The audit checks data on declared offers attached to Product markup. If a Product declares no offer, the offer-schema audit owns the finding and transactional certainty has no data to assess.

## Evidence

_No dedicated evidence signal was researched for this audit in the 2026-08-20 pass. Its tier assignment falls to the taxonomy design; unproven mechanisms default to informative per the [evidence policy](../../policy.md)._

## Evidence (2026-08-21)

**Mechanism claim:** Google's merchant-listing structured-data spec names all four measured Offer properties — `price` with `priceCurrency`, `availability`, `priceValidUntil` and `hasMerchantReturnPolicy` — as properties its extractors read from the page. Google also acts on them: price and availability are pulled into Merchant Center by automatic item updates, and a `priceValidUntil` date in the past suppresses the product snippet. An Offer missing them therefore yields a listing whose stock state, price validity and return terms cannot be machine-read.

**Grade: A** — every property in the measured bundle has documented consumer behavior from a named vendor pipeline, with `price`/`priceCurrency` required and the other three documented as read.

**Evidence:**

- Merchant listing structured data requires Product `name`, `image` and `offers`, and on the Offer, `price` (or `priceSpecification.price`) and `priceCurrency`. It recommends and parses three more: `availability`, `priceValidUntil` ("The date and time after which the price will no longer be available") and `hasMerchantReturnPolicy` ("Nested information about the return policies associated with an `Offer`") — https://developers.google.com/search/docs/appearance/structured-data/merchant-listing (verified 2026-08-21)
- Automatic item updates read the markup off the page: "We automatically read the structured data markup and other product data sources on your online store using our advanced data extractors and directly pull product data from your HTML into Merchant Center." The fields covered are price, sale price, `availability` and `itemCondition` — https://support.google.com/merchants/answer/12157888 (verified 2026-08-21)
- Google acts on `priceValidUntil`: "Your product snippet may not display if the `priceValidUntil` property indicates a past date" — https://developers.google.com/search/docs/appearance/structured-data/product-snippet (verified 2026-08-21)
- The same transactional fields are what an agent checkout surface stores: OpenAI's product feed spec makes `price` (amount and currency, such as `79.99 USD`) and `availability` required. `return_policy` is optional; `seller_privacy_policy` and `seller_tos` are "Conditionally required for checkout" — https://developers.openai.com/commerce/specs/file-upload/products (verified 2026-12-24)
- Agentic Commerce Protocol, "developed by Stripe and OpenAI" as an open standard for agent-initiated checkout, is the emerging transaction path these fields feed — https://www.agenticcommerce.dev/ (verified 2026-08-21)
- Merchant Center price guidance requires the page's structured data to agree with the displayed and checkout price — https://support.google.com/merchants/answer/7052112 (verified 2026-08-21)

**Counter-evidence:** The documented behavior around `priceValidUntil` argues against requiring it. Google treats it as optional, and _suppresses_ the snippet once the date passes, so an unmaintained date is worse than none. The audit's 4/4 pass gate therefore pushes merchants toward a field that can cost them the very listing it is supposed to secure (https://developers.google.com/search/docs/appearance/structured-data/product-snippet). `hasMerchantReturnPolicy` is a merchant-listing property, not a universal Product property, and Google prefers organization-level return policies over per-offer ones (https://developers.google.com/search/docs/appearance/structured-data/merchant-listing). No AI-assistant vendor documents reading this bundle from page markup. OpenAI ingests price, availability and return policy through a submitted feed: "If you sell retail products, submit a merchant feed so ChatGPT can use your catalog for product discovery" (https://developers.openai.com/commerce, verified 2026-12-24). Google states: "Structured data isn't required for generative AI search, and there's no special schema.org markup you need to add" (https://developers.google.com/search/docs/fundamentals/ai-optimization-guide, verified 2026-12-24). The four-signal "transactional certainty" composite is this project's construct; the evidence supports the individual properties, not the bundle as a threshold.

## Implementation deviations

- Products come from the shared `resolveProducts` in
  `packages/core/src/product-schema.ts`. Each `ProductGroup` variant is read
  with the group's shared properties beneath its own. A `ProductGroup` with no
  variants is read as the product.
- Offers are read from `offers` only. A Product that uses the singular
  `offer` key has no attached Offer and returns not applicable.
- `hasMerchantReturnPolicy` counts only on the Product or its Offer. A policy
  on the Organization or OnlineStore, which Google prefers, does not count.
- The product with the most signals decides the verdict. Four signals pass,
  two or three warn, one or none fail.
