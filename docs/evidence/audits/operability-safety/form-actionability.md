---
audit: operability-safety/form-actionability
category: operability-safety
source_file: packages/core/src/audits/operability-safety/form-actionability.ts
slug: form-actionability
evidence_grade: A
disposition: "merged 2026-08-22 (Plan 4, Task 8) — absorbs webmcp-input-quality (5.22)"
reviewed: 2026-12-24
sources:
  - anthropic-browser-use-tool
  - playwright-mcp-repo
  - w3c-accname-12
  - webmcp-declarative-explainer
public_extra:
  - Browser view
---

# form-actionability (`5.27`, `5.22`)

> operability-safety · source `form-actionability.ts` · merged form audit, absorbs webmcp-input-quality (5.22) · evidence grade **A** · tier **scored** (weight 1.0)

## What it checks

Autonomous agents fill forms by reading the DOM directly — they cannot see placeholders rendered visually or guess what a custom div-based widget expects. Fields without a native element, a name attribute, or an explicit label (label[for], wrapping label, aria-label, or aria-labelledby) force agents to guess, producing failed or incorrect submissions. Keep every fillable field a native input/select/textarea with a name and an explicit label.

Identity fields (email, phone, name, address) are also checked for a standard `autocomplete` token. That half is graded C below, so its findings are reported in the result and never count against the verdict.

## Evidence

_No dedicated evidence signal was researched for this audit in the 2026-08-20 pass. Its tier assignment falls to the taxonomy design; unproven mechanisms default to informative per the [evidence policy](../../policy.md)._

## Evidence (2026-08-21)

**Mechanism claim:** Agents that act on a page through its accessibility tree identify a field by its accessible name, computed from `<label>`, `aria-label` or `aria-labelledby`. A fillable control that is not a native form element, or that has no accessible name, cannot be reliably targeted or filled by such an agent.

**Grade: A** — two named agent stacks document that they perceive and act on pages via the accessibility tree, and the accessible name they consume is computed from exactly the label mechanisms this audit checks.

**Evidence:**

- Anthropic's browser use tool "works with the page both through its structure (the accessibility tree, elements, forms, and tabs) and through pixels (screenshots and viewport coordinates)", acting on controls via element references taken from the accessibility tree — https://platform.claude.com/docs/en/agents-and-tools/tool-use/browser-use-tool (verified 2026-08-21)
- Playwright MCP "enables LLMs to interact with web pages through structured accessibility snapshots, bypassing the need for screenshots or visually-tuned models", and "Uses Playwright's accessibility tree, not pixel-based input" — https://github.com/microsoft/playwright-mcp (verified 2026-08-21)
- The accessible name computation draws on host-language labelling (HTML `<label>`), `aria-label` and `aria-labelledby` — https://www.w3.org/TR/accname-1.2/ (verified 2026-08-21)
- Native form semantics are also what the emerging agent-facing form standard builds on: WebMCP's declarative API compiles `<form>` and its form-associated elements into a tool input schema, using the control's `name` attribute for each schema property — https://raw.githubusercontent.com/webmachinelearning/webmcp/main/declarative-api-explainer.md (verified 2026-08-21)

**Counter-evidence:** Two qualifications. First, the same Anthropic doc shows the agent also has screenshots and viewport coordinates, so a missing accessible name degrades reliability rather than making a field strictly unreachable. Second, the `autocomplete`-token half of this audit is weaker than the label half. The HTML Standard defines autofill detail tokens as a browser autofill feature (https://html.spec.whatwg.org/multipage/form-control-infrastructure.html, verified 2026-08-21), and no vendor doc found states that an AI agent reads `autocomplete` to decide what value to enter. That sub-check is a plausible convention (C) riding on an A-grade label mechanism. `placeholder` is correctly excluded here: it is not part of the accessible name computation (https://www.w3.org/TR/accname-1.2/, verified 2026-08-21).

## Implementation deviations

- Every fillable field needs a `name`. A plain form does not submit a nameless control, and WebMCP's declarative API uses `name` as the tool input property. A field in a `<form toolname=…>` reports the WebMCP reason.
- A `<form toolname=…>` is evaluated by the same rules as every other form.
- `placeholder` never counts as a label. It is not part of the accessible name computation.
- `label[for]` lookup is document-wide, as HTML permits. Each fixed-DOM pass indexes label associations by exact field ID. The audit reads the first label. Form extraction combines all matching label text once per field ID.
- The `autocomplete` half is a convention (C) riding on the A-grade label mechanism. No vendor documents an agent reading `autocomplete`, so it is reported and not scored. `form-autofill-token-coverage` scores tokens on its own evidence.
- `type` is not scored. It only skips non-data inputs.
- `toolautosubmit`, `tooldescription` and `toolparamdescription` are not evaluated.
- The verdict is the share of actionable fields across every form on every sampled page. At least 90% passes, at least 50% warns, and less fails. A field counts against the share when it fails any of the three A-graded checks: native element, `name`, label. A labelled identity field with no standard `autocomplete` stays actionable; the token finding is listed under "Autocomplete (not scored)" in the result.
- Only fields inside a `<form>` are counted. A `[role="textbox"]` or `[contenteditable="true"]` element in a form counts as a non-native field.
- An `autocomplete` value is accepted when its last token, after `section-*` and the shipping, billing, home, work, mobile, fax and pager qualifiers, is a standard purpose token. `off` and `on` are not purpose tokens, so they are reported on an identity field.

## Deferred

- Fields associated by the `form="id"` attribute are not collected.
- `IDENTITY_FIELDS` matches substrings, so `capacity` trips the `city` pattern and `company-name` is told to use `name` rather than `organization`.
- A dangling `aria-labelledby` reference is accepted on presence.
- A form-less SPA scan is a plain `notApplicable`.

## Review history

- **2026-12-26:** the verdict now rests on the A-graded half only. A labelled
  identity field with no standard `autocomplete` used to count as
  non-actionable, so a grade-A audit failed on its own C-graded convention.
  Token findings are still reported, marked "not scored".

## Browser view

Anthropic's `find` searches "for elements matching a natural-language description such as 'search field' or 'add to cart button'", and `form_input` will "Set a form element's value directly" on the element it returns (verified 2026-10-20). Playwright MCP's `browser_fill_form` will "Fill multiple form fields" by ref (verified 2026-10-20). A field without a native element or an explicit label is a node neither tool can match by purpose. A supplied browser snapshot is the rendered DOM those tools read, so the browser view runs this audit on it.

The browser view runs on each complete, unredacted, non-loading capture that carries readable text. It reads the parsed capture DOM only. The finding is informative with weight 0. It does not prove HTTP delivery, computed appearance, a complete accessibility tree, live form state, or action success. A truncated, redacted or still-loading capture records missing evidence. Existing implementation limits still apply.

The review appears in [Browser-rendered snapshot assessment](../../../architecture/browser-snapshots.md#supported-audit-inventory). The eligibility record lives in `packages/core/src/snapshot-eligibility.ts`. The crawler grade, tier and weight stay unchanged.
