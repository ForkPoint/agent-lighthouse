---
audit: operability-safety/first-contact-consent-gate-operability
category: operability-safety
source_file: packages/core/src/audits/operability-safety/first-contact-consent-gate-operability.ts
slug: first-contact-consent-gate-operability
evidence_grade: C
tier: informative
disposition: "new in v2 — graduated from proposal 2026-08-23"
reviewed: 2026-12-24
graduated: 2026-08-23
sources:
  - mcp-spec-2026-07-28-streamable-http
  - mcp-security-best-practices-2026-07-28
  - playwright-mcp-repo
  - playwright-actionability
---

# First-Contact Consent Gate Operability

> Shipped in v2. Evidence grade **C** · informative tier · unique · implementation: `static-fetch`

## What it checks

Evaluates the cold-session interstitial an agent meets before any task work. Does primary content exist in the DOM behind the consent layer? Do the accept and reject controls have accessible names, and do they live in the main document rather than a cross-origin iframe? And does the layer trap the agent, through inert or aria-hidden on main content?

## Claimed mechanism (falsifiable)

Plausible-convention claim: an agent arriving with no cookies must spend its first actions dismissing a consent layer before any task step. Three properties determine whether it can. (1) The layer may be rendered inside a cross-origin third-party iframe. DOM-text extractors that read only the top document then return the underlying page text, while the screenshot shows a blocker. The agent's two modalities disagree, and it acts on stale content. (2) If the accept/reject controls are unroled or unnamed divs, they are unaddressable in the snapshot for the same reason as the Ghost-Clickable check. (3) Main content may be set inert or aria-hidden while the layer is open. Every subsequent snapshot is then empty until the layer is dismissed. axe's own guidance notes that aria-hidden removes the element and all children from the accessibility API. WebVoyager names pop-up windows among the things real sites throw at agents. Test: load with a clean profile and diff the snapshot against a post-consent load.

## Evidence

- **[MCP Specification 2026-07-28 — Streamable HTTP Transport](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http)** — Model Context Protocol (Anthropic / MCP Working Groups) (spec, URL verified 2026-08-20)
  - Revision 2026-07-28 removed the GET stream endpoint and protocol-level sessions (Mcp-Session-Id, Last-Event-ID). Server MUST expose one POST endpoint. Server MUST validate Origin; if Origin is present and invalid it MUST return 403 Forbidden. Every POST MUST carry MCP-Protocol-Version, Mcp-Method, and (for tools/call, resources/read, prompts/get) Mcp-Name headers; these are 'REQUIRED for compliance'. Header value MUST match the _meta body value or server MUST return 400 + JSON-RPC code -32020 HeaderMismatch. Unknown protocol version -> 400 + UnsupportedProtocolVersionError. Unknown method -> 404 + -32601. x-mcp-header constraints defined; clients MUST reject (exclude from tools/list) tools that violate them. Servers SHOULD send X-Accel-Buffering: no on SSE. GET/DELETE to endpoint SHOULD now return 405.
- **[MCP Security Best Practices (2026-07-28)](https://modelcontextprotocol.io/docs/2026-07-28/tutorials/security/security_best_practices.md)** — Model Context Protocol (spec, URL verified 2026-08-20)
  - Token passthrough: 'MCP servers MUST NOT accept any tokens that were not explicitly issued for the MCP server.' Scope minimization: 'Common Mistakes' list names publishing all possible scopes in scopes_supported and using wildcard/omnibus scopes (*, all, full-access). State handle hijacking replaces session hijacking now that MCP is stateless: servers MUST NOT treat possession of a state handle as authentication; SHOULD use non-deterministic handles bound server-side to the authenticated user. SSRF section: clients SHOULD require HTTPS for all OAuth-related URLs and block private/link-local ranges (169.254.0.0/16 etc.).
- **[Playwright MCP server](https://github.com/microsoft/playwright-mcp)** — Microsoft (repo, URL verified 2026-12-24)
  - Default mode is 'Playwright's accessibility tree, not pixel-based input'; browser_snapshot returns interactive elements with roles and accessible names, and every action tool takes a 'target' = 'exact target element reference from the page snapshot'. Coordinate clicking exists only behind the optional --caps=vision flag. Therefore an element absent from the a11y snapshot is literally unaddressable by the default toolchain.
- **[Playwright: Auto-waiting / Actionability checks](https://playwright.dev/docs/actionability)** — Microsoft (vendor-doc, URL verified 2026-12-24)
  - Before click/check/fill/selectOption, Playwright enforces actionability checks. The page now lists six, adding Not Inert to: Visible (non-empty bounding box, not visibility:hidden), Stable (same bounding box over 2 animation frames), Receives Events (element is the hit target at the action point — overlays cause failure), Enabled (not [disabled]/aria-disabled), Editable (not readonly/aria-readonly). Fill requires visible+enabled+editable. This is the exact gate every Playwright-based agent (Playwright-MCP, browser-use, most CUA harnesses) passes through, so each check is a directly testable site-side failure cause.

**Counter-evidence:** The two MCP sources above describe the MCP transport and MCP server security. Neither says anything about consent layers, iframes or accessibility snapshots, so they support no claim on this page. The axe `aria-hidden` guidance and the WebVoyager pop-up observation in the mechanism carry no source on this dossier. The claim rests on the Playwright pages alone.

## Example failure

A news site loads a Sourcepoint dialog in a cross-origin iframe and sets aria-hidden="true" on <main>. An agent reading page text via DOM extraction gets the article, because the text is in the DOM. But its accessibility snapshot is empty except for an unnamed iframe, so it cannot find any clickable element. Asked to click 'Reject all', it reports that no such control exists on the page.

## Scoring

Tier per evidence policy: **informative (weight 0)** — grade C does not meet the A/B bar required for scored audits.

## Implementation deviations

- No second fetch with a consent cookie is made. A scanner has no standing to fabricate a visitor's consent choice. Content presence is judged from the single response: a main landmark or article with at least 200 characters, or a JSON-LD main entity beside shorter text.
- The action cost is read from the controls in the top document. A refusal control costs one click, a "manage preferences" journey costs two. A layer in the top document with neither warns as having no refusal control, and `details.actionCost` is 0. No message claims a refusal costs 0 clicks.
- A detected platform whose layer is not in the served HTML is `notApplicable`. Its loader injects the banner after load, so there is no layer to measure. A layer is in the served HTML when an element or frame has an id or class matching a consent pattern.
- A consent platform is detected by a pattern match over script `src` and inline script bodies, `link` and `iframe` URLs, and element ids and classes. Body text is not read, so an article that names a platform is not gated. Only the first page with a detected platform is reported.
- A control belongs to the layer when its name, id, class or value, or an ancestor's id or class, matches a consent pattern such as `cookie-banner`, `consent` or `gdpr`.

## Review history

- **2026-12-26:** a platform loader with no layer markup in the served HTML
  is `notApplicable` instead of a pass that claimed "0 click(s)". A layer
  with no refusal control warns. Platform detection no longer reads body
  text.
- **2026-12-26 (review):** Review of the combined fix: a bare `consent` name marks the layer only on a container outside any form, so a newsletter consent checkbox is not a layer. A consent iframe found by its src or title counts as the layer, so the cross-origin case is reported.

## Deferred

- Headless verification of arms (c) and (d). The audit counts the controls the markup declares, not the actions a browser really takes.
- A layer inside a cross-origin iframe gets no action cost. Its controls cannot be read, which is itself the finding.
- Scroll-inside-iframe dismissal. It depends on layout, which needs rendering.
