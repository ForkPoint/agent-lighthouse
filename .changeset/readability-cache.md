---
"@forkpoint/agent-lighthouse-core": patch
---

Scans run Readability once per page instead of once per audit. Six audits extract each sampled page with JSDOM and Readability, and the costliest of them now reuse the first result. On the contract fixture the six audits drop from 11.3 s to 4.7 s together. The cache holds at most 64 documents and about 64 MB, oldest first.
