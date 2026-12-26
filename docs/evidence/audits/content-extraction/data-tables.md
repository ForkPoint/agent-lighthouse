---
audit: content-extraction/data-tables
category: content-extraction
source_file: packages/core/src/audits/content-extraction/data-tables.ts
slug: data-tables
evidence_grade: B
disposition: "keep — fix required"
reviewed: 2026-12-24
recommended_tier: scored
consumers:
  - Mozilla Readability
  - trafilatura
  - Playwright MCP / Chrome DevTools MCP snapshots
  - Anthropic read_page
  - browser-use
signals:
  - name: Semantic lists and tables versus div soup
    grade: B
    domain: semantic-dom-a11y
  - name: Data tables with th (and scope) header semantics
    grade: B
    domain: semantic-dom-a11y
sources:
  - w3c-html-aam
  - playwright-mcp-snapshots
  - browser-use-clickable-elements
  - trafilatura-corefunctions
  - readability-src
  - cloudflare-markdown-for-agents
  - observation-reduction-paper
  - w3c-wai-aria-1-2
  - web-almanac-2025-accessibility
  - mozilla-readability-source
---

# data-tables (`6.9`)

> semantic-html · source `data-tables.ts` · review verdict **fix** · evidence grade **B** · disposition: **keep — fix required**

## What it checks

Counts `<table>` elements across the sampled pages. Layout tables marked
`role="presentation"` or `role="none"` are not counted. A table is structured
when it has at least one `<th>` and either a `<thead>` or a `<th>` inside
`<tbody>`. Every table structured passes. More than half structured warns.
Half or fewer fails. A sample with no data tables is not applicable, and so is
a sample that served no readable text.

The reason is extraction. Mozilla Readability treats a table with no `th`,
`thead`, `col`, `colgroup`, `tfoot`, caption or summary as layout, and its
cleanup pass may then remove it. In the accessibility tree, `th` becomes a
column or row header, so header-to-cell association survives.

## Evidence

### Signal: Semantic lists and tables versus div soup — grade B (semantic-dom-a11y)

**Mechanism:** Content marked with ul/ol/li and table/tr/th/td survives HTML-to-markdown conversion and accessibility-tree serialization as discrete list items, rows and columns, with item and cell boundaries preserved. The same content built from nested divs collapses into undelimited running prose. An LLM must then re-infer where one item or row ends and the next begins, and cell-to-header association is lost entirely.

**Grade: B** — The mechanism is documented at the standard level: HTML-AAM maps `table` to table and `th` to columnheader or rowheader, Playwright's snapshot contents enumerate lists, and browser-use treats `role='row'`/`'cell'`/`'gridcell'` as interactive. What is missing for an A is magnitude: no vendor document and no study isolates the effect of list and table markup on answer accuracy. ARIA is also an accepted substitute — a div grid carrying the right roles reaches the same accessibility tree — so "div soup" is not automatically a defect.

**Evidence:** HTML-AAM makes lists and tables first-class in the tree that agents read. table maps to table, th to columnheader or rowheader, and ul, ol and li to list and listitem roles [w3c-html-aam]. Playwright's snapshot contents explicitly enumerate lists [playwright-mcp-snapshots]. browser-use treats role='row'/'cell'/'gridcell' as interactive targets [browser-use-clickable-elements]. On the extraction side, trafilatura ships include_tables enabled by default, and include_formatting renders structure 'as markdown for text formats' [trafilatura-corefunctions]. Readability applies a dedicated list-aware threshold: a node survives when more than 90% of its text sits inside list items. Genuinely list-shaped ul and ol therefore survive its cleanup pass, while div stacks of links do not [mozilla-readability-source]. Cloudflare's markdown pipeline is the mass-market version of the same conversion. It cut its own blog post from 16,180 to 3,150 tokens, an 80% reduction [cloudflare-markdown-for-agents].

