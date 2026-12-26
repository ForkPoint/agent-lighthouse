---
audit: operability-safety/aria-relationships
category: operability-safety
source_file: packages/core/src/audits/operability-safety/aria-relationships.ts
slug: aria-relationships
evidence_grade: B
disposition: "keep — fix required"
reviewed: 2026-12-26
recommended_tier: scored
consumers:
  - Anthropic browser use form_input / find
  - Playwright MCP browser_fill_form
  - Chrome DevTools MCP
  - browser-use
  - Chrome/Firefox autofill and screen readers (accname consumers)
signals:
  - name: Widget state and structure in the agent's accessibility snapshot
    grade: B
    domain: semantic-dom-a11y
  - name: Form labels and ARIA naming for agent form-filling
    grade: A
    domain: semantic-dom-a11y
sources:
  - anthropic-browser-use-tool
  - playwright-mcp-snapshots
  - playwright-mcp-repo
  - playwright-aria-snapshots
  - w3c-accname
  - w3c-html-aam
  - browser-use-clickable-elements
  - machine-readable-ads-paper
  - web-almanac-2025-accessibility
  - openai-computer-use-guide
  - gemini-computer-use-docs
  - anthropic-cu-tool
public_extra:
  - Browser view
---

# Complete ARIA relationships (`7.13`)

> operability-safety · source `aria-relationships.ts` · review verdict **fix** · evidence grade **B** · disposition: **keep — fix required**

## What it checks

Composite widgets (menus, listboxes, tabs, grids) require specific child/parent roles and attributes. Missing pieces break the structure agents traverse.

## Evidence

### Signal: Widget state and structure in the agent's accessibility snapshot — grade B (semantic-dom-a11y)

**Mechanism:** An agent reads a widget's role, state and children from an accessibility snapshot. A `checkbox` without `aria-checked`, a `combobox` without `aria-expanded` or a `heading` without `aria-level` shows no state, so the agent cannot tell what the control is set to. A `listbox` without `option` children, or an `option` outside a `listbox`, breaks the nesting the snapshot shows.

**Grade: B** — half of the chain is documented. Playwright's ARIA snapshot, which Playwright MCP gives the model, surfaces exactly the states `aria-required-attr` demands: "Commonly used ARIA attributes, like `checked`, `disabled`, `expanded`, `invalid`, `level`, `pressed`, `required`, and `selected`". A widget missing a required state attribute therefore reaches the agent without it. The other half is not documented: no source shows an agent misreading a widget because a required child or parent role is missing. The audit fails on any of the three rules, so the grade cannot be A. The accessible-name signal below proves that agents read the tree; it does not cover these rules.

**Evidence:**

- Playwright ARIA snapshots "provide a YAML representation of the accessibility tree of a page", one node per element in the form `- role "name" [attribute=value]`, with checked, disabled, expanded, invalid, level, pressed, required and selected as the surfaced attributes — https://playwright.dev/docs/aria-snapshots (verified 2026-12-26)
- Playwright MCP "enables LLMs to interact with web pages through structured accessibility snapshots", and its snapshot shows children nested under parents, as `list` above `listitem` — https://github.com/microsoft/playwright-mcp and https://playwright.dev/mcp/snapshots (both verified 2026-12-26)

**Counter-evidence:** browser-use keys on individual roles such as `option`, `row` and `gridcell`, whatever their parent, so a missing required parent does not hide the control from it [browser-use-clickable-elements]. No benchmark measures agent failure on incomplete composite widgets.

### Signal: Form labels and ARIA naming for agent form-filling — grade A (semantic-dom-a11y)

**Mechanism:** Agents choose which field to fill by matching the user's intent against the accessible name of a control in the accessibility tree, then write to that control by reference. An input whose name comes from a properly associated <label for>, aria-label or aria-labelledby appears as, for example, textbox "Email address". An input with only a visual placeholder, or an adjacent unassociated div, appears unnamed. Natural-language lookup then fails, and the agent either skips the field or writes the right value into the wrong control.

