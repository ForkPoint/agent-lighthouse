# @forkpoint/agent-lighthouse-website

## 0.0.66

### Patch Changes

- Updated dependencies [f61543a]
- Updated dependencies [f61543a]
- Updated dependencies [f61543a]
- Updated dependencies [739478b]
  - @forkpoint/agent-lighthouse-core@13.1.14

## 0.0.65

### Patch Changes

- Updated dependencies [c608c0d]
  - @forkpoint/agent-lighthouse-core@13.1.13

## 0.0.64

### Patch Changes

- Updated dependencies [f24861a]
  - @forkpoint/agent-lighthouse-core@13.1.12

## 0.0.63

### Patch Changes

- Updated dependencies [892b9f0]
  - @forkpoint/agent-lighthouse-core@13.1.11

## 0.0.62

### Patch Changes

- Updated dependencies [25282f0]
  - @forkpoint/agent-lighthouse-core@13.1.10

## 0.0.61

### Patch Changes

- Updated dependencies [102c20c]
- Updated dependencies [c70292d]
  - @forkpoint/agent-lighthouse-core@13.1.9

## 0.0.60

### Patch Changes

- Updated dependencies [64ac750]
  - @forkpoint/agent-lighthouse-core@13.1.8

## 0.0.59

### Patch Changes

- Updated dependencies [96174f1]
  - @forkpoint/agent-lighthouse-core@13.1.7

## 0.0.58

### Patch Changes

- Updated dependencies [039fd58]
  - @forkpoint/agent-lighthouse-core@13.1.6

## 0.0.57

### Patch Changes

- Updated dependencies [2da27ab]
  - @forkpoint/agent-lighthouse-core@13.1.5

## 0.0.56

### Patch Changes

- Updated dependencies [9993630]
- Updated dependencies [9993630]
- Updated dependencies [9993630]
  - @forkpoint/agent-lighthouse-core@13.1.4

## 0.0.55

### Patch Changes

- Updated dependencies [f29bbee]
- Updated dependencies [f29bbee]
  - @forkpoint/agent-lighthouse-core@13.1.3

## 0.0.54

### Patch Changes

- Updated dependencies [5ec3ce8]
  - @forkpoint/agent-lighthouse-core@13.1.2

## 0.0.53

### Patch Changes

- Updated dependencies [0e31568]
  - @forkpoint/agent-lighthouse-core@13.1.1

## 0.0.52

### Patch Changes

- Updated dependencies [7c1fb68]
- Updated dependencies [7c1fb68]
  - @forkpoint/agent-lighthouse-core@13.1.0

## 0.0.51

### Patch Changes

- Updated dependencies [051bd10]
  - @forkpoint/agent-lighthouse-core@13.0.1

## 0.0.50

### Patch Changes

- Updated dependencies [264ae4e]
- Updated dependencies [197396e]
  - @forkpoint/agent-lighthouse-core@13.0.0

## 0.0.49

### Patch Changes

- Updated dependencies [ba4d680]
- Updated dependencies [7b420d4]
- Updated dependencies [d14ad8a]
- Updated dependencies [7b420d4]
- Updated dependencies [da4bc80]
  - @forkpoint/agent-lighthouse-core@12.2.0

## 0.0.48

### Patch Changes

- Updated dependencies [1d9e442]
  - @forkpoint/agent-lighthouse-core@12.1.1

## 0.0.47

### Patch Changes

- e8f4148: Distinguish verdicts from total checks in the website report viewer. Add `formatUnscoredReasons` to explain unscored totals in the terminal, Markdown and HTML.

  Add the optional `cli-version` Action input for repeatable CI scans. Add `assessedVitals` to the MCP scan response so agents can distinguish unavailable data from measured zero. Keep the existing numeric `vitals` field. Give task server users persistent input labels, status announcements and recovery guidance. Repair evidence links and clarify setup and rescan instructions.

  Label fetch progress as attempts. Explain an empty HTML report instead of showing the filter message, and hide that message without relying on utility classes.

- Updated dependencies [b785191]
  - @forkpoint/agent-lighthouse-core@12.1.0

## 0.0.46

### Patch Changes

- Updated dependencies [5bcff8a]
- Updated dependencies [5bcff8a]
- Updated dependencies [5bcff8a]
- Updated dependencies [5bcff8a]
- Updated dependencies [5bcff8a]
- Updated dependencies [5bcff8a]
- Updated dependencies [5bcff8a]
- Updated dependencies [5bcff8a]
- Updated dependencies [5bcff8a]
  - @forkpoint/agent-lighthouse-core@12.0.0

