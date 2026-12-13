---
"@forkpoint/agent-lighthouse-core": minor
"@forkpoint/agent-lighthouse-report": minor
"@forkpoint/agent-lighthouse": minor
"@forkpoint/agent-lighthouse-website": patch
---

Add compact and portable scan reports via `toPortableReport`, `hydratePortableReport`, and the CLI `--output portable` format.

- Save the complete report as standard gzip-compressed JSON (`.json.gz`), preserving recorded scores, audit metadata and findings.
- Validate the report and enforce compressed and expanded size limits when reading it.
- Open gzip reports locally in the website's report inspector.
