---
"@forkpoint/agent-lighthouse-mcp": minor
"@forkpoint/agent-lighthouse": minor
"@forkpoint/agent-lighthouse-report": minor
"@forkpoint/agent-lighthouse-server": patch
"@forkpoint/agent-lighthouse-website": patch
---

Distinguish verdicts from total checks in the website report viewer. Add `formatUnscoredReasons` to explain unscored totals in the terminal, Markdown and HTML.

Add the optional `cli-version` Action input for repeatable CI scans. Add `assessedVitals` to the MCP scan response so agents can distinguish unavailable data from measured zero. Keep the existing numeric `vitals` field. Give task server users persistent input labels, status announcements and recovery guidance. Repair evidence links and clarify setup and rescan instructions.

Label fetch progress as attempts. Explain an empty HTML report instead of showing the filter message, and hide that message without relying on utility classes.
