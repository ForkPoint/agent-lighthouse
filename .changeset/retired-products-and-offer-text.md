---
"@forkpoint/agent-lighthouse-core": patch
---

Remove six kinds of false finding. No audit id, grade or weight changes.

- A declared product page that redirects to a homepage, a category page or an article is no longer judged as a product page. A declared category or article page that redirects to a homepage is no longer judged by its declared type either. The scan uses the type it detects on the landing page, and `pageAttempts` reports it as `detected`.
- `agentic-commerce/offer-truth-consistency` no longer reads an empty compare-at price of zero as a former price.
- It ignores the sold-out badge that Shopify themes hide in the price block of an available product.
- It no longer compares one stock text with variants that differ in stock.
- It no longer reads a condition such as "in the event an item is no longer available" as a statement that the item is sold out.
- `access-crawl-control/sensitive-paths` is not applicable when robots.txt could not be read. It used to report that the site serves none.
