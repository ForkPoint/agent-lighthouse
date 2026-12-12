---
"@forkpoint/agent-lighthouse-core": patch
---

Correct extraction determinism verdicts when the density extractor falls back to the body on pages with inline scripts or other chrome. Report when an extractor produced no comparable words, and decline to score agreement when all outputs lack words.
