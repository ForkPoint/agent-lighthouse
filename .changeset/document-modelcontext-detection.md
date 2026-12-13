---
"@forkpoint/agent-lighthouse-core": patch
---

Recognize inline `document.modelContext` tool descriptors and the documented legacy `navigator.modelContext` forms. Parse JavaScript without executing it so comments, examples, nested properties and script data blocks cannot supply tool names. The audit remains experimental and non-scoring.
