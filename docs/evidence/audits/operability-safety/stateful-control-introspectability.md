---
audit: operability-safety/stateful-control-introspectability
category: operability-safety
source_file: packages/core/src/audits/operability-safety/stateful-control-introspectability.ts
slug: stateful-control-introspectability
evidence_grade: C
tier: informative
disposition: "new in v2 — graduated from proposal 2026-08-23"
reviewed: 2026-12-26
graduated: 2026-08-23
sources:
  - playwright-aria-snapshots
  - playwright-mcp-repo
  - websp-eval-stateful-ui
  - lh-a11ytree
  - websuite-web-agent-failures
---

# Stateful Control Introspectability

> Shipped in v2. Evidence grade **C** · informative tier · unique · implementation: `static-fetch`

## What it checks

Checks that every control whose purpose is to hold a state — toggles, switches, checkboxes, radio groups, tabs, accordions, disclosure triggers, sort direction, filter chips — exposes that state through a machine-readable attribute rather than a CSS class alone. Reports the count of state-bearing controls whose current value an agent cannot read.

## Claimed mechanism (falsifiable)

Falsifiable claim: an agent operates as observe → act → verify. If a toggle's only 'on' signal is class="is-active" plus a colour change, the agent's accessibility snapshot is byte-identical before and after the click, so it cannot verify the post-condition. It then either clicks again (flipping the state back) or asserts success without evidence. WebSP-Eval measures the consequence across 28 sites: "stateful UI elements are a primary reason for agent failure, with toggles causing more than 45% task failure across many models" (verified 2026-12-26). Test: add aria-checked to the same toggle and re-run — the snapshot now differs pre/post and the double-toggle behaviour disappears.

## Evidence

