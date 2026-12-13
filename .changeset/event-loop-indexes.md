---
"@forkpoint/agent-lighthouse-core": patch
---

Index simple cursor-pointer classes once per page in the ghost-clickable and stateful-control audits. Preserve element-relative matching for complex selectors.

Use per-run ID and explicit-label indexes in accessibility checks. Preserve label order and selector behavior for unusual IDs. Rebuild indexes when a rule is rerun against an edited DOM.

Index explicit form labels in form extraction and form actionability. Keep the first label for the audit and reuse combined label text for repeated field IDs during extraction.
