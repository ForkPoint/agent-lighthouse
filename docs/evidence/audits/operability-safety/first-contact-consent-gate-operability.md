---
audit: operability-safety/first-contact-consent-gate-operability
category: operability-safety
source_file: packages/core/src/audits/operability-safety/first-contact-consent-gate-operability.ts
slug: first-contact-consent-gate-operability
evidence_grade: C
tier: informative
disposition: "new in v2 — graduated from proposal 2026-08-23"
reviewed: 2026-12-26
graduated: 2026-08-23
sources:
  - playwright-mcp-repo
  - playwright-actionability
  - w3c-aria-12-hidden
---

# First-Contact Consent Gate Operability

> Shipped in v2. Evidence grade **C** · informative tier · unique · implementation: `static-fetch`

## What it checks

Evaluates the cold-session interstitial an agent meets before any task work. Does primary content exist in the DOM behind the consent layer? Do the accept and reject controls have accessible names, and do they live in the main document rather than a cross-origin iframe? And does the layer trap the agent, through inert or aria-hidden on main content?

## Claimed mechanism (falsifiable)

Plausible-convention claim: an agent arriving with no cookies must spend its first actions dismissing a consent layer before any task step. Three properties determine whether it can. (1) The layer may be rendered inside a cross-origin third-party iframe. DOM-text extractors that read only the top document then return the underlying page text, while the screenshot shows a blocker. The agent's two modalities disagree, and it acts on stale content. (2) If the accept/reject controls are unroled or unnamed divs, they are unaddressable in the snapshot for the same reason as the Ghost-Clickable check. (3) Main content may be set inert or aria-hidden while the layer is open. Every subsequent snapshot is then empty until the layer is dismissed. WAI-ARIA 1.2 states that an element is hidden from the accessibility API when it or an ancestor has `aria-hidden="true"`. WebVoyager names pop-up windows among the things real sites throw at agents. Test: load with a clean profile and diff the snapshot against a post-consent load.

## Evidence

- **[Playwright MCP server](https://github.com/microsoft/playwright-mcp)** — Microsoft (repo, URL verified 2026-12-24)
  - Default mode is 'Playwright's accessibility tree, not pixel-based input'; browser_snapshot returns interactive elements with roles and accessible names, and every action tool takes a 'target' = 'exact target element reference from the page snapshot'. Coordinate clicking exists only behind the optional --caps=vision flag. Therefore an element absent from the a11y snapshot is literally unaddressable by the default toolchain.
- **[Playwright: Auto-waiting / Actionability checks](https://playwright.dev/docs/actionability)** — Microsoft (vendor-doc, URL verified 2026-12-26)
  - Before `click`, Playwright requires the element to be Visible, Stable, Enabled, Not Inert, and to Receive Events, "as in not obscured by other elements". It "checks whether some other element (usually an overlay) will instead capture the click".
  - "Inert elements cannot be focused, clicked or otherwise interacted with." An element is inert if it carries `inert` or sits inside an element that does.
- **[WAI-ARIA 1.2 — aria-hidden](https://www.w3.org/TR/wai-aria-1.2/#aria-hidden)** — W3C (spec, W3C Recommendation 06 June 2023, URL verified 2026-12-26)
  - `aria-hidden` "Indicates whether the element is exposed to an accessibility API." "An element is considered hidden if it, or any of its ancestors are not rendered or have their aria-hidden attribute value set to true."

**Counter-evidence:** These sources describe how a browser automation tool and the accessibility API treat overlays, `inert` and `aria-hidden` in general. None names a consent layer, and no agent vendor documents failing on one. The WebVoyager pop-up observation in the mechanism has no source here. The claim is a plausible convention, which is why the grade is C.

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

- **2026-12-26 (grade review):** grade C held. Playwright's actionability page documents that overlays and `inert` block a click, and WAI-ARIA 1.2 that `aria-hidden` removes content from the accessibility API, but no source documents an agent failing on a consent layer. Removed `mcp-spec-2026-07-28-streamable-http` and `mcp-security-best-practices-2026-07-28`, which say nothing about consent layers, with their Evidence entries. Added `w3c-aria-12-hidden` for the `aria-hidden` claim the mechanism made without a source.

## Deferred

- Headless verification of arms (c) and (d). The audit counts the controls the markup declares, not the actions a browser really takes.
- A layer inside a cross-origin iframe gets no action cost. Its controls cannot be read, which is itself the finding.
- Scroll-inside-iframe dismissal. It depends on layout, which needs rendering.
