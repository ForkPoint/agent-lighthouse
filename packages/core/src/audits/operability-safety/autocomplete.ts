/**
 * 7.15 Form fields declare autocomplete (`operability-safety/autocomplete`).
 *
 * Wraps the a11y rule engine (see ./engine); aggregation semantics live in
 * ./_shared.ts.
 */
import { base, defineA11yAudit, graded } from "./_shared";
import { CheckPriority, EvidenceGrade, FixEffort } from "#core/types";

export const AutocompleteAudit = defineA11yAudit({
  rules: ["autocomplete-valid"],
  meta: {
    ...base,
    // C since 2026-12-26: no agent tool documents reading autocomplete
    // tokens. The one agent-adjacent path, password managers on credential
    // fields, is graded B in form-autofill-token-coverage.
    ...graded(EvidenceGrade.C, "autocomplete"),
    id: "operability-safety/autocomplete",
    title: "Form fields use valid autocomplete tokens",
    failureTitle: "Invalid autocomplete tokens on form fields",
    description:
      "Checks that autocomplete attributes on form fields use valid HTML tokens (name, email, address, payment). Browsers and password managers read these tokens to fill forms for people. No agent tool documents reading them.",
    defaultPriority: CheckPriority.High,
    guidance: {
      impact:
        "An invalid token stops browser autofill and password managers from recognising the field, so people fill it by hand. Agents have no documented use of these tokens, so the verdict does not describe an agent cost.",
      fix: "Use valid HTML autocomplete tokens on inputs (e.g. email, given-name, postal-code, cc-number).",
      code: '<input name="email" autocomplete="email">',
      effort: FixEffort.Easy,
      tags: ["forms", "autocomplete", "agent"],
    },
  },
});
