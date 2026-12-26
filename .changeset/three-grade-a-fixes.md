---
"@forkpoint/agent-lighthouse-core": patch
---

Fix false findings in three grade-A audits. Their ids, grades and weights do not change.

- `machine-discovery/sitemap-exists`: a missing sitemap now fails at `high` priority instead of `critical`, because Google says a small, well-linked site may not need one. When every sitemap location answers a server error or no response, the audit is not applicable instead of reporting no sitemap. The failure text says a sitemap submitted only in Search Console or Bing Webmaster Tools is invisible to the scan.
- `answer-readiness/text-fragment-addressability`: an answer split across blocks is now addressed as a `start,end` range, which the spec allows, instead of failing. A repeated answer with no surrounding context passes, because the browser scrolls to the first match. Soft hyphens, zero-width characters and curly quotes no longer warn: Chromium's matcher handles all three. `Document-Policy: force-load-at-top` warns instead of failing. Text inside `<style>`, `<script>`, `<noscript>` and `<template>` is no longer taken as an answer span, so CSS-in-JS style tags no longer produce a false failure.
- `answer-readiness/core-open-graph`: the guidance names what Google Search reads (`og:title`, `og:site_name`, `og:image`) and no longer claims the tags carry into AI Overviews source cards.
