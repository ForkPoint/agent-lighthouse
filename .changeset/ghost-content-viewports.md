---
"@forkpoint/agent-lighthouse-core": patch
---

`content-extraction/css-hidden-ghost-content` no longer counts responsive content as hidden. The audit now resolves `display` at a phone width and a desktop width, with `!important`, selector specificity and source order, and evaluates width media queries. Text a media query shows at either width is something a human reads, so it no longer counts, as with Bootstrap's `d-none d-md-block`. Mobile-only content still counts when it repeats text that desktop already shows, such as a second copy of the navigation. An inline `display` now beats a plain stylesheet rule. Sites built on responsive utility classes see fewer findings.
