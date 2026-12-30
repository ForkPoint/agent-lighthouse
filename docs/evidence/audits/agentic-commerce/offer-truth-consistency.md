---
audit: agentic-commerce/offer-truth-consistency
category: agentic-commerce
source_file: packages/core/src/audits/agentic-commerce/offer-truth-consistency.ts
slug: offer-truth-consistency
evidence_grade: B
tier: scored
disposition: "new in v2 — graduated from proposal 2026-08-23"
reviewed: 2026-12-29
graduated: 2026-08-23
sources:
  - acp-openapi-checkout
  - openai-feed-spec-confirm
  - acp-sellers
  - google-merchant-listing
---

# Offer Truth Consistency

> Shipped in v2. Evidence grade **B** · scored tier · unique · implementation: `multi-page`

## What it checks

Hunts for internal contradictions between what a page's structured data claims and what the page actually says about price and stock — the class of defect that makes an agent quote a price it cannot honour.

## Claimed mechanism (falsifiable)

Falsifiable claim. The agent quotes from indexed structured data or the feed, while the ACP checkout session recomputes authoritative amounts seller-side. ACP defines dedicated message codes `invalid`, `out_of_stock` and `low_stock` for exactly this divergence. Totals are recomputed by the seller before status can reach ready_for_payment. A page whose markup says InStock at 49.00 while its DOM says Sold out at 59.00 therefore produces a quote-to-checkout mismatch, which surfaces to the buyer as a price change or a failed purchase. Disproof condition: contradictory pages transacting without a mismatch message.

## Evidence

