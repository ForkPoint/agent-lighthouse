---
"@forkpoint/agent-lighthouse-core": patch
---

Remove false findings found in a 684-site run.

- When a bare domain redirects every path to the homepage of another host, the scan now reads `robots.txt`, the sitemap and the other root files from the host that serves the site. It read that homepage as each of those files before, and reported a malformed sitemap.
- `operability-safety/invisible-instruction-scan` and `operability-safety/aria-layer-injection-scan` no longer read shop text such as "we'll send you an email", "User: Sign In" or "we always recommend" as an instruction to an AI. A sentence in a hidden input no longer fails on its own.
- `content-extraction/css-hidden-ghost-content` ignores a rule that hides the whole page until a script loads.
- `agentic-commerce/cart-handoff-reachability` asks the host that runs the store for its cart, and does not judge a cart that rate limits the scanner.
- `access-crawl-control/web-bot-auth-request-tolerance` does not judge a rate-limited signed request.
- `agent-interfaces/ai-catalog-urls` and `machine-discovery/no-broken-ai-endpoints` count HTTP 406 as a live endpoint.
- `machine-discovery/sitemap-exists` does not call a bot wall a malformed sitemap.
- `content-extraction/markdown-alternate` does not take an HTML page with a preamble for a mistyped Markdown file.
- An old Shopify asset URL no longer identifies a Salesforce Commerce Cloud store as Shopify.
