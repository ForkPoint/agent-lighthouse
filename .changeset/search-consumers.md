---
"@forkpoint/agent-lighthouse-core": minor
---

Count documented search-engine consumers toward an audit's grade. A Google Search or Bing page that documents reading a signal now counts, the same as an AI vendor's page, because AI Overviews, AI Mode and Copilot draw on those indexes. The rule is written into `docs/evidence/policy.md`. Social link-preview crawlers alone still do not count, and a signal an engine retired or documents ignoring stays where it is.

Every grade C and D audit whose dossier cites a search engine was re-read under the rule. Two move from informative to scored, so overall and category scores move for sites they judge:

- `answer-readiness/unique-meta` moves from grade C (informative, weight 0) to grade A (scored, weight 1.0). Google asks for distinct `<title>` text on each page and builds title links from it. Two indexable pages that share a title and description now lower the Answer Readiness and overall score. Pages marked `noindex` for Google are no longer compared.
- `access-crawl-control/crawl-delay` moves from grade C (informative, weight 0) to grade B (scored, weight 0.6). Bing documents that Bingbot reads Crawl-delay and that crawling fewer pages may mean less content indexed, and recommends no value above 10. A Crawl-delay above 10 seconds in the wildcard, `bingbot` or `msnbot` group now lowers the score. A delay addressed only to other crawlers is no longer judged.

The other 58 audits hold their grades: no Google or Bing page documents reading the exact signal they test. Their dossiers now say so.
