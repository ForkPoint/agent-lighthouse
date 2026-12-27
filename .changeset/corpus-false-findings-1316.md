---
"@forkpoint/agent-lighthouse-core": patch
---

Five false findings from a large live scan are gone.

- `machine-discovery/root-text-file-resolution-integrity`: a bot challenge, or a redirect status with no target, no longer counts as the site's answer for a missing file or for robots.txt.
- `machine-discovery/sitemap-lastmod-verifiability`: a date without a time is future-dated only when that day has begun in no time zone.
- `operability-safety/unicode-covert-channel-scan`: a closing bidi control with nothing to close no longer fails, and an unclosed one can no longer be offset by a stray closer.
- `operability-safety/agent-ua-content-divergence-diff`: a JSON-LD difference is no longer blamed on AI crawlers when the control User-Agent got the same JSON-LD.
- `agentic-commerce/agent-ua-commerce-parity`: terms and privacy links on another company's domain are no longer probed.
