---
audit: agentic-commerce/checkout-offer-field-mapping
category: agentic-commerce
source_file: packages/core/src/audits/agentic-commerce/checkout-offer-field-mapping.ts
slug: checkout-offer-field-mapping
evidence_grade: A
tier: informative
disposition: "informative"
reviewed: 2026-12-24
graduated: 2026-08-22
sources:
  - openai-feed-spec-confirm
  - google-merchant-listing
  - openai-commerce-index
  - openai-getstarted
  - google-product-variants
---

# Checkout offer field mapping

## What it checks

Maps fields from the first sampled page with Product markup to names and formats used in the OpenAI product feed schema. It identifies missing page values, ambiguous mappings, and values that need review before copying them into a feed.

## Claimed mechanism (falsifiable)

Merchants can use Product markup to populate some fields in a submitted product feed. Checking the sampled page exposes values that need review before reuse.

## Evidence

OpenAI defines feed fields and validation rules in its [Product Feed Specification](https://developers.openai.com/commerce/specs/file-upload/products) (verified 2026-12-15). Grade A reflects the documented submitted-feed format. Its guidance gives title and description length targets, a feed price combining the amount and currency, such as `79.99 USD`, an availability enumeration, and rules for a supplied GTIN.

## Limits

This check reads sampled Product markup. Submitted feed rows, seller name, targeting and eligibility are unverified. Image file type and reachability are unverified. The page address can supply the product URL if the markup omits it.

## How it scores

Informative with weight zero. Page markup can suggest a field mapping. Feed ingestion, acceptance and checkout depend on submitted data and merchant configuration.

## Example finding

A sampled Product has `offers.price` set to `"$1,299.00"`. The report flags that markup value because it cannot be mapped as a decimal. The Product markup can use `price: "1299.00"` and `priceCurrency: "USD"`. The corresponding OpenAI feed price can be `1299.00 USD`.

## Implementation deviations

- The catalog-wide sampling audit reports page field coverage separately.
- ProductGroup variants inherit shared fields through the common Product resolver.
- GTIN check digit calculation covers all four supported digit lengths.
- A title or description exceeding OpenAI's recommended length is a mapping advisory.
