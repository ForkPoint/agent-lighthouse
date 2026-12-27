---
"@forkpoint/agent-lighthouse-core": patch
---

Findings that the scan could not prove are gone:

- `sitemap-exists` no longer reports a missing sitemap when the declared file answered with a refusal, a rate limit or an unfinished redirect.
- `root-text-file-resolution-integrity` no longer fails when a probe got a 405, 429 or 503.
- `cart-handoff-reachability` asks the site's own host before it reports a missing cart, when a linked store on another host answered and has none.
- `ucp-profile` and `a2a-agent-card` no longer fail when the site answers every `/.well-known/` path with the same text.
