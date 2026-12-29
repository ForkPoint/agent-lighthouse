---
"@forkpoint/agent-lighthouse-core": patch
---

Five kinds of false finding are removed. Ids, grades and weights stay the same; some sites' scores rise.

- `content-extraction/aside-element`: a promo block counts only beside an article; promo tiles on homepages, category pages and product pages are the page's own content, and names such as `no-sidebar` no longer count as a sidebar.
- `content-extraction/semantic-lists`: carousels, form rows, buttons, headings, inline words, countdowns, country pickers, header and footer blocks and page sections are no longer counted as lists without list markup.
- `agentic-commerce/offer-truth-consistency`: "sold out" text hidden by a utility class or written in a customer review no longer contradicts the markup. Variants that share a URL and state no SKU are no longer reported as a conflict when their name, colour, size or product number differs.
- `operability-safety/agent-ua-content-divergence-diff`: a page that picks its JSON-LD at random for every client is no longer reported as different for AI crawlers.
