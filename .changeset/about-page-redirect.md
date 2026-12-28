---
"@forkpoint/agent-lighthouse-core": patch
---

The about-page check follows redirects when it retries a path that did not answer the first time. A site whose bare domain redirects to `www` is no longer reported as having no about page after one timed-out request.
