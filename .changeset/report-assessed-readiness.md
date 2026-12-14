---
"@forkpoint/agent-lighthouse-core": minor
"@forkpoint/agent-lighthouse-report": patch
"@forkpoint/agent-lighthouse-website": patch
---

Show readiness dimensions without measurements as not assessed in HTML reports and generated summaries. Preserve measured zeroes, label partial results as sample only when the overall score is unavailable, and show the recorded reason in the website report viewer. Core exposes `readinessVitalsForDisplay` for consumers that need to distinguish unavailable dimensions from measured scores.
