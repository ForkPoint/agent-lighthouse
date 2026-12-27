---
"@forkpoint/agent-lighthouse-core": patch
---

`agent-ua-commerce-parity` no longer fails a site because robots.txt keeps shopping agents out of the cart. The rule is named in the message and not scored. A rule that covers a product page still fails.
