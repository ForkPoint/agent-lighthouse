---
"@forkpoint/agent-lighthouse-core": patch
---

Read text sitemaps and RSS or Atom feeds declared as sitemaps. Google and the Sitemaps protocol accept both, but `machine-discovery/sitemap-exists` failed them as malformed. `machine-discovery/sitemap-lastmod` is now not applicable to a text sitemap, which cannot carry dates, and counts a feed's item dates. Audits that read sitemap URLs now see the URLs in these files, so some of their results can change too.
