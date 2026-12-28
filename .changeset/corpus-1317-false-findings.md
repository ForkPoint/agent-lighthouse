---
"@forkpoint/agent-lighthouse-core": patch
---

Remove four false findings a live scan exposed.

- A bot challenge served with HTTP 200 on an inner page is no longer graded as the site's content. The page counts as unread. Before, it could fail checks such as duplicate titles and a missing `lang` attribute.
- `operability-safety/agent-ua-content-divergence-diff` no longer reports an error answer, such as a gateway's 503 page, as different content for a crawler. The status is listed in the result. Instruction-shaped text in such an answer still fails.
- `agentic-commerce/offer-truth-consistency` no longer reports several offers inside one product, such as its sizes, as conflicting descriptions. Entries that name different SKUs, spell one price or availability in two ways, or give a price range are not conflicts either. Two entries for one item that share no offer, and one SKU offered at two prices, still fail.
- `machine-discovery/sitemap-lastmod` is not applicable when at least half of the sitemap files gave no usable answer and the rest has too few dates. Before, one small file could decide the verdict for the whole sitemap. A missing or malformed child sitemap does not change the verdict.
