---
audit: agentic-commerce/buyable-variant-resolution
category: agentic-commerce
source_file: packages/core/src/audits/agentic-commerce/buyable-variant-resolution.ts
slug: buyable-variant-resolution
evidence_grade: B
tier: scored
disposition: "new in v2 — graduated from proposal 2026-08-23"
reviewed: 2026-12-28
graduated: 2026-08-23
sources:
  - acp-openapi-feed
  - openai-feed-spec-confirm
  - google-product-variants
  - acp-openapi-checkout
---

# Buyable Variant Resolution

> Shipped in v2. Evidence grade **B** · scored tier · unique · implementation: `multi-page`

## What it checks

Detects PDPs that present variant selectors to humans but expose no per-variant purchasable identifier with its own price and availability — the single most common reason an agent cannot convert 'the blue one in medium' into a line item.

## Claimed mechanism (falsifiable)

Falsifiable claim: the ACP Feed API models catalogue variant-first — a Product REQUIRES id plus a variants[] array, and each Variant REQUIRES its own id and title and carries its own price and availability (both optional in the schema). The OpenAI feed spec mirrors this with group_id, listing_has_variations, variant_dict, size and color. Google's ProductGroup markup requires productGroupID and requires each variant Product to carry sku-or-gtin plus its own offers. A PDP that shows a size or colour selector, but publishes exactly one Offer — or an AggregateOffer with only lowPrice and highPrice — therefore gives the agent no addressable purchasable unit. The row is dropped at feed validation, or the checkout session returns a message with code `invalid` or `out_of_stock`. Disproof condition: an agent successfully completing a variant purchase from a PDP with no per-variant identifier anywhere in the response.

## Evidence

