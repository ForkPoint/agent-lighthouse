---
"@forkpoint/agent-lighthouse-core": patch
---

- `machine-discovery/three-way-freshness-lag` now counts a sitemap URL as noindex when its robots meta writes `content` before `name`. It used to read such a page as indexable.
- `access-crawl-control/ai-content-declaration`: the sample now writes `Content-Usage: train-ai=n`, the AIPREF vocabulary key, instead of `ai-train=n`, the Content Signals key.
- `machine-discovery/rss-feed`: the guidance no longer names agents that no source documents as reading feeds.
