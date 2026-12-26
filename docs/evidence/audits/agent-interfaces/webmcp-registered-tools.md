---
audit: agent-interfaces/webmcp-registered-tools
category: agent-interfaces
source_file: packages/core/src/audits/agent-interfaces/webmcp-registered-tools.ts
slug: webmcp-registered-tools
evidence_grade: B
disposition: "kept — manifest check replaced by runtime registered-tools detection 2026-08-22 (Plan 4, Task 16)"
reviewed: 2026-12-26
recommended_tier: scored
tier_rationale: "Recommended scored before the Plan 4 rewrite. Ships experimental: WebMCP is an origin-trial feature, and the rewrite left one signal whose consumer is still behind that trial (contradiction sweep Task 10, 2026-08-24)."
consumers:
  - browser agents that read tools a page registers (ChatGPT Desktop, Opera AI, Chrome extensions; Brave Leo announced, not yet shipped), per the WebMCP implementation-status page
signals:
  - name: webmcp-registered-tools-consumed
    grade: B
    domain: agent-action-surfaces
  - name: webmcp-well-known-manifest
    grade: D
    domain: agent-action-surfaces
sources:
  - webmcp-spec-no-nav
  - webmcp-legacy-navigator-draft
  - chrome-webmcp-imperative-api
  - webmcp-implementation-status
  - iana-well-known-uris
  - probe-zapier-webmcp-manifest
  - probe-cloudflare-mcp-json
  - freecodecamp-webmcp-zero-adoption
---

# webmcp-registered-tools (`5.20`)

> agent-interfaces · source `webmcp-registered-tools.ts` · evidence grade **B** · tier **experimental** (weight 0) · rewritten from an invented `/.well-known/webmcp` manifest check to inline registration observation — see below

## What it checks

Chrome's WebMCP API registers tools through `document.modelContext`. An earlier draft used `navigator.modelContext`. The scanner parses served inline JavaScript to find literal names in tool descriptors passed to those interfaces.

A literal name found in a supported inline call passes. A reference to either surface with no readable tool name warns. Without either kind of evidence, the audit is not applicable. The audit never fails.

The 24 December 2026 Community Group draft renames the surface to `window.toolManager`. The audit does not read it yet, so a page that follows only that draft reads as `na`.

The audit does not read a `/.well-known/webmcp` manifest. The WebMCP specification defines no manifest, so an earlier version's demand for one was dropped. The grade-D evidence below is the record of why.

## Evidence

### Signal: webmcp-registered-tools-consumed — grade B (agent-action-surfaces)

**Mechanism:** A page registers a tool with a name, a description and an input schema. A browser agent visiting the page reads the registered tools and calls one instead of driving the page's UI.

**Grade: B** — WebMCP is a draft Community Group report with several shipped or announced browser-agent consumers. The project's implementation-status page names them, and Chrome documents the API behind an origin trial. It is not A: the specification is "not a W3C Standard nor is it on the W3C Standards Track", the consumer list comes from the spec project rather than from each vendor, and Chrome has not shipped the API to stable. Google Lighthouse reports registered tools, but an auditor is not a consumer, so it does not carry the grade.

**Evidence:**

- The WebMCP draft, "Draft Community Group Report, 24 December 2026", defines `partial interface Window { [SecureContext] readonly attribute ToolManager toolManager; }` with `registerTool(ToolManagerTool tool, …)`, and cross-document discovery through `ToolSource`. It no longer defines `ModelContext` — https://webmachinelearning.github.io/webmcp/ (verified 2026-12-26)
- Chrome's imperative API guide still registers on the older name: "Use the `modelContext` interface to register tools", with `await document.modelContext.registerTool({` as its first example. WebMCP is in an origin trial "from Chrome 149" — https://developer.chrome.com/docs/ai/webmcp/imperative-api (verified 2026-12-26)
- The implementation-status page lists consumers: "WebMCP is supported in ChatGPT Desktop."; "WebMCP is supported in Opera AI (Opera One, Opera GX, and Opera Air) and Neon Chat (Opera Neon)."; Brave Leo support is announced "as of the Brave 1.102.2 release (expected on January 5, 2027)", after this review, so Brave is not counted as a current consumer; origin trials in Chrome 149 and Edge 150 — https://raw.githubusercontent.com/webmachinelearning/webmcp/main/implementation-status.md (verified 2026-12-26)
- The February 2026 draft shows the older `Navigator` surface, including `registerTool` and `provideContext` — https://github.com/webmachinelearning/webmcp/blob/41dd8292ac19db6a43ea58aefc8fcb4662742411/index.bs (verified 2026-12-13)

