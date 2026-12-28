---
"@forkpoint/agent-lighthouse-core": patch
---

Read compressed responses, and stop blaming crawlers for JSON-LD that changes by itself.

- A server that compresses a page without being asked is now read correctly. The scanner took the compressed bytes for text, so every check that reads such a page judged noise. Gzip, deflate, Brotli and Zstandard are decoded, up to the same size limit as before.
- `operability-safety/agent-ua-content-divergence-diff` asks again before it reports a JSON-LD difference. A session id in the markup or a cache refresh between two requests no longer fails. A list picked at random on each request fails less often, but still can. A difference that holds, and any instruction-shaped text shown only to a crawler, still fails. Only on a page where a difference was seen, this costs up to one extra request per crawler plus two.
