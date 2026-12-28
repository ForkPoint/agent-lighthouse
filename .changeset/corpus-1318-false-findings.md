---
"@forkpoint/agent-lighthouse-core": patch
---

Remove three false findings a live scan exposed.

- `answer-readiness/site-wide-passage-uniqueness-ratio` no longer calls pages near-duplicates because they share a footer or a sidebar list. Article extraction can return only that shared block on a listing page. When differently named pages share a block that is under half of each page, they are now compared on their main content. Scores of affected sites rise.
- `agentic-commerce/acp-policy-link-surface` no longer reports a policy link as a missing page when a bot challenge answered in its place. The link counts as not assessed.
- `operability-safety/agent-ua-content-divergence-diff` no longer fails one crawler on a page that alternates between two JSON-LD copies, once another crawler is seen getting both.
