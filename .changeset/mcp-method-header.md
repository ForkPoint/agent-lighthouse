---
"@forkpoint/agent-lighthouse-core": patch
---

Every MCP probe now sends the `Mcp-Method` header that the 2026-07-28 Streamable HTTP transport requires on each request. A server that enforces the header used to answer the probes with HTTP 400, and the MCP audits read that as an unusable or legacy endpoint, or as a server with no tools.
