---
audit: content-extraction/figure-figcaption
category: content-extraction
source_file: packages/core/src/audits/content-extraction/figure-figcaption.ts
slug: figure-figcaption
evidence_grade: C
disposition: "keep — fix required"
reviewed: 2026-12-24
recommended_tier: informative
consumers:
  - Playwright MCP snapshot
  - Chrome DevTools MCP take_snapshot
  - Anthropic read_page
  - "Google Images (captions generally, element unattributed)"
signals:
  - name: figure / figcaption binding captions to images
    grade: C
    domain: semantic-dom-a11y
sources:
  - w3c-html-aam
  - w3c-accname
  - google-image-seo-docs
  - playwright-mcp-snapshots
  - chrome-devtools-mcp-tool-reference
  - trafilatura-corefunctions
  - mozilla-readability-source
---

# figure-figcaption (`6.17`)

> semantic-html · source `figure-figcaption.ts` · review verdict **fix** · evidence grade **C** · disposition: **keep — fix required**

## What it checks

Counts `<figure>` elements across the sampled pages, and how many of them hold
a `<figcaption>`. Every figure captioned passes. More than half captioned
warns. Half or fewer fails. This check is informative and carries no weight.

With no figure at all, the audit is not applicable, whether or not the sample
has images. `<figure>` is an optional convention, and a site that never
adopted it has done nothing wrong.

No AI vendor documents reading `<figcaption>`. The evidence below is the
accessibility mapping and Google's statement that captions give images
context.

## Evidence

### Signal: figure / figcaption binding captions to images — grade C (semantic-dom-a11y)

**Mechanism:** Wrapping an image in <figure> with a <figcaption> creates a programmatic association between the caption text and the image. The caption is then exposed as the figure's accessible name or description, and it stays adjacent to the image reference through extraction and markdown conversion. Without it, the caption floats as an unattached paragraph whose relationship to the image must be inferred from proximity.

**Evidence:** The mapping is specified: HTML-AAM maps figure→figure role and figcaption→caption role [w3c-html-aam], and accname defines how native host-language elements contribute to an accessible name [w3c-accname]. Neither source's recorded findings state the figcaption-to-figure naming rule itself. Google states it draws image context from 'captions and image titles' alongside alt text and surrounding copy [google-image-seo-docs]. Playwright and Chrome DevTools snapshots surface figure nodes like any other role [playwright-mcp-snapshots, chrome-devtools-mcp-tool-reference].

**Counter-evidence:** Weak and largely inferential. No AI vendor names figcaption anywhere. Mozilla Readability does not preserve or prioritise figcaption — figures are touched only by the pass that recovers lazy-loaded image sources [mozilla-readability-source] — and trafilatura's documented options keep tables and formatting without singling out figcaption [trafilatura-corefunctions]. Google's caption statement does not distinguish <figcaption> from a nearby <p>, so the specific claim that the ELEMENT (rather than mere text proximity) is what helps is unproven. Adoption is not measured in the Web Almanac accessibility chapter. This is a plausible mechanism with no demonstrated consumer of the binding itself — informative, never scored.

## How it scores

This check is informative and has zero score weight. A sample with no `<figure>` is not applicable.

Grade C holds under the search-consumer policy. Google Search does read captions: "Google extracts information about the subject matter of the image from the content of the page, including captions and image titles. Wherever possible, make sure images are placed near relevant text" ([Image SEO best practices](https://developers.google.com/search/docs/appearance/google-images), verified 2026-12-26). That statement covers caption text wherever it sits. It does not name `<figcaption>`, and it does not say a figure without one costs the site anything. A figure captioned by a nearby paragraph would fail this check while Google reads its caption all the same, so the check cannot be scored on this source.

## Implementation deviations

- An empty `<figcaption>` counts as a caption. Hidden figures are counted.
- When no figure is found, the audit consults `scanReadPageText()` only to choose the reason: a page that served no readable text says so. Both paths return `notApplicable`.

## Review history

2026-12-26: Absence corrected, no grade, tier or source change. A sample
with images and no `<figure>` warned, and a sample with neither passed with
the message "check not applicable". Both now return `notApplicable`: the
convention is optional and no consumer is documented. The description and
guidance no longer say AI agents use `<figcaption>`, which the dossier's
counter-evidence contradicts; they now name the HTML-AAM accessible-name
mapping and say no vendor documents reading it.

- 2026-12-26: re-reviewed under the policy change that counts documented Google Search and Bing consumers toward a grade (`docs/evidence/policy.md`, "Search engines count as consumers"). Grade C holds. Google reads "captions and image titles" (https://developers.google.com/search/docs/appearance/google-images, verified 2026-12-26) but not the `<figcaption>` element as such, so the check tests something narrower than the source. Removed `readability-src` from the sources: it records Readability's visibility test and the text cites `mozilla-readability-source` instead.
