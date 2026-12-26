---
"@forkpoint/agent-lighthouse-core": major
---

Re-grade 25 audits against the sources their dossiers cite. Every source was fetched live on 2026-12-26. A grade is the strongest consumer path a source proves, so most moves are down. Verdicts do not change. Weights and tiers do, so overall and category scores move for most sites.

Graded C and moved from scored to informative. They no longer affect the score:

- `access-crawl-control/meta-external-fetcher` (A). Meta says its fetcher may ignore robots.txt, so the directive cannot carry a pass or a fail. The audit now carries an `unconsumed` notice.
- `access-crawl-control/sensitive-paths` (A). No source documents a cost to the site.
- `access-crawl-control/bot-content-delta-declared` (A). The only consumer source is about Googlebot and paywalls.
- `access-crawl-control/aipref-content-usage-declaration-validity` (B). No crawler documents reading `Content-Usage`. The no-training signal Anthropic honours is a robots.txt group from a separate draft.
- `machine-discovery/no-broken-ai-endpoints` (A).
- `machine-discovery/three-way-freshness-lag` (B). Nothing sources its seven-day window.
- `content-extraction/sequential-headings` (B).
- `content-extraction/content-depth` (B).
- `content-extraction/svg-bloat` (B).
- `content-extraction/hydration-payload-share` (A).
- `content-extraction/preamble-tax` (B).
- `agentic-commerce/acp-policy-link-surface` (A). OpenAI's checkout spec URL now redirects to a page that does not mention ACP.
- `operability-safety/form-error-messages` (A).
- `operability-safety/autocomplete` (A).
- `operability-safety/organization-identifier-registry-resolution` (B).
- `operability-safety/third-party-dom-write-blast-radius` (B).
- `operability-safety/reflected-parameter-injection-canary` (B).

Graded A to B. They stay scored, at weight 0.6 instead of 1.0:

- `machine-discovery/no-broken-links`
- `machine-discovery/in-content-links`
- `agent-interfaces/openapi-description-quality`
- `agentic-commerce/product-transaction-certainty`
- `operability-safety/aria-relationships`

Graded B to C, already informative, so their weight stays 0:

- `agent-interfaces/openapi-exists`
- `answer-readiness/last-modified-schema`
- `answer-readiness/publication-date`

Dossiers no longer cite sources unrelated to the audit, such as MCP and Playwright pages on text-chunking and consent audits. The sources those dossiers rely on are cited instead.
