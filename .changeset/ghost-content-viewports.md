---
"@forkpoint/agent-lighthouse-core": minor
---

`content-extraction/css-hidden-ghost-content` no longer counts responsive content as hidden. The audit now resolves `display` at six reference widths, from 375 to 1920 pixels, with `!important`, cascade layers, selector specificity and source order, and evaluates width media queries. Text a media query shows at any of those widths is something a human reads, so it no longer counts. Examples are Bootstrap's `d-none d-md-block` and Tailwind's `hidden 2xl:block`. Mobile-only content still counts when it repeats text that desktop already shows, such as a second copy of the navigation, and each hidden text is counted once. An inline `display` now beats a stylesheet rule. Sites built on responsive utility classes see fewer findings.

The shared stylesheet scanner now reads rules inside `@layer` blocks, and no longer folds an `@import`, `@charset` or `@layer` statement into the next rule's selector. That changes what `css-hidden-ghost-content`, `operability-safety/invisible-instruction-scan`, `operability-safety/ghost-clickable-element-ratio`, `operability-safety/hover-only-content-and-navigation` and `operability-safety/stateful-control-introspectability` read on sites that use them. The exported `CssRule` type gains an optional `atRules` field listing every enclosing at-rule.
