---
audit: machine-discovery/llms-txt-structure
category: machine-discovery
source_file: packages/core/src/audits/machine-discovery/llms-txt-structure.ts
slug: llms-txt-structure
evidence_grade: C
disposition: "merged 2026-08-22 (Plan 4, Task 4) — informative, weight 0"
reviewed: 2026-12-24
sources:
  - llmstxt-spec-link
  - llms-txt-core-source
  - llms-txt-pypi
  - lighthouse-llms-txt-audit-source
  - google-ai-optimization-mythbusting
  - chrome-lighthouse-llms-txt-doc
  - evil-martians-llm-traffic
  - openai-crawlers-user-agents
  - perplexity-crawlers-docs
  - ahrefs-llmstxt-study
---

# llms-txt-structure (`1.2`, `1.3`)

> machine-discovery · source `llms-txt-structure.ts` · merges llms-txt-blockquote (1.2) + llms-txt-sections (1.3) · evidence grade **C** · tier **informative** (weight 0)

## Claimed mechanism (record before 2026-10-18)

An agent that fetches `/llms.txt` parses the blockquote under the H1 as the site summary, and the H2 headings as the addressable sections of the link list. A file carrying both can therefore be consumed selectively — read the summary, pick a section — instead of end to end.

The claim is real but unproven at the consumer end: the format's reference parser exposes exactly these two fields, and no vendor documents an agent behaving differently when either is absent. Hence grade C and tier `informative` — the audit reports the shape of the file and never moves a score.

## What it checks

One root file, two structural elements, fenced code blocks excluded from both:

| Element            | Detected as                                                             |
| :----------------- | :---------------------------------------------------------------------- |
| Blockquote summary | a line starting with `>` among the first 3 non-blank lines after the H1 |
| H2 sections        | lines matching `##` + non-hash + content, outside fenced blocks         |

Result semantics:

| State                                            | Result                                     |
| :----------------------------------------------- | :----------------------------------------- |
| both elements present                            | `pass`                                     |
| exactly one missing                              | `pass`, missing element named              |
| both missing                                     | `pass`, both named                         |
| `/llms.txt` absent or non-200                    | `na` — that is `llms-txt-exists`' signal   |
| 200 with no `#` heading at all (soft-404 / HTML) | `na` — the body is not a markdown llms.txt |

`scoreDisplayMode: 'informative'` with `weight: 0` keeps every outcome out of the category score, the readiness vitals and the top-fails list.

## Why it matters

