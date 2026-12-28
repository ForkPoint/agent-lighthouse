---
"@forkpoint/agent-lighthouse-core": patch
---

`agentic-commerce/buyable-variant-resolution` no longer takes other controls for a choice of product variants. Country, delivery area, quantity, size chart, sort and page menu dropdowns, paid extras such as gift boxes and care plans, and the options of recommended products, cart lines and samples do not count. Such pages reported a missing variant that did not exist. A dropdown's translated prompt, such as "Seleziona taglia", is no longer counted as a variant.

`content-extraction/fake-headings` no longer flags bullets, reading times, eyebrows, counters and the subheading under a title, or bold words inside a line of text.