## 0.0.45

### Patch Changes

- 009534e: Show readiness dimensions without measurements as not assessed in HTML reports and generated summaries. Preserve measured zeroes, label partial results as sample only when the overall score is unavailable, and show the recorded reason in the website report viewer. Core exposes `readinessVitalsForDisplay` for consumers that need to distinguish unavailable dimensions from measured scores.
- Updated dependencies [009534e]
- Updated dependencies [0dba03c]
- Updated dependencies [009534e]
- Updated dependencies [009534e]
- Updated dependencies [009534e]
- Updated dependencies [009534e]
  - @forkpoint/agent-lighthouse-core@11.1.0

## 0.0.44

### Patch Changes

- Updated dependencies [ec1b516]
- Updated dependencies [ec1b516]
- Updated dependencies [ec1b516]
- Updated dependencies [ec1b516]
- Updated dependencies [ec1b516]
  - @forkpoint/agent-lighthouse-core@11.0.0

## 0.0.43

### Patch Changes

- f5eca71: Add compact and portable scan reports via `toPortableReport`, `hydratePortableReport`, and the CLI `--output portable` format.

  - Save the complete report as standard gzip-compressed JSON (`.json.gz`), preserving recorded scores, audit metadata and findings.
  - Validate the report and enforce compressed and expanded size limits when reading it.
  - Open gzip reports locally in the website's report inspector.

- Updated dependencies [f5eca71]
  - @forkpoint/agent-lighthouse-core@10.10.0

## 0.0.42

### Patch Changes

- Updated dependencies [fab98df]
- Updated dependencies [f584986]
- Updated dependencies [8892383]
  - @forkpoint/agent-lighthouse-core@10.9.1

## 0.0.41

### Patch Changes

- 93735b8: Show how many sampled pages were read beside the overall score in terminal, HTML, Markdown and the report inspector. Older reports still show their recorded scanned page count.
- Updated dependencies [d769985]
- Updated dependencies [31d54f4]
- Updated dependencies [13e0ac7]
  - @forkpoint/agent-lighthouse-core@10.9.0

## 0.0.40

### Patch Changes

- Updated dependencies [831bf55]
  - @forkpoint/agent-lighthouse-core@10.8.0

## 0.0.39

### Patch Changes

- Updated dependencies [179ceaa]
- Updated dependencies [82c628d]
  - @forkpoint/agent-lighthouse-core@10.7.0

## 0.0.38

### Patch Changes

- Updated dependencies [add6101]
- Updated dependencies [57b22e7]
- Updated dependencies [57b22e7]
- Updated dependencies [57b22e7]
  - @forkpoint/agent-lighthouse-core@10.6.0

## 0.0.37

### Patch Changes

- Updated dependencies [dc3cd64]
- Updated dependencies [bdad5d7]
  - @forkpoint/agent-lighthouse-core@10.5.3

## 0.0.36

### Patch Changes

- Updated dependencies [cf0ee70]
  - @forkpoint/agent-lighthouse-core@10.5.2

## 0.0.35

### Patch Changes

- Updated dependencies [1a3609c]
  - @forkpoint/agent-lighthouse-core@10.5.1

## 0.0.34

### Patch Changes

- Updated dependencies [69b3516]
- Updated dependencies [3feab9c]
- Updated dependencies [69b3516]
- Updated dependencies [69b3516]
  - @forkpoint/agent-lighthouse-core@10.5.0

## 0.0.33

### Patch Changes

- 19232eb: Correct the `machine-discovery/no-broken-links` Limits text: a redirect loop reported for a link can come from a cookie set on an earlier page, which the probe does not send. A JavaScript challenge cannot cause it, because browsers do not run script in a redirect response.

## 0.0.32

### Patch Changes

- Updated dependencies [9b666d8]
  - @forkpoint/agent-lighthouse-core@10.4.1

## 0.0.31

### Patch Changes

- Updated dependencies [b7388ad]
- Updated dependencies [19cd6aa]
  - @forkpoint/agent-lighthouse-core@10.4.0

## 0.0.30

### Patch Changes

- Updated dependencies [33f7e6e]
- Updated dependencies [33f7e6e]
  - @forkpoint/agent-lighthouse-core@10.3.0

## 0.0.29

### Patch Changes

