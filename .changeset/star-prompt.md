---
"@forkpoint/agent-lighthouse": patch
"@forkpoint/agent-lighthouse-report": patch
---

After an interactive terminal report, the CLI prints one line on stderr asking for a GitHub star. It stays silent in CI, when output is not a terminal, and with `--silent` or `--progress-json`; `AGENT_LIGHTHOUSE_NO_STAR=1` turns it off. The HTML report footer links to the repository to star it.
