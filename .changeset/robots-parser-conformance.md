---
"@forkpoint/agent-lighthouse-core": patch
---

Read robots.txt the way RFC 9309 and Google document. Some sites' results can move because the old reading allowed paths that the file blocks. No audit id, grade or weight changes.

- Wildcards count toward a rule's length, so `Disallow: /*.htm` beats `Allow: /page` for `/page.htm`.
- A rule path with accented or lower-case percent-encoded characters now matches the URL it names.
- `Crawl-delay`, `Content-Signal` and unknown lines no longer end a list of `User-agent` lines, so the rules below bind every agent in the list. Parsers differ here, so when a block on `/` rests only on this reading, the audits warn and name the cause instead of failing.
- `User-agent: GPTBot 1.0` is read as GPTBot.
- `access-crawl-control/no-blanket-block` warns when robots.txt answers a server error on two reads. It used to be not applicable.
- `machine-discovery/sitemap-exists` is not applicable when the only declared sitemap is on another host. It used to report that the site has none.
- `machine-discovery/ai-crawler-surface-reachability` is not applicable when robots.txt answers a server error. It used to pass.
- `machine-discovery/three-way-freshness-lag` no longer counts a feed declared as a sitemap as the sitemap.
