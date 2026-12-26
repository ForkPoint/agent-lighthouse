---
"@forkpoint/agent-lighthouse-core": patch
---

Correct the verdicts of four audits where they disagreed with the evidence. Ids, grades, tiers and weights do not change; some scores move.

- `operability-safety/duplicate-id` can now fail. It fails when a repeated id gives a control a wrong or missing name: a name reference whose duplicates hold different text, or a `<label for>` that leaves a second field unnamed. One clean page no longer hides the defect. Repeats that change no name still do not fail.
- `operability-safety/native-control-substitution` no longer counts a `role="menu"` of links or commands as a replaced `<select>`, and no longer asks a standalone listbox or a menu of choices for `aria-expanded`.
- `machine-discovery/conditional-request-support` warns, instead of failing, when a discovery file sends neither `ETag` nor `Last-Modified`. A validator that does not work still fails. Its failure title is now "Discovery surfaces answer conditional requests incorrectly".
- `content-extraction/css-hidden-ghost-content` no longer counts `<template>` contents as hidden text, and no longer fails on a hidden label under 120 characters that repeats visible text.
