---
audit: content-extraction/article-element
category: content-extraction
source_file: packages/core/src/audits/content-extraction/article-element.ts
slug: article-element
evidence_grade: A
disposition: "keep — fix required"
reviewed: 2026-12-24
recommended_tier: scored
consumers:
  - trafilatura
  - Mozilla Readability / Firefox Reader Mode
  - Anthropic get_page_text
  - Playwright MCP accessibility snapshot
  - Chrome DevTools MCP take_snapshot
  - Cloudflare Markdown for Agents
signals:
  - name: "Landmark elements (main, nav, header, footer, article, aside) as extraction boundaries"
    grade: A
    domain: semantic-dom-a11y
sources:
  - trafilatura-xpaths
  - trafilatura-corefunctions
  - readability-src
  - w3c-html-aam
  - w3c-wai-aria-1-2
  - anthropic-browser-use-tool
  - playwright-mcp-snapshots
  - web-almanac-2025-accessibility
  - google-ai-features-trust
  - mozilla-readability-source
  - google-ai-features-docs
---

# article-element (`6.4`)

> semantic-html · source `article-element.ts` · review verdict **fix** · evidence grade **A** · disposition: **keep — fix required**

## What it checks

The v7 runner selects article-purpose pages for this check. A `general` declaration does not establish article purpose. Detection can use Open Graph article metadata or primary article prose without author, date, or Article schema fields. Schema-only evidence remains a hint. Detected matches remain informative; a precise `article` declaration uses the existing audit tier.

Each article page is checked for at least one `<article>` element. All pages with one pass. A strict majority, or the first page in scan order, warns. Otherwise the audit fails.

Extractors that build LLM corpora try `<article>` before falling back to the whole page body [trafilatura-corefunctions]. Without the element, those extractors rely on class/id strings and text density to find the body. No cited source documents a RAG chunker that splits on `<article>` boundaries.

## Evidence

### Signal: Landmark elements (main, nav, header, footer, article, aside) as extraction boundaries — grade A (semantic-dom-a11y)

**Mechanism:** Wrapping primary content in <main> or <article>, and chrome in <nav>, <header>, <footer> or <aside>, changes what boilerplate-removal extractors keep and drop. Content inside landmark containers matching the extractor's body selectors is retained. Subtrees whose element or ARIA role resolves to navigation, banner, contentinfo or complementary are deleted before the text ever reaches the model. On a page built from undifferentiated divs, the same extractors fall back to class/id string heuristics and text-density guesses, so nav and footer text leaks into the extracted body and body text can be discarded.

**Grade: A** — The proof is in the source of the two dominant extractors, not in a claim about them. trafilatura's body selector keeps `article`, `div`, `main` and `section`, and its discard pass deletes navigation and footer subtrees outright; header subtrees are dropped in its precision mode. Readable, shipping code that acts on the element is documented consumer behaviour, which is the grade-A bar. The grade is about direction, not sufficiency. trafilatura also matches bare divs by id and class, and falls back to justext and readability. Readability gives `<main>` no special boost at all. A landmark-free page is degraded rather than invisible.

**Evidence:** Both dominant extractors act on the landmark, and the behaviour is readable in their source. trafilatura keeps `article`, `div`, `main` and `section` nodes, and nodes marked as the article body by `itemprop` or `role`. It deletes subtrees whose role is navigation, along with footer markers and anything hidden from assistive technology; header elements are dropped only in its precision mode [trafilatura-xpaths]. Its documented fallback ladder tries 'article tags' before dropping back to 'the raw text of the whole page body' [trafilatura-corefunctions]. Mozilla Readability consults ARIA landmark roles directly. Its `UNLIKELY_ROLES` list — menu, menubar, complementary, navigation, alert, alertdialog and dialog — triggers subtree removal. Its candidate scoring matches class and id strings: it penalises footer, header, menu, sidebar, related and social, and rescues article, body, content and main [mozilla-readability-source]. Those are class/id strings, not elements; the `<article>` element itself is not in Readability's scored tag list. HTML-AAM makes the element→role mapping normative: main→main, nav→navigation, header→banner, footer→contentinfo, article→article, aside→complementary [w3c-html-aam], over WAI-ARIA 1.2's ratified landmark role set [w3c-wai-aria-1-2]. The `article` role is not one of those eight landmarks, so the landmark evidence that covers `<main>`, `<nav>`, `<header>`, `<footer>` and `<aside>` does not cover `<article>`. Anthropic's own get_page_text is documented to 'return the page's visible text as plain text, prioritizing the main article content' [anthropic-browser-use-tool]. The doc does not say how it finds that content, and Playwright snapshots list 'roles and landmarks… contentinfo sections' as snapshot contents [playwright-mcp-snapshots].

**Counter-evidence:** Landmarks are one path among several, not a gate. trafilatura also matches bare divs by id and class, and falls back to justext or readability. Readability gives no special boost to <main> at all, and can extract a landmark-free page perfectly well via text density. So a page with zero landmarks is degraded, not invisible. Adoption is partial — only 40.72% of pages use <main> [web-almanac-2025-accessibility] — which means extractors cannot depend on landmarks and have been tuned to work without them. No AI-search vendor documents landmarks as a requirement, and Google explicitly disclaims special optimizations for AI features [google-ai-features-docs]. Over-nesting also backfires: a <nav> wrapping real content is deleted by trafilatura's discard pass [trafilatura-xpaths], so this signal is bidirectional and an audit should penalise misuse as well as absence. No cited source documents what extractors do with several <main> elements.

## Implementation deviations

- The audit runs on article pages only (`applicablePageTypes: [PageType.Article]`).
- The first page in scan order earns a warn on its own. The runner puts the scan target first when it is an article page, and otherwise sorts by URL, so the exemption can fall on whichever article URL sorts first. A site whose first article page has `<article>` warns even when most others lack it. No source sets this rule or the majority threshold.
- The test is `$("article").length > 0`. An `[role="article"]` container or an `article` class does not count, although trafilatura's body selector accepts `@role='article'` [trafilatura-xpaths].

## Deferred

- Hidden `<article>` elements and an `<article>` that holds only chrome still count. The audit does not check that the element wraps the page's prose.
- Misuse is not penalised: several sibling `<article>` elements around unrelated fragments pass.