No AI vendor documents reading llms.txt or llms-full.txt from a website at runtime. An [Ahrefs study of 137,210 domains](https://ahrefs.com/blog/llmstxt-study/) (verified 2026-10-18) found that 97% of llms.txt files received no requests in a month. AI tools never asked for a missing file. Tools a user points at the file, such as documentation helpers in coding agents, can still read it. [Chrome Lighthouse](https://developer.chrome.com/docs/lighthouse/agentic-browsing/llms-txt) (verified 2026-10-18) is the one shipping checker of the file. Its [audit source](https://raw.githubusercontent.com/GoogleChrome/lighthouse/main/core/audits/agentic/llms-txt.js) (verified 2026-10-18) flags a file with no H1 heading or no links; the documentation page does not list those checks. Lighthouse is a checker, not a consumer, so it does not change the grade. It does not check the blockquote summary or H2 sections that this audit reports.

## How it scores

Informative, weight 0. Every result carries an `unconsumed` notice: no AI vendor documents reading this file. The audit never warns or fails. An absent file is not applicable. A file that is present passes, and a missing blockquote summary or missing H2 sections are named in the pass message, with the note that it does not affect AI agents.

Google Search is not a consumer either, so the 13.1.0 search-consumer policy does not raise the grade. Google says site owners do not need "AI text files" to appear in Search, and that publishing an llms.txt file "will neither harm nor help your site's visibility or rankings in Google Search, as Google Search ignores them" ([AI optimization guide](https://developers.google.com/search/docs/fundamentals/ai-optimization-guide), verified 2026-12-26). This review found no Bing documentation that names the file. The grade stays C: the file is a live community convention, and no search engine or AI vendor documents reading it.

## Scoring (record before 2026-10-18)

**C — the strongest proven path for the merged signal, unchanged from both sources.**

1.2 and 1.3 were graded C independently on 2026-08-21 and the merged signal inherits that grade: it is the same file, the same optional elements and the same single real consumer (the reference parser and its `llms_txt2ctx` CLI). Nothing in either dossier is stronger evidence for the _merged_ claim than for its own half, so the merge raises nothing. `weightForGrade('C', 'informative') === 0`, and grade C would carry weight 0 even at tier `scored` — the tier records that this audit also may not appear as a scored failure.

The grade is additionally capped by that of `llms-txt-exists` (1.1): a formatting sub-clause of a file cannot outrank the file's own evidence.

## Evidence

### Blockquote summary (from 1.2, grade C)

**Evidence:**

- The llms.txt specification lists the blockquote as an element of the format — "A blockquote with a short summary of the project, containing key information" — while stating the H1 "is the only required section" — https://llmstxt.org/ (verified 2026-08-21)
- The reference implementation parses the blockquote into a named `summary` field: `summ_pat` = `(?:^>\s*(?P<summary>.+?$)$)?`, returned alongside `title`, `info` and `sections` — a real, inspectable consumer — https://raw.githubusercontent.com/AnswerDotAI/llms-txt/main/llms_txt/core.py (verified 2026-08-21). On 2026-12-24 `core.py` imports the parser from `llms_txt/miniparse.py`, where the same optional `summary` group sits in the header pattern.
- That parser ships as a published package — https://pypi.org/project/llms-txt/ (verified 2026-12-24, version 0.0.8). The `llms_txt2ctx` CLI that turned the file into LLM context was removed in v2, per https://llmstxt.org/changes.html.

**Counter-evidence:** Chrome's own Lighthouse llms.txt audit validates only an H1, one markdown link and a 50-character minimum — it does not check for a blockquote (https://github.com/GoogleChrome/lighthouse/blob/main/core/audits/agentic/llms-txt.js, verified 2026-08-21). Google states Search "ignores" llms.txt entirely (https://developers.google.com/search/docs/fundamentals/ai-optimization-guide, verified 2026-08-21).

### H2 sections (from 1.3, grade C)

**Evidence:**

- The spec defines "Zero or more markdown sections delimited by H2 headers, containing 'file lists'". v1 attached behaviour to exactly one heading, the "'Optional' section ... links an agent can skip when a shorter context is needed" (https://llmstxt.org/, verified 2026-08-21). The v2 changes page records that this meaning was removed, so on 2026-12-24 the format assigns no agent-visible semantics to any heading; the reference parser treats `Optional` as an ordinary section key.
- The reference implementation returns `sections` as a dict mapping section names to their parsed link lists, so an H2 heading is a real addressable key — https://raw.githubusercontent.com/AnswerDotAI/llms-txt/main/llms_txt/core.py (verified 2026-08-21)
- Chrome ships an agentic-browsing Lighthouse audit for llms.txt, giving the format vendor-tool recognition — https://developer.chrome.com/docs/lighthouse/agentic-browsing/llms-txt (verified 2026-08-21)

**Counter-evidence:** "Zero or more" makes a section-free llms.txt fully conformant, so the v1 "at least one `##`" bar was stricter than the standard it cited. No source claims a measured difference in agent behaviour between a sectioned and an unsectioned file. Measured edge logs recorded about 770 llms.txt fetches in May–July 2026, browser opens included, and 593 llms.txt/llms-full.txt fetches in September–October, of which 47 came from named AI assistants (https://evilmartians.com/chronicles/which-ai-actually-reads-your-site-two-months-of-llm-traffic-measured, verified 2026-12-26). OpenAI's (https://developers.openai.com/api/docs/bots) and Perplexity's (https://docs.perplexity.ai/docs/resources/perplexity-crawlers) crawler pages mention llms.txt only as the index of their own documentation. Neither says its crawlers read another site's llms.txt (both verified 2026-10-18).

## Implementation deviations

- **Merges `llms-txt-blockquote` (1.2) and `llms-txt-sections` (1.3).** Both
  dossiers are kept at
  [merged/machine-discovery/llms-txt-blockquote.md](../../merged/machine-discovery/llms-txt-blockquote.md)
  and
  [merged/machine-discovery/llms-txt-sections.md](../../merged/machine-discovery/llms-txt-sections.md).
- **`>Summary` without a space counts** as a blockquote, as CommonMark allows.
- **The H1 test is close to `llms-txt-exists`, not identical.** A bare `#Site`
  counts in both. This audit looks for a line starting with a single `#`
  anywhere outside fences; `llms-txt-exists` asks only whether the trimmed
  body starts with `#`. A file that opens with `## Docs` and has no single-`#`
  line is H1-positive there and not applicable here; a file whose `# Title`
  sits below a preamble is the reverse. Both audits carry weight 0,
  so neither case changes a score.
- **Report only, from 2026-10-18.** The 2026-10-18 consumer review (policy.md, "Informative or obsolete") keeps this audit informative with an `unconsumed` notice and removes every warn and fail. A partial file used to warn and a flat file used to fail. Both now pass with the missing elements named, and the message says Chrome Lighthouse checks only the H1 and links.

## Review history

- 2026-12-26: re-checked under the policy change that counts documented Google Search and Bing consumers toward a grade (docs/evidence/policy.md, "Search engines count as consumers"). Google documents ignoring llms.txt and no Bing documentation names it, so the grade holds at C, informative.