**Counter-evidence:** No vendor doc and no study isolates the effect of list/table markup on LLM answer accuracy — the mechanism is well documented, but the magnitude is not measured in any source located for this dossier. ARIA is an accepted substitute. A div grid carrying role='table', role='row' and role='cell' maps to the same accessibility tree nodes. 'div soup' with correct roles is therefore not penalised by a11y-tree consumers, and an audit that only looks for literal <table> and <ul> tags will produce false positives. Conversely raw-HTML consumers (which the observation-reduction study shows strong models sometimes prefer [observation-reduction-paper]) see the div tags either way. Definition lists (dl/dt/dd) in particular have no documented agent consumer beyond generic role mapping.

### Signal: Data tables with th (and scope) header semantics — grade B (semantic-dom-a11y)

**Mechanism:** The presence of <th> or <thead> is what causes an extractor to classify a table as a data table rather than a layout table, and data-table classification is what exempts it from boilerplate deletion. In Mozilla Readability, a table carrying none of col, colgroup, tfoot, thead or th, and no caption or summary, is treated as layout. Its cleanup pass then becomes free to remove it, so a th-less pricing or spec table can be deleted outright before the content reaches the model. In the accessibility tree, th additionally resolves to columnheader/rowheader so header-to-cell association survives.

**Grade: B** — Specific, and readable in Mozilla Readability's own source. A table counts as a data table when it carries `col`, `colgroup`, `tfoot`, `thead` or `th`. Its `_cleanConditionally` pass then skips that table. `th` is literally what saves a table from boilerplate deletion. Two caveats keep it at B. `th` is sufficient but not necessary: the same function also classifies by size, roughly ten or more cells, so the deletion risk is concentrated in small tables. And `scope` specifically is a weaker signal than `th`, which is why the audit does not read it.

**Evidence:** Readability classifies a table as a data table when it carries col, colgroup, tfoot, thead or th, or a caption or summary. Its `_cleanConditionally` pass then skips it, and a table with none of those is treated as layout, which its cleanup pass may remove [mozilla-readability-source]. HTML-AAM maps th to the columnheader or rowheader roles [w3c-html-aam], over the WAI-ARIA 1.2 role set [w3c-wai-aria-1-2]. trafilatura keeps tables by default via include_tables, and renders them as markdown under include_formatting [trafilatura-corefunctions]. browser-use exposes the row, cell and gridcell roles as addressable [browser-use-clickable-elements].

**Counter-evidence:** Two real caveats. First, th is sufficient but not necessary in Readability. The same function also classifies by size: roughly 10 or more cells, or 10 or more rows and 4 or more columns. A large th-less table survives anyway, so the deletion risk is concentrated in small tables. Second, the `scope` attribute is a weaker signal than `th`, and should be graded C on its own. None of the extractors examined — Readability, trafilatura, htmldate — reads @scope, and no agent harness doc mentions it. scope matters for the HTML header-association algorithm, and for screen readers. It reaches agents only indirectly, through the a11y tree on complex multi-level tables. Caption adoption is tiny (1.6% of desktop sites [web-almanac-2025-accessibility]) so caption should be advisory, not required. Recommend scoring th/thead presence, and treating scope and caption as informative sub-checks.

## Implementation deviations

- A `<th>` alone is not enough. It must sit in a `<tbody>` (the parser adds one to a bare `<tr>`) or beside a `<thead>`. A `<thead>` of `<td>` cells fails.
- Layout tables (`role="presentation"` or `role="none"`, first role token) are skipped. ARIA grids (`role="table"` on `div`s) are not read. `caption`, `col`, `colgroup` and `summary`, which Readability also accepts, do not count.
- Tables in hidden subtrees and page chrome are counted.
- When no table is found, the audit consults `scanReadPageText()`. If the scan read no page text, the verdict is `notApplicable`, not a pass. A JS shell withholds the body that would carry the tables.

## Review history

2026-12-26: Three corrections, no grade, tier or source change. A sample with
readable text and no data tables now returns `notApplicable` instead of a
pass, so a site without tables no longer gains free scored weight. Tables
marked `role="presentation"` or `role="none"` are no longer counted, because
HTML-AAM gives them no table role and Readability treats them as layout. The
description and guidance no longer claim garbled extraction, which no cited
source measures.
