---
"@forkpoint/agent-lighthouse-core": patch
---

User-Agent parity probes send the current strings. The browser baseline now sends Chrome/159, the current Stable channel, instead of Chrome/155. PerplexityBot and Perplexity-User probes send the strings Perplexity now documents, `Mozilla/5.0 (compatible; PerplexityBot/1.0; +https://perplexity.ai/perplexitybot)` and the matching Perplexity-User form, and the registry points at Perplexity's current IP lists on perplexity.ai. A site whose firewall matches only the old strings may get a different verdict.
