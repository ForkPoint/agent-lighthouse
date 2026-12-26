---
audit: machine-discovery/agent-commerce-feed-parity
category: machine-discovery
source_file: packages/core/src/audits/machine-discovery/agent-commerce-feed-parity.ts
slug: agent-commerce-feed-parity
evidence_grade: C
tier: informative
disposition: "new in v2 — graduated from proposal 2026-08-22"
reviewed: 2026-12-24
graduated: 2026-08-22
sources:
  - openai-feed-spec-confirm
  - openai-commerce-index
  - google-merchant-spec
  - google-auto-item-updates
---

# Product landing-page feed fields

## What it checks

Reads selected product and offer fields on up to six sitemap pages. The result identifies page fields that were missing or had a format issue and compares structured and readable product prices when there is a comparable price.

## Why it matters

Merchants can use these observations to investigate their landing pages and reconcile the values with their own feed. Google Merchant Center can use landing-page data for automatic updates to covered fields. OpenAI documents separate fields for submitted product data.

## Evidence

- Google Merchant Center uses website data to update submitted price, sale price, availability and condition. Its product data specification requires price and availability to agree with the landing page. [Automatic item updates](https://support.google.com/merchants/answer/3246284?hl=en) (verified 2026-12-26) and [Product data specification](https://support.google.com/merchants/answer/7052112).
- OpenAI specifies nine basic fields plus `target_countries` for submitted product discovery data; the page no longer names `store_country` (checked 2026-12-24). Ads and checkout have separate requirements. JPEG and PNG are examples of direct image URLs. [OpenAI Product Feed Spec](https://developers.openai.com/commerce/specs/feed/) (verified 2026-12-15).

**Grade C.** These sources document submitted feed fields and Google's updates for specific landing-page values. No documented consumer uses this set of page observations as a feed or as a test of submitted feed conformance.

The search-consumer policy does not change this. Google's automations use "the structured data markup and other sources of product data the crawlers find on your website" to update a submitted feed "on Shopping ads and free listings" ([Automatic item updates](https://support.google.com/merchants/answer/3246284?hl=en), verified 2026-12-26). That consumer compares the page with the merchant's own feed. This scan cannot see the feed, and no Google page documents a use for the page-field set reported here.

## Limits

The scan observes landing pages. Submitted rows, seller names in those rows, country targeting, store country and eligibility remain unverified. A seller or country signal on the page serves as a page observation only. The scan omits a price comparison when it lacks a readable price in the declared currency or an unambiguous structured price.

## How it scores

Informative with zero weight. A warning identifies an observed page-field issue. A pass means the checks that could be evaluated found no issues. The result reports the number of comparable and unavailable price comparisons and includes field codes for missing, invalid and mismatched observations.

## Example finding

A sampled product page lacks a named offer seller and displays its price only after JavaScript runs. The report notes the seller field is absent from the markup and the price comparison was unavailable. The merchant's submitted seller name and price remain unverified.

## Implementation deviations

- The shared sitemap gatherer supplies a deterministic sample of up to six URLs. A subpath scan uses entries under its own site root.
- The result discloses sampled pages that could not be read, including blocked requests, server errors and requests without an HTTP response. Other sampled pages can still supply field observations.
- Newly fetched pages and cached pages use the same structured-data formats, including JSON-LD, Microdata and RDFa.
- The item ID observation checks presence and the documented character cap. Stability across requests is unverified.
- Price parsing supports decimal commas and decimal points. The comparison uses readable text in the product region and accepts price tokens for the structured currency. A range or fallback variant price is still reported as a page field.
- Image URLs are checked for absolute HTTPS syntax. Image bytes and format are unverified.
- A named seller reference can resolve to a node in the page graph.
- A country signal has the shape of an alpha-2 code. Shipping destinations and offer regions can supply a signal.
- The checkout offer field mapping audit examines one scanned page. This audit reports observations across the sitemap sample.
- **Two caps follow neither source.** The item_id cap is 100 characters;
  Google's product data specification sets 50 for `id`, and OpenAI's feed
  spec sets none. The brand cap of 70 is Google's; OpenAI's spec sets none.
  OpenAI's 5,000-character description figure is a recommendation ("aim for
  at most"), Google's is a limit.
- **The GTIN check is looser than Google's.** Google also rejects restricted
  prefixes (02, 04, 2) and coupon prefixes (98–99); this audit checks length
  and check digit only.

## Deferred

- Country names are not mapped to alpha-2 codes.
- Sitemap pages loaded for this audit are not rendered. JavaScript-only variant controls and prices may be unavailable.

## Review history

- 2026-12-26: re-reviewed under the policy change that counts documented Google Search and Bing consumers toward a grade (`docs/evidence/policy.md`, "Search engines count as consumers"). Grade C holds. Google Merchant Center reads landing-page structured data to update a submitted feed (https://support.google.com/merchants/answer/3246284?hl=en, now redirecting to answer 12157888, verified 2026-12-26), but the check cannot see the feed, so it does not test what that consumer does. The 13.0.0 reason for C was not search-only.
