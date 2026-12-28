---
"@forkpoint/agent-lighthouse-core": patch
---

Remove false findings from three checks that fail on many sites. No id, grade or weight changes. Scores of affected sites rise.

- `agentic-commerce/offer-truth-consistency` no longer reads a size label, a restock form, a script or a hidden element as "sold out", and makes no stock claim when the page shows both states. A buy button that waits for a size is not a contradiction. "€ 1.299" is read as 1299, `$` is accepted for more dollar and peso currencies, and `priceSpecification` and price ranges count as declared prices. A shipping threshold is not taken for the product's price, and an offer stays valid through the last day it names.
- `answer-readiness/extractor-survival-recall` no longer counts the site menu, the site footer, dialogs, link lists or inline style code as facts of the page.
- `content-extraction/aside-element` no longer asks for `<aside>` on empty blocks, dialogs, or blocks named as part of the site header or footer.