- **[openapi.agentic_checkout.yaml (spec version 2026-04-17)](https://raw.githubusercontent.com/agentic-commerce-protocol/agentic-commerce-protocol/main/spec/2026-04-17/openapi/openapi.agentic_checkout.yaml)** — Agentic Commerce Protocol (spec, URL verified 2026-08-20)
  - CheckoutSession carries nine REQUIRED fields and three enums.
  - Required fields: id, status, currency, line_items, totals, fulfillment_options, messages, links, capabilities.
  - `links[].type`, expanded to 8 values: terms_of_use, privacy_policy, return_policy, shipping_policy, contact_us, about_us, faq, support.
  - `status`, 11 values: incomplete, not_ready_for_payment, requires_escalation, authentication_required, ready_for_payment, pending_approval, complete_in_progress, completed, canceled, in_progress, expired.
  - `totals[].type`, 12 values: items_base_amount, items_discount, subtotal, discount, fulfillment, tax, fee, gift_wrap, tip, store_credit, total, amount_refunded. Message error codes extended with low_stock, quantity_exceeded, coupon_invalid, coupon_expired, minimum_not_met, maximum_exceeded, region_restricted, age_verification_required, approval_required, unsupported, not_found, conflict, rate_limited, expired, intervention_required. API-Version is YYYY-MM-DD, required on all requests. Response headers Idempotency-Key and Request-Id are required echoes.
- **[OpenAI Product Feed Specification](https://developers.openai.com/commerce/specs/file-upload/products)** — OpenAI (vendor-doc, URL verified 2026-12-24)
  - Nine required fields per row: item_id, title, description, url, brand, seller_name, image_url, availability, price. `target_countries` is also required. Titles and descriptions should "aim for at most 150 and 5,000 characters".
  - `availability` takes in_stock, out_of_stock, pre_order, backorder or unknown; an omitted or unrecognised value rejects the row.
  - Variants: one row per selection, with a distinct item_id, a shared group_id, listing_has_variations=true and a variant_dict of the selected options.
  - gtin and mpn are optional; a supplied gtin needs 8, 12, 13 or 14 digits and a valid check digit. A sale_price must be strictly below price.
  - Returns fields: accepts_returns, return_deadline_in_days, return_policy (URL). seller_privacy_policy and seller_tos are "Conditionally required for checkout".
  - The page no longer describes a Google-compatible profile, `identifier_exists` or `availability_date` (checked 2026-12-24).
- **[ACP Getting Started: Sellers](https://agenticcommerce.dev/docs/getting-started/sellers)** — Agentic Commerce Protocol (spec, URL verified 2026-08-20)
  - Seller obligations: implement the five HTTPS/JSON checkout endpoints; calculate all amounts (item prices, discounts, taxes, shipping); manage inventory and availability; process payments through their PSP; fulfil orders. Sellers must declare capabilities in every checkout response, including payment handlers (handler id, name, version, PSP reference, configuration) and optional extensions. Sellers must validate payment handler IDs against declared capabilities and manage state transitions to ready_for_payment.
- **[Merchant listing (Product) structured data](https://developers.google.com/search/docs/appearance/structured-data/merchant-listing)** — Google (vendor-doc, URL verified 2026-08-20)
  - Required: name, image, offers; within offers price (or priceSpecification.price) and priceCurrency (3-letter ISO 4217). Recommended: gtin|gtin8|gtin12|gtin13|gtin14, mpn, sku, availability, priceValidUntil (ISO 8601), itemCondition, url, validFrom/validThrough, hasMerchantReturnPolicy, shippingDetails (OfferShippingDetails), aggregateRating, review, description, brand. Policies are recommended at Organization level.

## Example failure

A seasonal item sells out. The storefront template flips the button to a disabled 'Sold out' state but the JSON-LD block is cached and still emits availability: https://schema.org/InStock with priceValidUntil 2025-12-31. ChatGPT recommends it as available at last year's price; the checkout session returns a message with code out_of_stock and the buyer abandons.

## Scoring

Tier per evidence policy: **scored** — grade B meets the A/B bar required for scored audits.

## Implementation deviations

- Four more cases no longer count as contradictions (2026-12-29). A
  struck-through amount of zero is an empty compare-at field, not a former
  price. The `price__badge-sold-out` badge of Shopify themes counts only inside a
  `price--sold-out` block, because the stylesheet hides it elsewhere. When the
  offers of a page differ in stock, neither "in stock" nor "sold out" on the
  page contradicts them, since the markup does not say which variant is shown.
  "Sold out" inside a condition ("in the event an item is no longer available")
  is not a statement about this item.
- A product URL that redirects to a homepage, a category page or an article is
  not judged as a product page (2026-12-29). The scan uses the type it detects
  on the landing page.
- Stock text the shop does not show cannot contradict the markup (2026-12-29). A block whose own classes hide it (`hide`, `hidden`, `is-hidden`, `d-none`, `display-none`) is skipped, unless another class shows it again at some width or state. Customer reviews are skipped too. Such text can still agree with the markup. Other stylesheet rules are not applied.
- This audit absorbed the `offer-dom-price-parity` proposal. Its record is in
  [`../../merged/agentic-commerce/offer-dom-price-parity.md`](../../merged/agentic-commerce/offer-dom-price-parity.md).
  It added the unmachine-readable class, the JS-only warning, struck-through
  prices as an acceptable non-match, and the any-candidate match rule.
- Sub-rules are independent. The first failure is reported.
  `details.contradictions` counts them all, and `details.failures` lists up
  to eight.
- Markup saying InStock fails when the product region says sold out, or when
  its add-to-cart control is disabled. Markup saying OutOfStock fails only
  when the region says "in stock" or "available now". A disabled buy button
  stays on many sold-out templates.
- Storefront templates ship the text of every stock state and show one with a
  stylesheet the scanner does not apply. A stock contradiction is therefore
  reported only when nothing in the region agrees with the markup: no enabled
  buy control and no opposite statement. Hidden elements, scripts, dialogs,
  questions ("Size sold out?"), restock forms, labels on one option and text about
  pickup, delivery or gift wrap are not statements. A disabled buy button is not counted when the region offers a
  size, colour or other choice, because many buttons wait for that choice. A
  sold-out page that keeps an enabled buy button is missed.
- A price divergence needs a live amount in an element marked as a price. An
  amount in other text can be a shipping threshold. The declared price may be
  any live amount in the region, also one split over elements. A struck-through
  amount does not match: markup that still declares the former price is stale.
  In rendered text a dot before exactly three digits groups thousands, except
  in currencies with three decimals.
- `priceSpecification.price` and an AggregateOffer range count as declared
  prices, and a price outside the range fails. List, strikethrough and member entries
  in `priceSpecification` are skipped. Offers of an app or a membership are not
  read when the page describes another product.
- A `priceValidUntil` with no time is valid through that day in every time
  zone.
- No prominence heuristic. A match against any non-struck price in the
  product region is enough. Font size is not knowable from raw HTML.
- No headless tier. A page with neither a rendered nor a declared price takes
  the JS-only warning. A page with no rendered price skips the price
  comparison.
- Currency comparison is symbol-based. A rendered `$` clears USD, CAD, AUD and
  MXN alike, and the other dollar and peso currencies in the symbol table. A
  code missing from the table is not judged on a shared symbol (`$`, `£`, `¥`,
  `kr`).
- Sale inversion compares the lowest live price to the highest struck-through
  price in the page, not to a `listPrice` field.
- At most 3 product pages. The audit sends no request.
- Several offers inside one Product node are its variants, unless two of them
  give one SKU different prices or availability. Two nodes for one `url` or
  `@id` conflict when they share no offer and do not name different SKUs. An
  AggregateOffer is a price range and is not compared. When SKUs do not
  decide, nodes that state a different gtin, mpn, name, colour, size, material or
  pattern are different items (2026-12-29). A name that contains the other is the
  same item with a brand or shop suffix. Variant nodes that share a URL and state
  none of these can still be reported.

## Deferred

- Duplicate conflicts are keyed on `url` or `@id`. Two Offers with different
  prices for the same `sku` under different URLs are not reported.
- Rendered-price extraction on JavaScript-built pages needs a headless tier
  the scanner does not have.
