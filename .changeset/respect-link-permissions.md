---
"@forkpoint/agent-lighthouse-core": minor
---

Check robots.txt permissions before probing sampled internal links and following their redirects. Report excluded candidates separately. Only eligible links consume sample slots. Unresolved probes still count as incomplete coverage. Fetcher callers can supply an optional `allowRedirect` predicate to restrict each redirect target.
