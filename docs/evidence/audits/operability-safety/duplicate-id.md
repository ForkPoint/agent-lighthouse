---
audit: operability-safety/duplicate-id
category: operability-safety
source_file: packages/core/src/audits/operability-safety/duplicate-id.ts
slug: duplicate-id
evidence_grade: A
disposition: "keep — fix required"
reviewed: 2026-12-27
sources:
  - mdn-getelementbyid
  - w3c-accname-11
  - w3c-accname-12
  - probe-aria-snapshot-images
  - playwright-mcp-repo
  - chrome-devtools-mcp-tools
  - axe-duplicate-id-aria
  - anthropic-browser-use-tool
public_extra:
  - Browser view
---

# Unique IDs for ARIA references (`7.14`)

> operability-safety · source `duplicate-id.ts` · review verdict **fix** · evidence grade **A** · disposition: **keep — fix required**

## What it checks

aria-labelledby / aria-describedby / for resolve by id. Duplicate ids make resolution ambiguous, so an agent may read the wrong label or description.

## Evidence

_No dedicated evidence signal was researched for this audit in the 2026-08-20 pass. Its tier assignment falls to the taxonomy design; unproven mechanisms default to informative per the [evidence policy](../../policy.md)._

## Evidence (2026-08-21)

**Mechanism claim:** `aria-labelledby`, `aria-describedby` and `for` resolve an IDREF by id lookup, which returns the first element in tree order. When two elements share an id, the accessible name computed per accname — the one exposed in the accessibility tree an agent reads — is taken from the first occurrence. A control referencing the second one is therefore announced with the wrong label.

**Grade: A** — id resolution (first element in tree order) and the accname IDREF traversal are both ratified, universally implemented behavior, and role + accessible name is precisely what documented agent snapshot tools serialise for the model.

**Evidence:**

- `getElementById`: "IDs should be unique inside a document. If two or more elements in a document have the same ID, this method returns the first element found" — https://developer.mozilla.org/en-US/docs/Web/API/Document/getElementById (verified 2026-12-24)
- Accessible Name and Description Computation 1.1 is a W3C Recommendation of 18 December 2018. It defines the LabelledBy step: "For each IDREF: Set the current node to the node referenced by the IDREF… Compute the text alternative of the current node" — https://www.w3.org/TR/accname-1.1/ (verified 2026-12-24). The same step text is carried in the 1.2 Working Draft — https://www.w3.org/TR/accname-1.2/ (verified 2026-12-24)
- Playwright ARIA snapshots "provide a YAML representation of the accessibility tree of a page", one node per element in the form `- role "name"`, where name is the "Accessible name of the element" — https://playwright.dev/docs/aria-snapshots (verified 2026-12-26)
- Playwright MCP and Chrome DevTools MCP both address elements by reference/uid taken from an accessibility-tree snapshot, so a wrong name is what the agent selects on — https://github.com/microsoft/playwright-mcp (verified 2026-12-26: it "enables LLMs to interact with web pages through structured accessibility snapshots", and `browser_click` takes an "Exact target element reference from the page snapshot") and https://github.com/ChromeDevTools/chrome-devtools-mcp/blob/main/docs/tool-reference.md (verified 2026-08-21)
- axe rule: the id "must be unique to prevent the second instance from being overlooked by assistive technology"; "only the first instance gets acted upon by client-side scripting" (impact: critical; WCAG 4.1.2 Name, Role, Value) — https://dequeuniversity.com/rules/axe/4.10/duplicate-id-aria (verified 2026-12-26)

**Counter-evidence:** Deque frames the effect as the second instance being _overlooked_ rather than misresolved. The harm materialises only when a duplicated id is actually the target of an ARIA reference or a `for` attribute. A duplicated id that nothing references changes nothing in the accessibility tree. Duplicate ids from repeated third-party embeds are true positives the site owner cannot fix.

## Browser view

Anthropic's `find` searches "for elements matching a natural-language description such as 'search field' or 'add to cart button'", and `form_input` will "Set a form element's value directly" on the element it returns (verified 2026-10-20). A `for`, `aria-labelledby` or `aria-describedby` reference to a duplicated id resolves to the first element with that id, so the name `find` matches against can belong to the wrong control. A supplied browser snapshot is the rendered DOM those tools read, so the browser view runs this audit on it.

The browser view runs on each complete, unredacted, non-loading capture that carries readable text and whose accessibility rule pass completed. The pass runs the audit's rules over the capture HTML with page scripts off and no resource loading. A pass with no results records missing evidence instead of a verdict. The finding is informative with weight 0. It does not prove HTTP delivery, computed appearance, a complete accessibility tree, live form state, or action success. A truncated, redacted or still-loading capture records missing evidence. Existing implementation limits still apply.

The review appears in [Browser-rendered snapshot assessment](../../../architecture/browser-snapshots.md#supported-audit-inventory). The eligibility record lives in `packages/core/src/snapshot-eligibility.ts`. The crawler grade, tier and weight stay unchanged.

## Implementation deviations

The accessibility engine indexes exact ID values and explicit labels once per document root during a rule pass. It preserves CSS escape behavior for NULs and uses the original selector for values containing supplementary characters or unmatched surrogates. The rule runner detects duplicates from group membership without allocating related-node lists that its result does not use. Each new pass rebuilds the indexes, including when the same DOM has changed.

A repeated id fails when the markup alone proves a wrong or missing name, on any sampled page. That covers two cases:

- `aria-labelledby` or `aria-describedby` points at the id, and its duplicates hold different text.
- `<label for>` points at the id, and a later duplicate is a form field with no other name: no `aria-label`, `aria-labelledby`, `title`, `placeholder` or wrapping `<label>`.

Every other referenced duplicate stays a review result. It warns only when no sampled page passes. Repeated icons whose `<title>` texts are equal resolve to the right name. `aria-controls` and `aria-owns` never feed a name.

Text is compared as `aria-label`, or else text content plus image `alt`, ignoring case and whitespace. It is not a full accname computation.

## Review history

- 2026-12-27: a text reference fails only when it provably reads the wrong duplicate: the referring element holds another duplicate with different text, or two references share the id and the texts differ. A single reference, or a dialog that holds the title it reads, stays for review. Only `aria-labelledby` and `aria-describedby` are counted as text references. Two of 12 failing pages checked by hand were false for this reason; the other ten were real.
- 2026-12-26: grade A held. IDREF resolution and the accname LabelledBy step are ratified behaviour, and Playwright MCP documents that it acts on "structured accessibility snapshots" whose nodes carry the accessible name. The grade is sound; the wiring is not. `duplicate-id-aria` is a review rule in `engine/rules.ts`, so the audit can never return `fail`, and a pass on any other page overrides the warning. That is a verdict that disagrees with its own A-grade dossier: turning a referenced duplicate id into a failure is a patch, left open here because this review changes grades, not verdicts.
- 2026-12-26 (13.1.1): the open patch above is done. A referenced duplicate that misnames a control now fails, and a clean page elsewhere no longer hides it. Duplicates that change no name still do not fail. A survey of 39 storefront home pages found eight with a referenced duplicate id, and in five of them no name was wrong.