- 8f0a1fe: Redirect the removed benchmark guide at `/docs/benchmark/` to the quickstart instead of returning 404. Add FormFlow's honeypot field to the scan help form, so a bot that fills it is stored as spam while people see no change.
- Updated dependencies [4144a23]
- Updated dependencies [3fbf918]
  - @forkpoint/agent-lighthouse-core@10.2.0

## 0.0.28

### Patch Changes

- fbc7535: Limit repository validation to deterministic unit and contract tests. Remove public-site scan jobs and their input data. Remove the obsolete comparison guide from website navigation.
- 4648663: Record the URL that answered a page request when redirects moved it to another page. `pageAttempts[].finalUrl` is new and optional; it is absent when the requested URL answered, or when only a trailing slash or fragment differs, and it never carries credentials. The page scope in terminal, HTML, Markdown and the website report viewer now reads `Fetch: https://example.com (redirected to https://www.example.com/) — read, HTTP 200`.
- 28728fd: Add a scan help request form backed by ForkPoint FormFlow. Support native form submission and inline success and error feedback without subscribing visitors to marketing emails.
- Updated dependencies [45a1d88]
- Updated dependencies [cb638ba]
- Updated dependencies [4648663]
- Updated dependencies [fbc7535]
- Updated dependencies [6a5d1ab]
- Updated dependencies [1dbf1e7]
  - @forkpoint/agent-lighthouse-core@10.1.0

## 0.0.27

### Patch Changes

- Updated dependencies [80adba8]
- Updated dependencies [80adba8]
- Updated dependencies [80adba8]
- Updated dependencies [80adba8]
- Updated dependencies [80adba8]
- Updated dependencies [80adba8]
- Updated dependencies [80adba8]
  - @forkpoint/agent-lighthouse-core@10.0.0

## 0.0.26

### Patch Changes

- Updated dependencies [bd056c3]
  - @forkpoint/agent-lighthouse-core@9.2.1

## 0.0.25

### Patch Changes

- Updated dependencies [7c55327]
  - @forkpoint/agent-lighthouse-core@9.2.0

## 0.0.24

### Patch Changes

- Updated dependencies [553713d]
- Updated dependencies [d78c3a1]
- Updated dependencies [88dce89]
  - @forkpoint/agent-lighthouse-core@9.1.1

## 0.0.23

### Patch Changes

- Updated dependencies [f182e70]
- Updated dependencies [4b769cd]
- Updated dependencies [5ccff8e]
- Updated dependencies [e44348d]
  - @forkpoint/agent-lighthouse-core@9.1.0

## 0.0.22

### Patch Changes

- Updated dependencies [38a9890]
- Updated dependencies [9b3361a]
- Updated dependencies [b6cb4ef]
- Updated dependencies [b6cb4ef]
  - @forkpoint/agent-lighthouse-core@9.0.0

## 0.0.21

### Patch Changes

- Updated dependencies [d95c15b]
- Updated dependencies [d95c15b]
- Updated dependencies [2e8021f]
- Updated dependencies [d95c15b]
- Updated dependencies [2e8021f]
- Updated dependencies [2e8021f]
- Updated dependencies [2e8021f]
- Updated dependencies [d95c15b]
  - @forkpoint/agent-lighthouse-core@8.0.1

## 0.0.20

### Patch Changes

- Updated dependencies [16fb09f]
- Updated dependencies [16fb09f]
- Updated dependencies [16fb09f]
- Updated dependencies [3133998]
- Updated dependencies [95891cb]
- Updated dependencies [7b3261e]
- Updated dependencies [60926ee]
- Updated dependencies [c97cf1d]
- Updated dependencies [7b3261e]
- Updated dependencies [3f6d916]
- Updated dependencies [02498cf]
- Updated dependencies [16fb09f]
- Updated dependencies [105099d]
- Updated dependencies [2628c5b]
- Updated dependencies [16fb09f]
- Updated dependencies [7b3261e]
- Updated dependencies [862c93b]
- Updated dependencies [548691c]
- Updated dependencies [3c31305]
- Updated dependencies [b355ab4]
- Updated dependencies [4e07fdd]
- Updated dependencies [721d7b3]
- Updated dependencies [7b3261e]
- Updated dependencies [8eb98ae]
- Updated dependencies [16fb09f]
  - @forkpoint/agent-lighthouse-core@8.0.0

## 0.0.19

### Patch Changes

- Updated dependencies [dcdb0a5]
- Updated dependencies [e3d256b]
  - @forkpoint/agent-lighthouse-core@7.3.0

## 0.0.18

### Patch Changes

- Updated dependencies [6e57533]
  - @forkpoint/agent-lighthouse-core@7.2.0

