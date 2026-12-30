# Research notes — not audits

Tool surveys and closed proposal research. The tool surveys below are
**market facts, not site checks** from the 2026-08-20 research pass. Each one surveys what a third-party tool does or does not cover. The
answer is identical for every URL Agent Lighthouse scans, so none of them can
be an audit: an audit's output must be a verdict about the site in front of it.

They are kept because they are the competitive-coverage record behind the
audit roster — the evidence that a given signal is or is not already served by
existing tooling.

| Note                                                                                                                                 | Subject                                     |
| :----------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------ |
| [ai-visibility-monitors-otterly-ai-peec-ai-ahrefs-brand-radar.md](./ai-visibility-monitors-otterly-ai-peec-ai-ahrefs-brand-radar.md) | Otterly.ai, Peec.ai, Ahrefs Brand Radar     |
| [enterprise-seo-suites-semrush-conductor-seoclarity-log-based.md](./enterprise-seo-suites-semrush-conductor-seoclarity-log-based.md) | Semrush, Conductor, seoClarity              |
| [google-lighthouse-agentic-browsing-category-shipped-complete.md](./google-lighthouse-agentic-browsing-category-shipped-complete.md) | Google Lighthouse agentic-browsing category |
| [google-lighthouse-ard-schema-ai-catalog-json-audit-open-pr-1.md](./google-lighthouse-ard-schema-ai-catalog-json-audit-open-pr-1.md) | Lighthouse ARD / ai-catalog.json PR         |
| [open-source-agent-readiness-tooling-on-github-generators-not.md](./open-source-agent-readiness-tooling-on-github-generators-not.md) | Open-source agent-readiness generators      |
| [profound-agent-analytics-ai-visibility-passive-bot-telemetry.md](./profound-agent-analytics-ai-visibility-passive-bot-telemetry.md) | Profound agent analytics                    |

Archived 2026-08-22.

## robots.txt

- [Parser differences and text addressed to agents](./robots-txt-parsing-and-agent-text.md)
  — reviewed 2026-12-30. Lists four cases where the shared parser disagrees
  with RFC 9309 or Google, and why robots.txt comments get no audit.

## Proposal history

These records are complete. They are not implementation tasks.

- [2026-10-19 evidence review](./proposal-history/proposed-checks-evidence-review-2026-10-19.md) — the
  dated review of four proposals. Current requirements live in the
  [active proposal index](../proposals/README.md).
- [Question-Heading Answer Span Alignment](./proposal-history/question-heading-answer-span-alignment.md)
  — retired on 2026-10-19. Its unsupported thresholds must not become a new
  check. The proposal never shipped, so it is not a sunset audit.

- [ACP Endpoint Conformance Probe](./proposal-history/acp-endpoint-conformance-probe.md)
  — withdrawn on 2026-10-23 because it requires merchant credentials. The
  [withdrawal record](../sunset/agentic-commerce/acp-endpoint-conformance-probe.md)
  explains why it does not fit public-info-only scans.