**Signal grade: A** (not this audit's grade, see How it scores) — The whole chain is first-party documented. Anthropic's `find` locates "elements matching a natural-language description such as 'search field' or 'add to cart button'" and returns refs. `form_input` then sets a value by that ref. The accessible name is literally the lookup key, so a control named only by a placeholder is not addressable by intent. A named vendor, a named tool and a stated mechanism is grade A. It scopes to programmatic agents: pixel-based ones (OpenAI computer use, Gemini Computer Use, Anthropic desktop computer use) fill forms from visual layout and need no programmatic label at all.

**Evidence:** The full chain is first-party documented. Anthropic's find will 'Search for elements matching a natural-language description such as "search field" or "add to cart button"', and returns refs in the same tagged format as read_page. form_input then 'Set a form element's value directly' by that ref. The accessible name is literally the lookup key [anthropic-browser-use-tool]. Playwright MCP's snapshot contents are documented to include 'form elements (textboxes, checkboxes with accessible names)'. browser_fill_form and browser_type take a target that is a snapshot ref or a unique element selector [playwright-mcp-snapshots, playwright-mcp-repo]. accname, a W3C Recommendation, fixes the precedence: aria-labelledby over aria-label over the native <label>, alt or title [w3c-accname]. HTML-AAM confirms that 'label: provides accessible naming for form controls' [w3c-html-aam]. browser-use keys on the textbox, combobox, checkbox and searchbox roles, plus the a11y properties 'focusable, editable, settable' [browser-use-clickable-elements]. Behavioural corroboration: across 300+ trials, agents engaged only where 'semantic button overlays or off-screen text labels are present' and ignored purely visual affordances [machine-readable-ads-paper].

**Counter-evidence:** Pixel-based agents (OpenAI computer use, Gemini Computer Use, Anthropic desktop computer use) fill forms from visual layout and do not require programmatic labels at all [openai-computer-use-guide, gemini-computer-use-docs, anthropic-cu-tool]. Adoption data shows agents already cope with widespread absence. Only about 35% of mobile inputs get their accessible name from a <label> [web-almanac-2025-accessibility], yet agentic form-filling demonstrably works across the live web. Placeholder text, nearby text and CSS position all provide fallback signal, and Anthropic's find is explicitly a fuzzy natural-language matcher rather than an exact accessible-name lookup. No public benchmark isolates label presence against form-fill success rate, so the effect size is undocumented even though the mechanism is airtight. Score presence of an accessible name from any accname-recognised source, not the literal <label for> element.

## Browser view

Anthropic's `read_page` returns "the page's accessibility tree as text with each element tagged with a reference such as [ref_2]" (verified 2026-10-20). A role such as `listbox` or `combobox` needs its required children, parent or attributes before the tree exposes a usable control. Without them the agent reads a widget with no options or no state. A supplied browser snapshot is the rendered DOM those tools read, so the browser view runs this audit on it.

The browser view runs on each complete, unredacted, non-loading capture that carries readable text and whose accessibility rule pass completed. The pass runs the audit's rules over the capture HTML with page scripts off and no resource loading. A pass with no results records missing evidence instead of a verdict. The finding is informative with weight 0. It does not prove HTTP delivery, computed appearance, a complete accessibility tree, live form state, or action success. A truncated, redacted or still-loading capture records missing evidence. Existing implementation limits still apply.

The review appears in [Browser-rendered snapshot assessment](../../../architecture/browser-snapshots.md#supported-audit-inventory). The eligibility record lives in `packages/core/src/snapshot-eligibility.ts`. The crawler grade, tier and weight stay unchanged.

## Review history

- 2026-12-26: grade A moved to B. The A was borrowed from the accessible-name signal, which says nothing about required states or child and parent roles. Playwright documents surfacing the states `aria-required-attr` checks (`checked`, `expanded`, `level`, `pressed`, `selected`); no source documents agents depending on `aria-required-children` or `aria-required-parent`. Added a signal of its own and the `playwright-aria-snapshots` record. Tier stays scored; weight moves from 1.0 to 0.6.
