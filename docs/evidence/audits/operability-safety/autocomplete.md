---
audit: operability-safety/autocomplete
category: operability-safety
source_file: packages/core/src/audits/operability-safety/autocomplete.ts
slug: autocomplete
evidence_grade: C
disposition: "keep — fix required"
reviewed: 2026-12-26
recommended_tier: informative
consumers:
  - Anthropic browser use form_input / find
  - Playwright MCP browser_fill_form
  - Chrome DevTools MCP
  - browser-use
  - Chrome/Firefox autofill and screen readers (accname consumers)
signals:
  - name: Autocomplete tokens read by agents
    grade: C
    domain: semantic-dom-a11y
  - name: Form labels and ARIA naming for agent form-filling
    grade: A
    domain: semantic-dom-a11y
sources:
  - anthropic-browser-use-tool
  - playwright-mcp-snapshots
  - playwright-mcp-repo
  - w3c-accname
  - w3c-html-aam
  - browser-use-clickable-elements
  - machine-readable-ads-paper
  - web-almanac-2025-accessibility
  - openai-computer-use-guide
  - gemini-computer-use-docs
  - anthropic-cu-tool
  - whatwg-autofill
  - 1password-compatible-website-design
  - 1password-claude
---

# Form fields use valid autocomplete tokens (`7.15`)

> operability-safety · source `autocomplete.ts` · review verdict **fix** · evidence grade **C** · tier **informative** (weight 0) · disposition: **keep — fix required**

## What it checks

Form-filling agents map fields to known data (name, email, address, payment) via autocomplete tokens. Invalid tokens break that mapping.

## Evidence

### Signal: Autocomplete tokens read by agents — grade C (semantic-dom-a11y)

**Mechanism:** An agent, or the password manager acting for it, maps a field to a stored value by its `autocomplete` token. An invalid token breaks that mapping, so the field is filled by guesswork or not at all.

**Grade: C** — the tokens are a ratified WHATWG standard, and browsers and password managers use them for people. No cited agent tool documents reading the token itself; agents match fields by accessible name, the signal below. The only agent-adjacent consumer is a password manager on credential fields. 1Password says the attributes "make it easier for 1Password to identify your fields", and 1Password for Claude fills "usernames, passwords, and one-time passwords from Login items"; "Other item types and passkeys aren't yet supported." That credential path is graded B in `form-autofill-token-coverage`, which scores it. This audit judges every token on every field, most of them name, address and payment fields that no agent documents filling. For that population the mechanism is plausible but unproven.

**Evidence:**

- WHATWG HTML defines the autofill field names and opens: "User agents sometimes have features for helping users fill forms in" — https://html.spec.whatwg.org/multipage/form-control-infrastructure.html#autofill (verified 2026-10-17)
- 1Password: "Use the appropriate `autocomplete` attributes on fields. These attributes make it easier for 1Password to identify your fields." — https://www.1password.dev/web/compatible-website-design/ (verified 2026-12-26)
- 1Password for Claude "currently supports filling usernames, passwords, and one-time passwords from Login items"; "Other item types and passkeys aren't yet supported." — https://support.1password.com/1password-claude/ (verified 2026-12-26)

**Counter-evidence:** Browser autofill for people does read these tokens, so a valid token helps human users. A browser agent that triggers the browser's own autofill could inherit that benefit, but no vendor documents doing so for profile, address or payment data.

### Signal: Form labels and ARIA naming for agent form-filling — grade A (semantic-dom-a11y)

**Mechanism:** Agents choose which field to fill by matching the user's intent against the accessible name of a control in the accessibility tree, then write to that control by reference. An input whose name comes from a properly associated <label for>, aria-label or aria-labelledby appears as, for example, textbox "Email address". An input with only a visual placeholder, or an adjacent unassociated div, appears unnamed. Natural-language lookup then fails, and the agent either skips the field or writes the right value into the wrong control.

**Signal grade: A** (not this audit's grade, see How it scores) — The whole chain is first-party documented. Anthropic's `find` locates "elements matching a natural-language description such as 'search field' or 'add to cart button'" and returns refs. `form_input` then sets a value by that ref. The accessible name is literally the lookup key, so a control named only by a placeholder is not addressable by intent. A named vendor, a named tool and a stated mechanism is grade A. It scopes to programmatic agents: pixel-based ones (OpenAI computer use, Gemini Computer Use, Anthropic desktop computer use) fill forms from visual layout and need no programmatic label at all. The `autocomplete` attribute itself is a step weaker than the name: no cited agent tool reads it, so the audit treats it as a second identifier for a field whose accessible name is what an agent actually matches on.

**Evidence:** The full chain is first-party documented. Anthropic's find will 'Search for elements matching a natural-language description such as "search field" or "add to cart button"', and returns refs in the same tagged format as read_page. form_input then 'Set a form element's value directly' by that ref. The accessible name is literally the lookup key [anthropic-browser-use-tool]. Playwright MCP's snapshot contents are documented to include 'form elements (textboxes, checkboxes with accessible names)'. browser_fill_form and browser_type take a target that is a snapshot ref or a unique element selector [playwright-mcp-snapshots, playwright-mcp-repo]. accname, a W3C Recommendation, fixes the precedence: aria-labelledby over aria-label over the native <label>, alt or title [w3c-accname]. HTML-AAM confirms that 'label: provides accessible naming for form controls' [w3c-html-aam]. browser-use keys on the textbox, combobox, checkbox and searchbox roles, plus the a11y properties 'focusable, editable, settable' [browser-use-clickable-elements]. Behavioural corroboration: across 300+ trials, agents engaged only where 'semantic button overlays or off-screen text labels are present' and ignored purely visual affordances [machine-readable-ads-paper].

**Counter-evidence:** Pixel-based agents (OpenAI computer use, Gemini Computer Use, Anthropic desktop computer use) fill forms from visual layout and do not require programmatic labels at all [openai-computer-use-guide, gemini-computer-use-docs, anthropic-cu-tool]. Adoption data shows agents already cope with widespread absence. Only about 35% of mobile inputs get their accessible name from a <label> [web-almanac-2025-accessibility], yet agentic form-filling demonstrably works across the live web. Placeholder text, nearby text and CSS position all provide fallback signal, and Anthropic's find is explicitly a fuzzy natural-language matcher rather than an exact accessible-name lookup. No public benchmark isolates label presence against form-fill success rate, so the effect size is undocumented even though the mechanism is airtight. Score presence of an accessible name from any accname-recognised source, not the literal <label for> element.

## Review history

- 2026-12-26: grade A moved to C, tier scored to informative. The A was borrowed from the accessible-name signal, and the dossier already said no cited agent tool reads the `autocomplete` attribute. The credential path through password managers is graded B and scored by `form-autofill-token-coverage`; profile, address and payment tokens have no agent consumer (`profile-autofill-token-coverage`, grade C). Added a signal of its own and three records already in `sources.json`. Verdicts are unchanged; they no longer move the score.
