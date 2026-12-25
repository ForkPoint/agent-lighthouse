---
"@forkpoint/agent-lighthouse-core": patch
---

Four audits no longer end in an audit error on hostile input. Each now returns a verdict.

- `access-crawl-control/sensitive-paths` reads a link with a malformed percent escape, such as `/%E0%A4/`, as its raw segment.
- `access-crawl-control/machine-actionable-402-paid-access` skips an RSL `<content url>` that is not a valid URL.
- `operability-safety/organization-identifier-registry-resolution` treats a null entry in a GLEIF answer as no record.
- `operability-safety/reflected-parameter-injection-canary` counts a probe response past the DOM work limits as unmeasured.