## 0.0.17

### Patch Changes

- Updated dependencies [d5287b1]
  - @forkpoint/agent-lighthouse-core@7.1.1

## 0.0.16

### Patch Changes

- Updated dependencies [676a9c3]
  - @forkpoint/agent-lighthouse-core@7.1.0

## 0.0.15

### Patch Changes

- Updated dependencies [ad20912]
- Updated dependencies [ad20912]
  - @forkpoint/agent-lighthouse-core@7.0.1

## 0.0.14

### Patch Changes

- Updated dependencies [d524d37]
- Updated dependencies [d524d37]
- Updated dependencies [d524d37]
- Updated dependencies [d524d37]
- Updated dependencies [d524d37]
- Updated dependencies [d524d37]
- Updated dependencies [d524d37]
- Updated dependencies [d524d37]
- Updated dependencies [d524d37]
- Updated dependencies [d524d37]
- Updated dependencies [dbbac43]
- Updated dependencies [d524d37]
- Updated dependencies [d524d37]
- Updated dependencies [d524d37]
  - @forkpoint/agent-lighthouse-core@7.0.0

## 0.0.13

### Patch Changes

- Updated dependencies [c677b51]
- Updated dependencies [c677b51]
- Updated dependencies [c677b51]
- Updated dependencies [c677b51]
- Updated dependencies [c677b51]
- Updated dependencies [c677b51]
- Updated dependencies [c677b51]
- Updated dependencies [c677b51]
- Updated dependencies [c677b51]
- Updated dependencies [c677b51]
- Updated dependencies [c677b51]
- Updated dependencies [c677b51]
- Updated dependencies [c677b51]
- Updated dependencies [c677b51]
- Updated dependencies [c677b51]
- Updated dependencies [c677b51]
- Updated dependencies [c677b51]
- Updated dependencies [c677b51]
- Updated dependencies [aa678a5]
- Updated dependencies [aa678a5]
- Updated dependencies [aa678a5]
- Updated dependencies [aa678a5]
- Updated dependencies [aa678a5]
- Updated dependencies [c677b51]
- Updated dependencies [c677b51]
- Updated dependencies [c677b51]
- Updated dependencies [c677b51]
- Updated dependencies [c677b51]
- Updated dependencies [c677b51]
- Updated dependencies [c677b51]
- Updated dependencies [c677b51]
- Updated dependencies [c677b51]
- Updated dependencies [c677b51]
- Updated dependencies [c677b51]
- Updated dependencies [c677b51]
- Updated dependencies [c677b51]
- Updated dependencies [c677b51]
- Updated dependencies [c677b51]
  - @forkpoint/agent-lighthouse-core@6.0.0

## 0.0.12

### Patch Changes

- Updated dependencies [b2ddf0b]
- Updated dependencies [8866724]
  - @forkpoint/agent-lighthouse-core@5.2.0

## 0.0.11

### Patch Changes

- Updated dependencies [c43c7ec]
  - @forkpoint/agent-lighthouse-core@5.1.1

## 0.0.10

### Patch Changes

- Updated dependencies [069a482]
  - @forkpoint/agent-lighthouse-core@5.1.0

## 0.0.9

### Patch Changes

- ba28c19: Add the agentic readiness skill and its public installation guide. The skill uses Agent Lighthouse reports plus source-code review to guide stack-neutral fixes that help AI agents discover, read, cite and act on a website, with separate local and deployed verification. Package the skill as the Agent Lighthouse plugin with a repository marketplace for Claude Code and Codex, plus installation instructions. The plugin version follows the CLI version. The CLI and MCP npm packages remain separate.
- 004455e: Stop showing "no data" as a failing grade. A category where no scored check reached a verdict now reads "Not assessed" in the terminal, HTML and Markdown reports and in the website's report viewer instead of "0 / 100", and it no longer drags its section group's score down: group scores are weighted by assessed evidence mass, the same rule the overall score uses. The scan summary no longer names such a category as the primary improvement area, and an unscored scan's summary says "not scored" instead of "Overall Readiness null%". Category check counts include scored-tier checks the scan ran as informative (page-typed audits on a detected page type) in the not-scored count. Core exports `isCategoryAssessed`, `categoryAssessedMass` and `generateScanSummary`, and the report package re-exports core's summary instead of keeping its own copy; the MCP `audit_website` summary adds `assessed` to each category. `--assert-category` fails an unassessed category as "not assessed" instead of "scored 0".
- Updated dependencies [2b77990]
- Updated dependencies [e1fa8a6]
- Updated dependencies [004455e]
  - @forkpoint/agent-lighthouse-core@5.0.0

