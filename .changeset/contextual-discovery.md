---
"@forkpoint/agent-lighthouse-core": minor
---

Automatic homepage sampling can recognize product links outside the usual URL patterns. Existing pattern matches take priority, and the scanner still tries at most one candidate for each page type. A newly sampled page can change coverage and findings. Set `pages: []` in the scan configuration to disable automatic sampling.