- **[Aria snapshots](https://playwright.dev/docs/aria-snapshots)** — Microsoft / Playwright (vendor-doc, URL verified 2026-12-26)
  - Snapshots "provide a YAML representation of the accessibility tree of a page", one node per element as `- role "name" [attribute=value]`.
  - The surfaced states are "Commonly used ARIA attributes, like `checked`, `disabled`, `expanded`, `invalid`, `level`, `pressed`, `required`, and `selected`". A class name is not among them, so a class-only toggle reads the same in either state.
- **[Playwright MCP](https://github.com/microsoft/playwright-mcp)** — Microsoft (repo, URL verified 2026-12-26)
  - The server "enables LLMs to interact with web pages through structured accessibility snapshots", and `browser_click` takes an "Exact target element reference from the page snapshot". The snapshot above is what the model reads.
- **[WebSP-Eval](https://arxiv.org/abs/2604.06367)** — arXiv (study, URL verified 2026-12-26)
  - Across "200 task instances across 28 websites" and "8 web agent instantiations": "we identify stateful UI elements are a primary reason for agent failure, with toggles causing more than 45% task failure across many models".
- **[Lighthouse audit source: agent-accessibility-tree.js](https://raw.githubusercontent.com/GoogleChrome/lighthouse/main/core/audits/agentic/agent-accessibility-tree.js)** — Google Chrome / Lighthouse (repo, URL verified 2026-08-20)
  - It filters the accessibility violations Lighthouse already collects down to about 37 axe rules: button-name, link-name, input-button-name, label, autocomplete-valid, aria-allowed-attr, aria-required-attr, aria-valid-attr-value, tabindex, and the table and definition-list rules. Binary score: any violation scores 0. Crucially it inherits axe's blind spots — axe cannot fail an element that has no interactive semantics at all, and autocomplete-valid only validates tokens that are already present, never their absence.
- **[WebSuite: Systematically Evaluating Why Web Agents Fail](https://arxiv.org/html/2406.01623v1)** — arXiv (study, URL verified 2026-08-20)
  - Per-UI-primitive success rates for natbot and SeeAct. Worst patterns: slider interaction 0% for both agents; tooltip-based information retrieval 0% for both; complex form filling 12.5% (natbot) / 0% (SeeAct). Aggregate: operational actions 85.2%/76.2%, menu navigation 93.8%/81.3%, informational actions 43.8%/40.6%. Taxonomy covers click (button, link, icon button, slider, switch, accordion, dropdown menu, dialog button, snackbar), type (text/date/phone), select (checkbox, multicheck, select, datagrid row).

**Counter-evidence:** WebSP-Eval measures failure on toggles, not on class-only toggles; it does not compare a toggle with `aria-checked` against one without. Vision-based agents read state from pixels and need no attribute. The 45% figure is a rate within toggle tasks, not a share of all failures.

## Example failure

A privacy settings page renders 'Share my data' as <div class="toggle toggle--on" onclick="flip()">. The task is 'turn off data sharing'. The agent cannot read the initial state from the snapshot. It clicks once, and sees an identical snapshot: the class changed, but nothing in the AX tree did. It concludes the click failed and clicks again. It leaves sharing enabled, while reporting the task complete.

## How it scores

Informative, weight 0. The verdict is shown in the report and never moves the score. Below a ratio of 0.9 introspectable controls fails, from 0.9 up to but excluding 1 warns, and 1 passes.

**Grade C.** The read path is documented. Playwright documents that its snapshot, the one Playwright MCP hands the model, carries `checked`, `expanded`, `pressed` and `selected` and nothing for a class [playwright-aria-snapshots] (verified 2026-12-26). WebSP-Eval measures toggles as a primary cause of agent failure on live sites [websp-eval-stateful-ui] (verified 2026-12-26). But the study does not isolate ARIA state attributes from class-only state: it measures that toggles are hard, not that class-only toggles are harder. No vendor documents an agent failing because state lives in a class. A documented read path with no measured effect of the pattern the audit flags is grade C. Tier per evidence policy: **informative**.

Counting search engines as consumers does not raise the grade. This review found no Google Search Central or Bing Webmaster documentation that reads the accessibility state of interactive controls. The cited consumers are browser-automation agents and their accessibility snapshots.

## Implementation deviations

- The audit sits in `operability-safety`. The proposal's `agent-operability` domain is a research grouping, not a category.
- The state-class vocabulary and the click-signal test live in `_agent-affordances.ts`, shared with `ghost-clickable-element-ratio` so the two cannot drift.
- Each page survey selects cursor-pointer rules once and indexes simple class selectors. Complex selectors are still matched against each current element to preserve their scope.
- Native state counts as introspectable without ARIA: `<details>`, `<select>` and checkbox or radio inputs expose `open`, `selected` and `checked` in the DOM.
- A `<summary>` raises no finding of its own. Its state belongs to its parent `<details>`.
- A disclosure trigger is a clickable element with `aria-controls`, or one immediately followed by an element whose class matches `/accordion|collapse|panel|details-content/`. The wider "sits before a collapsible panel" would need layout.
- A control in more than one bucket is counted once, and opaque wins. A control that publishes one state and hides another is still not fully readable.
- The page fails below a ratio of 0.9 introspectable controls, warns from 0.9 up to but excluding 1, and passes at 1.
- Any clickable element with `aria-controls` is a disclosure trigger and must carry `aria-expanded`. That includes carousel next and previous buttons, whose APG pattern uses `aria-controls` with no expanded state.
- `tab`, `option` and `treeitem` must carry `aria-selected` explicitly. A tab list that marks only the active tab `aria-selected="true"` and leaves the rest unset is counted opaque for every unmarked tab.

## Deferred

- **Sort and filter controls outside tables.** Only `<th>` sort controls are located structurally. A filter chip is caught only when its class carries the state.
- **State kept up to date.** Whether the handler also flips the attribute needs the control driven in a browser. The audit checks presence, not maintenance.

## Review history

- 2026-12-26: grade B held, on a new basis. Two cited sources were unrelated (`webdev-text-fragments`, `mcp-spec-2026-07-28-authorization`) and one was tangential (`openai-operator-system-card`, on confirmation prompts, not on reading state); all three are removed with their Evidence entries. The mechanism's WebSP-Eval figure had no source; it is now the new `websp-eval-stateful-ui` record, verified. Playwright's snapshot attribute list (`playwright-aria-snapshots`, `playwright-mcp-repo`) documents the read path.
- 2026-12-26 (grade review): grade B to C, tier scored to informative, weight 0.6 to 0. The B rested on WebSP-Eval, a security and privacy task benchmark whose record says it does not isolate ARIA state attributes from class-only state. It shows toggles are hard for agents, not that class-only toggles are harder. Playwright's documented read path alone is a mechanism, not a measured effect. Removed the unsourced Operator claim from the impact text. Verdict logic unchanged.
- 2026-12-26: re-checked under the policy change that counts documented Google Search and Bing consumers toward a grade (docs/evidence/policy.md, "Search engines count as consumers"). No search engine documents reading the accessibility state of interactive controls, and the C grade did not rest on search engines being excluded, so it holds at C, informative.