**Counter-evidence:** A May 2026 crawl of about 111,000 top websites found no WebMCP in production, and its author recorded zero external agent calls to tools shipped on two live sites. Firefox and Safari list no implementation. The API name moved twice in 2026, so a check written against one draft can miss a page written against the next.

### Signal: webmcp-well-known-manifest — grade D (agent-action-surfaces)

**Mechanism:** Publishing a manifest at /.well-known/webmcp (or /.well-known/webmcp.json) listing a site's WebMCP tools lets an agent discover those tools before navigating to the page.

**Evidence:** The idea is intuitively appealing — WebMCP tools are only visible after page load, so a pre-navigation index would help — and two real deployments were observed on 2026-08-20: one vendor serves a document at /.well-known/webmcp, and another's mcp.json points at a /.well-known/webmcp.json. So the practice is being invented in the wild.

**Counter-evidence:** There is no standard for it and every deployment is a different private schema. The WebMCP spec defines no manifest format at all — tools are registered imperatively in JavaScript, and the declarative HTML-form path in §4.3 was marked 'entirely a TODO' at the August review. `webmcp` is not in the IANA Well-Known URIs registry. One observed document self-identifies with a vendor-versioned `"spec"` value — a format of one — and its own description concedes the tools 'are not HTTP endpoints', so the manifest cannot be acted on remotely; an agent must still navigate to the page. The freeCodeCamp author shipped exactly this manifest on a live site and recorded zero agent calls five days later. Auditing for an undefined file with no schema and no consumer would generate advice no one can act on correctly.

## Implementation deviations

- The audit does not read `/.well-known/webmcp`. The manifest has no spec, and the path is not in the orchestrator's `rootFilePaths`.
- The grade-D manifest signal does not grade this mechanism; it was dropped with the manifest check.
- The B rests on the browser-agent consumers named in Evidence, not on Google Lighthouse, which only audits. The tier is `experimental` because this scanner has no JavaScript runtime.
- The parser recognizes direct calls, including the `window`, `globalThis` and `self` forms, optional chaining and literal bracket notation.
- Names come from the descriptor passed as the first argument of `registerTool` or from direct entries in the `tools` array passed to legacy `navigator.modelContext.provideContext`. Names are deduplicated across pages. Comments, strings containing sample code, nested properties and additional call arguments supply no names.
- Classic and module scripts are parsed without execution. JSON and other script data blocks are skipped. The parser reads up to 128 Ki UTF-16 code units per candidate script and up to 512 Ki per page. Scripts that do not parse supply no evidence.
- External scripts are not fetched. A tool registered from a bundle is invisible, so silence is `na`, not absence.
- A site whose only WebMCP markup is `<form toolname>` is `na`. `webmcp-declarative-forms` owns that path.
- The audit never fails.
- `provideContext` is read only on the legacy `navigator` surface. A `document.modelContext.provideContext` call counts as a reference and warns.
- A script that does not mention `modelContext` does not spend the per-page budget.

## Limits

The audit observes source syntax. It cannot confirm which branch runs, whether a name resolves to the browser's global, whether a descriptor is valid or whether a browser registers the tool. Aliased contexts and dynamic names may be invisible. External code and older API compatibility need browser verification.

## Deferred

- With a headless-browser gatherer, read the browser's supported `modelContext.getTools()` after load, collapse the `warn` and `na` branches, and re-examine the tier.
- Recognise the current draft's `window.toolManager.registerTool()` surface (re-checked 2026-12-26). Chrome's guide still documents `document.modelContext`, which the audit reads. Until then a site that follows only the live draft reads as `na`. Adding it is a minor change: a new surface detected.

## Review history

- 2026-12-26: grade B held, on a new basis. It rested on Google Lighthouse, an auditor with no source in the list. It now rests on the consumers the WebMCP implementation-status page names (ChatGPT Desktop, Opera AI; Brave Leo announced for a January 2027 release) and on Chrome's origin-trial API. The live draft renamed the surface to `window.toolManager`; Chrome's guide still uses `document.modelContext`, which is what the audit reads, so the verdicts stay and the rename is recorded under Deferred. Removed the soft-404 signal and its six sources (`apievangelist-api-catalog-adoption`, `rfc-9727`, `mcp-ext-server-card-discovery`, `probe-vercel-api-catalog`, `probe-vercel-ai-catalog`, `probe-zapier-api-catalog`): they concern api-catalog and AI Catalog paths, not WebMCP. Added `webmcp-implementation-status` and a new `chrome-webmcp-imperative-api` record. Scanned-site names dropped from the manifest signal.
