---
"@forkpoint/agent-lighthouse-core": patch
---

Correct false findings that a 684-site run exposed. No grade, tier or weight changes. Some scores move because these verdicts were wrong before.

A request the scan never sent is no longer a finding. After a site answers HTTP 403, 429 or repeated 503, the scan stops sending requests to it. These audits read the missing answer as a defect, and now report not applicable or leave the item out:

- `agentic-commerce/cart-handoff-reachability` reported that the store has no cart. A timeout or a connection error is now unassessed too.
- `access-crawl-control/ai-crawler-edge-parity` reported that the edge treats the crawler differently.
- `agent-interfaces/mcp-version-downgrade` and `agent-interfaces/openapi-servers` reported "HTTP 0". `agent-interfaces/mcp-origin-validation-cors` passed without an answer.
- `agent-interfaces/mcp-endpoint`, `agent-interfaces/mcp-modern-era-reachability`, `agent-interfaces/ai-catalog-urls` and `machine-discovery/no-broken-ai-endpoints` counted it as unreachable or broken.
- `agent-interfaces/mcp-oauth-discovery-chain`, `machine-discovery/feed-entry-identity-and-canonical-integrity`, `access-crawl-control/rsl-licensing-terms-conformance`, `machine-discovery/websub-hub-advertisement` and `operability-safety/change-password-url` reported the unread document as missing, broken or unreachable.

Detection fixes:

- `operability-safety/native-control-substitution` no longer counts navigation menus, image carousels, quantity steppers, link lists, product cards or classes such as `selected` as replaced form controls.
- `operability-safety/duplicate-id` fails a text reference only when it provably reads the wrong duplicate.
- `content-extraction/css-hidden-ghost-content` warns instead of failing when hidden text is over 1,000 tokens but at most 15% of the page text.
- `machine-discovery/no-broken-links` and `machine-discovery/no-broken-ai-endpoints` no longer call a 401, 403 or 429 to the scanner a broken link.
