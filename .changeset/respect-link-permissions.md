---
"@forkpoint/agent-lighthouse-core": minor
---

Check robots.txt permissions before probing sampled internal links and following their redirects. Excluded links count as incomplete coverage. Fetcher callers can supply an optional `allowRedirect` predicate to restrict each redirect target.
