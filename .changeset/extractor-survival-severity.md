---
"@forkpoint/agent-lighthouse-core": minor
---

`answer-readiness/extractor-survival-recall` judges Readability losses more fairly. A span Readability's clean-up removed from inside the article it kept is now named as such, with a fix that asks for prose, instead of being reported as outside the article. Structured-data strings the page's JSON-LD still carries are listed but no longer count toward recall. When only Readability loses facts and the aggressive extractor keeps at least 90%, the result is capped at a warning.