## 0.0.8

### Patch Changes

- 7234860: Redesign the public site with light and dark themes, plain-language product copy, and an online scan entry point for Agentic Storefront. Preserve the technical reference, local report viewer, and score-sharing tools.

  Apply the approved Agent Lighthouse branding to the README and site header, browser icons, and social image. Add a public brand kit page with logo downloads and usage guidance.
  - @forkpoint/agent-lighthouse-core@4.2.2

## 0.0.7

### Patch Changes

- Updated dependencies [287796a]
  - @forkpoint/agent-lighthouse-core@4.2.1

## 0.0.6

### Patch Changes

- Updated dependencies [93afb49]
  - @forkpoint/agent-lighthouse-core@4.2.0

## 0.0.5

### Patch Changes

- Updated dependencies [c1a9976]
  - @forkpoint/agent-lighthouse-core@4.1.0

## 0.0.4

### Patch Changes

- Updated dependencies [2dbff0b]
- Updated dependencies [67876d7]
- Updated dependencies [9caf97b]
- Updated dependencies [adf2bce]
- Updated dependencies [5e9b931]
- Updated dependencies [a719d16]
- Updated dependencies [4cce959]
- Updated dependencies [9c0f4b8]
- Updated dependencies [8b5e768]
- Updated dependencies [7dea552]
- Updated dependencies [1a20739]
- Updated dependencies [85e77e1]
- Updated dependencies [88cb080]
- Updated dependencies [dcef5af]
- Updated dependencies [56ab5ea]
- Updated dependencies [e86bf9a]
- Updated dependencies [18c3416]
- Updated dependencies [a719d16]
- Updated dependencies [a719d16]
- Updated dependencies [a719d16]
- Updated dependencies [64c23e7]
- Updated dependencies [a719d16]
- Updated dependencies [a719d16]
- Updated dependencies [a719d16]
- Updated dependencies [2cbdd13]
- Updated dependencies [111cdbf]
- Updated dependencies [a719d16]
- Updated dependencies [a719d16]
- Updated dependencies [cebbba0]
- Updated dependencies [a719d16]
- Updated dependencies [5f612b6]
- Updated dependencies [4cce959]
  - @forkpoint/agent-lighthouse-core@4.0.0

## 0.0.3

### Patch Changes

- Updated dependencies [90d815b]
- Updated dependencies [90d815b]
- Updated dependencies [90d815b]
- Updated dependencies [90d815b]
- Updated dependencies [90d815b]
  - @forkpoint/agent-lighthouse-core@3.1.0

## 0.0.2

### Patch Changes

- Updated dependencies [13082c6]
- Updated dependencies [13082c6]
- Updated dependencies [13082c6]
- Updated dependencies [13082c6]
- Updated dependencies [13082c6]
- Updated dependencies [13082c6]
  - @forkpoint/agent-lighthouse-core@3.0.0

## 0.0.1

### Patch Changes

- Updated dependencies [3d23272]
- Updated dependencies [3d23272]
- Updated dependencies [3d23272]
- Updated dependencies [40064df]
- Updated dependencies [40064df]
- Updated dependencies [d2d16ba]
- Updated dependencies [3d23272]
- Updated dependencies [d2d16ba]
- Updated dependencies [3d23272]
- Updated dependencies [3d23272]
- Updated dependencies [3d23272]
- Updated dependencies [3d23272]
- Updated dependencies [3d23272]
- Updated dependencies [3d23272]
- Updated dependencies [3d23272]
- Updated dependencies [3d23272]
- Updated dependencies [40064df]
- Updated dependencies [40064df]
- Updated dependencies [3d23272]
- Updated dependencies [3d23272]
- Updated dependencies [3d23272]
- Updated dependencies [3d23272]
- Updated dependencies [3d23272]
- Updated dependencies [3d23272]
- Updated dependencies [b0adaf5]
- Updated dependencies [b0adaf5]
- Updated dependencies [b0adaf5]
- Updated dependencies [b0adaf5]
- Updated dependencies [b0adaf5]
- Updated dependencies [b0adaf5]
- Updated dependencies [b0adaf5]
- Updated dependencies [b0adaf5]
- Updated dependencies [b0adaf5]
- Updated dependencies [3d23272]
- Updated dependencies [b0adaf5]
  - @forkpoint/agent-lighthouse-core@2.0.0
