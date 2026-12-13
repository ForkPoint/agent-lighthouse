---
"@forkpoint/agent-lighthouse-core": patch
---

Skip the blanket crawler block check when robots.txt cannot be assessed. A failed read no longer produces a warning to create a file. Findings now describe access to the root for crawlers using the wildcard group.
