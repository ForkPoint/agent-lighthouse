---
"@forkpoint/agent-lighthouse-core": patch
---

`agentic-commerce/cart-handoff-reachability` no longer reports that a store has no cart when robots.txt disallows the cart path, which the scanner then never requests. The result is not applicable. A Salesforce Commerce Cloud store that kept an old Magento asset URL is no longer identified as Magento.