- **[openapi.feed.yaml (spec version 2026-04-17)](https://raw.githubusercontent.com/agentic-commerce-protocol/agentic-commerce-protocol/main/spec/2026-04-17/openapi/openapi.feed.yaml)** — Agentic Commerce Protocol (spec, URL verified 2026-08-20)
  - Merchant-hosted feed API (server https://merchant.example.com): POST /feeds, GET /feeds/{id}, GET /feeds/{id}/products, PATCH /feeds/{id}/products. Product object REQUIRES id and variants[] (array of Variant). Variant REQUIRES id and title; optional description, url, barcodes, price, list_price, unit_price, availability, categories, condition, variant_options, media, seller, marketplace. Critically, the model is variant-first: every sellable thing is a Variant with its own id, price and availability — a product without resolvable variants has no purchasable unit.
- **[OpenAI Product Feed Specification](https://developers.openai.com/commerce/specs/file-upload/products)** — OpenAI (vendor-doc, URL verified 2026-12-24)
  - Nine required fields per row: item_id, title, description, url, brand, seller_name, image_url, availability, price. `target_countries` is also required. Titles and descriptions should "aim for at most 150 and 5,000 characters".
  - `availability` takes in_stock, out_of_stock, pre_order, backorder or unknown; an omitted or unrecognised value rejects the row.
  - Variants: one row per selection, with a distinct item_id, a shared group_id, listing_has_variations=true and a variant_dict of the selected options.
  - gtin and mpn are optional; a supplied gtin needs 8, 12, 13 or 14 digits and a valid check digit. A sale_price must be strictly below price.
  - Returns fields: accepts_returns, return_deadline_in_days, return_policy (URL). seller_privacy_policy and seller_tos are "Conditionally required for checkout".
  - The page no longer describes a Google-compatible profile, `identifier_exists` or `availability_date` (checked 2026-12-24).
- **[Product variant (ProductGroup) structured data](https://developers.google.com/search/docs/appearance/structured-data/product-variants)** — Google (vendor-doc, URL verified 2026-08-20)
  - ProductGroup REQUIRED: name, productGroupID (parent SKU, must align with inProductGroupWithID on variants). RECOMMENDED: variesBy (schema.org URLs — color, size, suggestedAge, suggestedGender, material, pattern), hasVariant (nested variant Products, or variants point back with isVariantOf). Each variant Product must carry sku or gtin (unique per variant), offers (price + availability), and the color/size values matching variesBy.
- **[openapi.agentic_checkout.yaml (spec version 2026-04-17)](https://raw.githubusercontent.com/agentic-commerce-protocol/agentic-commerce-protocol/main/spec/2026-04-17/openapi/openapi.agentic_checkout.yaml)** — Agentic Commerce Protocol (spec, URL verified 2026-08-20)
  - CheckoutSession carries nine REQUIRED fields and three enums.
  - Required fields: id, status, currency, line_items, totals, fulfillment_options, messages, links, capabilities.
  - `links[].type`, expanded to 8 values: terms_of_use, privacy_policy, return_policy, shipping_policy, contact_us, about_us, faq, support.
  - `status`, 11 values: incomplete, not_ready_for_payment, requires_escalation, authentication_required, ready_for_payment, pending_approval, complete_in_progress, completed, canceled, in_progress, expired.
  - `totals[].type`, 12 values: items_base_amount, items_discount, subtotal, discount, fulfillment, tax, fee, gift_wrap, tip, store_credit, total, amount_refunded. Message error codes extended with low_stock, quantity_exceeded, coupon_invalid, coupon_expired, minimum_not_met, maximum_exceeded, region_restricted, age_verification_required, approval_required, unsupported, not_found, conflict, rate_limited, expired, intervention_required. API-Version is YYYY-MM-DD, required on all requests. Response headers Idempotency-Key and Request-Id are required echoes.

## Example failure

A clothing PDP offers 5 sizes x 3 colours via <select> menus. Its JSON-LD contains one Product with offers as an AggregateOffer lowPrice 49 highPrice 79. The agent can describe the product but cannot name a purchasable item_id or quote a price, so ChatGPT either omits it from a comparison or the checkout session comes back with code `invalid` on $.line_items[0].

## Scoring

Tier per evidence policy: **scored** — grade B meets the A/B bar required for scored audits.

## Implementation deviations

- 2026-12-28: a `<select>` counts only when its `name`, `id` or class says it
  chooses a variant. The `name` and `id` decide first. Pickers of country,
  delivery, quantity, size chart unit, sort order and page section do not
  count, and common styling classes such as `full-width` and `font-size-14`
  are ignored. `style`, `width` and `length` count only in a `name` or `id`,
  because in a class they describe layout. A Shopify `options[...]` name
  always counts.
- 2026-12-28: `options-select`, the class Salesforce storefronts give to paid
  extras (gift box, engraving, care plan, reorder interval), is not a variant
  choice by itself. A gift card amount built the same way is missed too.
- 2026-12-28: options inside a list of other products, the cart or a sample
  picker are not this product's variants. A list is recognised by a card class
  that repeats. Each data attribute value counts once, because a label and its
  input often share it.
- 2026-12-27: Shopify variants are counted on a page that runs Shopify theme scripts, also when its content keeps an old Demandware asset URL.
- No network calls. The audit does not fetch `/products/{handle}.js`. Shopify
  variants are counted from the inline `"variants"` array. WooCommerce
  variants are counted from `data-product_variations`. Other platforms are
  covered only by the `<select>` and data-attribute arms.
- The variant count is the single strongest signal, not a sum. A 5 × 3 size
  and colour matrix reports 5. The cardinality warning therefore fires only
  when the markup resolves fewer variants than the largest selector shows.
- At most 3 product pages are examined. The first failure is reported, and
  details carry up to 5 of each finding kind.
- A `ProductGroup` with problems outranks the offer-shape arms. The finding
  names the missing per-variant fields.
- `mpn` is accepted as a variant identifier beside `sku` and the `gtin`
  family.

## Deferred

- A size picker built only of buttons or radio inputs without one of the
  variant data attributes is not seen, on platforms without inline variant JSON.
- Variant URLs are not probed for reachability.
- A page that builds its selectors in JavaScript shows no variants in the raw
  HTML and is treated as single-variant.
- `variesBy` must be present, but its values are not cross-checked against
  the properties each variant carries.
- Feed-side validation is out of scope. The audit reads the page, not the
  feed.
