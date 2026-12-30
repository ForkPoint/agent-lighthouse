# @forkpoint/agent-lighthouse

## 13.1.14

### Patch Changes

- f61543a: Reject invalid or missing `--timeout` arguments even when another occurrence supplies a valid budget.
- f61543a: Report a missing `--log-level` argument before starting the scan, even when another occurrence supplies a level.
- f61543a: Reject whitespace-only `serve` flag values before binding a port or configuring authentication.
- Updated dependencies [f61543a]
- Updated dependencies [f61543a]
- Updated dependencies [f61543a]
- Updated dependencies [f61543a]
- Updated dependencies [739478b]
  - @forkpoint/agent-lighthouse-core@13.1.14
  - @forkpoint/agent-lighthouse-report@13.1.14
  - @forkpoint/agent-lighthouse-server@13.1.14

## 13.1.13

### Patch Changes

- Updated dependencies [c608c0d]
  - @forkpoint/agent-lighthouse-core@13.1.13
  - @forkpoint/agent-lighthouse-report@13.1.13
  - @forkpoint/agent-lighthouse-server@13.1.13

## 13.1.12

### Patch Changes

- Updated dependencies [f24861a]
  - @forkpoint/agent-lighthouse-core@13.1.12
  - @forkpoint/agent-lighthouse-report@13.1.12
  - @forkpoint/agent-lighthouse-server@13.1.12

## 13.1.11

### Patch Changes

- Updated dependencies [892b9f0]
  - @forkpoint/agent-lighthouse-core@13.1.11
  - @forkpoint/agent-lighthouse-report@13.1.11
  - @forkpoint/agent-lighthouse-server@13.1.11

## 13.1.10

### Patch Changes

- Updated dependencies [25282f0]
  - @forkpoint/agent-lighthouse-core@13.1.10
  - @forkpoint/agent-lighthouse-report@13.1.10
  - @forkpoint/agent-lighthouse-server@13.1.10

## 13.1.9

### Patch Changes

- Updated dependencies [102c20c]
- Updated dependencies [c70292d]
  - @forkpoint/agent-lighthouse-core@13.1.9
  - @forkpoint/agent-lighthouse-report@13.1.9
  - @forkpoint/agent-lighthouse-server@13.1.9

## 13.1.8

### Patch Changes

- Updated dependencies [64ac750]
  - @forkpoint/agent-lighthouse-core@13.1.8
  - @forkpoint/agent-lighthouse-report@13.1.8
  - @forkpoint/agent-lighthouse-server@13.1.8

## 13.1.7

### Patch Changes

- Updated dependencies [96174f1]
  - @forkpoint/agent-lighthouse-core@13.1.7
  - @forkpoint/agent-lighthouse-report@13.1.7
  - @forkpoint/agent-lighthouse-server@13.1.7

## 13.1.6

### Patch Changes

- Updated dependencies [039fd58]
  - @forkpoint/agent-lighthouse-core@13.1.6
  - @forkpoint/agent-lighthouse-report@13.1.6
  - @forkpoint/agent-lighthouse-server@13.1.6

## 13.1.5

### Patch Changes

- Updated dependencies [2da27ab]
  - @forkpoint/agent-lighthouse-core@13.1.5
  - @forkpoint/agent-lighthouse-report@13.1.5
  - @forkpoint/agent-lighthouse-server@13.1.5

## 13.1.4

### Patch Changes

- Updated dependencies [9993630]
- Updated dependencies [9993630]
- Updated dependencies [9993630]
  - @forkpoint/agent-lighthouse-core@13.1.4
  - @forkpoint/agent-lighthouse-report@13.1.4
  - @forkpoint/agent-lighthouse-server@13.1.4

## 13.1.3

### Patch Changes

- Updated dependencies [f29bbee]
- Updated dependencies [f29bbee]
  - @forkpoint/agent-lighthouse-core@13.1.3
  - @forkpoint/agent-lighthouse-report@13.1.3
  - @forkpoint/agent-lighthouse-server@13.1.3

## 13.1.2

### Patch Changes

- Updated dependencies [5ec3ce8]
  - @forkpoint/agent-lighthouse-core@13.1.2
  - @forkpoint/agent-lighthouse-report@13.1.2
  - @forkpoint/agent-lighthouse-server@13.1.2

## 13.1.1

### Patch Changes

- Updated dependencies [0e31568]
  - @forkpoint/agent-lighthouse-core@13.1.1
  - @forkpoint/agent-lighthouse-report@13.1.1
  - @forkpoint/agent-lighthouse-server@13.1.1

## 13.1.0

### Patch Changes

- Updated dependencies [7c1fb68]
- Updated dependencies [7c1fb68]
  - @forkpoint/agent-lighthouse-core@13.1.0
  - @forkpoint/agent-lighthouse-report@13.1.0
  - @forkpoint/agent-lighthouse-server@13.1.0

## 13.0.1

### Patch Changes

- Updated dependencies [051bd10]
  - @forkpoint/agent-lighthouse-core@13.0.1
  - @forkpoint/agent-lighthouse-report@13.0.1
  - @forkpoint/agent-lighthouse-server@13.0.1

## 13.0.0

### Patch Changes

- Updated dependencies [264ae4e]
- Updated dependencies [197396e]
  - @forkpoint/agent-lighthouse-core@13.0.0
  - @forkpoint/agent-lighthouse-report@13.0.0
  - @forkpoint/agent-lighthouse-server@13.0.0

## 12.2.0

### Patch Changes

- Updated dependencies [ba4d680]
- Updated dependencies [7b420d4]
- Updated dependencies [d14ad8a]
- Updated dependencies [7b420d4]
- Updated dependencies [da4bc80]
  - @forkpoint/agent-lighthouse-core@12.2.0
  - @forkpoint/agent-lighthouse-report@12.2.0
  - @forkpoint/agent-lighthouse-server@12.2.0

## 12.1.1

### Patch Changes

- f7cca68: After an interactive terminal report, the CLI prints one line on stderr asking for a GitHub star. It stays silent in CI, when output is not a terminal, and with `--silent` or `--progress-json`; `AGENT_LIGHTHOUSE_NO_STAR=1` turns it off. The HTML report footer links to the repository to star it.
- Updated dependencies [1d9e442]
- Updated dependencies [f7cca68]
  - @forkpoint/agent-lighthouse-core@12.1.1
  - @forkpoint/agent-lighthouse-report@12.1.1
  - @forkpoint/agent-lighthouse-server@12.1.1

## 12.1.0

### Minor Changes

- e8f4148: Distinguish verdicts from total checks in the website report viewer. Add `formatUnscoredReasons` to explain unscored totals in the terminal, Markdown and HTML.

  Add the optional `cli-version` Action input for repeatable CI scans. Add `assessedVitals` to the MCP scan response so agents can distinguish unavailable data from measured zero. Keep the existing numeric `vitals` field. Give task server users persistent input labels, status announcements and recovery guidance. Repair evidence links and clarify setup and rescan instructions.

  Label fetch progress as attempts. Explain an empty HTML report instead of showing the filter message, and hide that message without relying on utility classes.

### Patch Changes

- Updated dependencies [e8f4148]
- Updated dependencies [b785191]
  - @forkpoint/agent-lighthouse-report@12.1.0
  - @forkpoint/agent-lighthouse-server@12.1.0
  - @forkpoint/agent-lighthouse-core@12.1.0

## 12.0.0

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
  - @forkpoint/agent-lighthouse-report@12.0.0
  - @forkpoint/agent-lighthouse-server@12.0.0

## 11.1.0

### Patch Changes

- 009534e: Validate category assertion names before scanning and fail positive CI thresholds when scored audits in their scope error. The GitHub Action publishes reports from the current run, including completed reports from failed assertions.
- Updated dependencies [009534e]
- Updated dependencies [0dba03c]
- Updated dependencies [009534e]
- Updated dependencies [009534e]
- Updated dependencies [009534e]
- Updated dependencies [009534e]
  - @forkpoint/agent-lighthouse-core@11.1.0
  - @forkpoint/agent-lighthouse-report@11.1.0
  - @forkpoint/agent-lighthouse-server@11.1.0

## 11.0.0

### Patch Changes

- ec1b516: Show page sample limits and checks without a verdict. Distinguish rate limits and connection failures from access refusals. HTML, Markdown and terminal reports surface prioritized fixes and warnings with their evidence grade when available.

  The report package also exposes formatting helpers for applications that build their own reports.

  Saved HTML reports include their styles and open offline without loading a remote script.

- Updated dependencies [ec1b516]
- Updated dependencies [ec1b516]
- Updated dependencies [ec1b516]
- Updated dependencies [ec1b516]
- Updated dependencies [ec1b516]
- Updated dependencies [ec1b516]
  - @forkpoint/agent-lighthouse-core@11.0.0
  - @forkpoint/agent-lighthouse-report@11.0.0
  - @forkpoint/agent-lighthouse-server@11.0.0

## 10.10.0

### Minor Changes

- f5eca71: Add compact and portable scan reports via `toPortableReport`, `hydratePortableReport`, and the CLI `--output portable` format.

  - Save the complete report as standard gzip-compressed JSON (`.json.gz`), preserving recorded scores, audit metadata and findings.
  - Validate the report and enforce compressed and expanded size limits when reading it.
  - Open gzip reports locally in the website's report inspector.

### Patch Changes

- Updated dependencies [f5eca71]
  - @forkpoint/agent-lighthouse-core@10.10.0
  - @forkpoint/agent-lighthouse-report@10.10.0
  - @forkpoint/agent-lighthouse-server@10.10.0

## 10.9.1

### Patch Changes

- Updated dependencies [fab98df]
- Updated dependencies [f584986]
- Updated dependencies [8892383]
  - @forkpoint/agent-lighthouse-core@10.9.1
  - @forkpoint/agent-lighthouse-report@10.9.1
  - @forkpoint/agent-lighthouse-server@10.9.1

## 10.9.0

### Patch Changes

- 93735b8: Show how many sampled pages were read beside the overall score in terminal, HTML, Markdown and the report inspector. Older reports still show their recorded scanned page count.
- Updated dependencies [d769985]
- Updated dependencies [31d54f4]
- Updated dependencies [13e0ac7]
- Updated dependencies [93735b8]
  - @forkpoint/agent-lighthouse-core@10.9.0
  - @forkpoint/agent-lighthouse-report@10.9.0
  - @forkpoint/agent-lighthouse-server@10.9.0

## 10.8.0

### Patch Changes

- Updated dependencies [831bf55]
  - @forkpoint/agent-lighthouse-core@10.8.0
  - @forkpoint/agent-lighthouse-report@10.8.0
  - @forkpoint/agent-lighthouse-server@10.8.0

## 10.7.0

### Patch Changes

- Updated dependencies [179ceaa]
- Updated dependencies [82c628d]
  - @forkpoint/agent-lighthouse-core@10.7.0
  - @forkpoint/agent-lighthouse-report@10.7.0
  - @forkpoint/agent-lighthouse-server@10.7.0

## 10.6.0

### Patch Changes

- Updated dependencies [add6101]
- Updated dependencies [57b22e7]
- Updated dependencies [57b22e7]
- Updated dependencies [57b22e7]
  - @forkpoint/agent-lighthouse-core@10.6.0
  - @forkpoint/agent-lighthouse-report@10.6.0
  - @forkpoint/agent-lighthouse-server@10.6.0

## 10.5.3

### Patch Changes

- Updated dependencies [dc3cd64]
- Updated dependencies [bdad5d7]
  - @forkpoint/agent-lighthouse-core@10.5.3
  - @forkpoint/agent-lighthouse-report@10.5.3
  - @forkpoint/agent-lighthouse-server@10.5.3

## 10.5.2

### Patch Changes

- Updated dependencies [cf0ee70]
  - @forkpoint/agent-lighthouse-core@10.5.2
  - @forkpoint/agent-lighthouse-report@10.5.2
  - @forkpoint/agent-lighthouse-server@10.5.2

## 10.5.1

### Patch Changes

- Updated dependencies [1a3609c]
  - @forkpoint/agent-lighthouse-core@10.5.1
  - @forkpoint/agent-lighthouse-report@10.5.1
  - @forkpoint/agent-lighthouse-server@10.5.1

## 10.5.0

### Patch Changes

- Updated dependencies [69b3516]
- Updated dependencies [3feab9c]
- Updated dependencies [69b3516]
- Updated dependencies [69b3516]
  - @forkpoint/agent-lighthouse-core@10.5.0
  - @forkpoint/agent-lighthouse-report@10.5.0
  - @forkpoint/agent-lighthouse-server@10.5.0

## 10.4.1

### Patch Changes

- Updated dependencies [9b666d8]
  - @forkpoint/agent-lighthouse-core@10.4.1
  - @forkpoint/agent-lighthouse-report@10.4.1
  - @forkpoint/agent-lighthouse-server@10.4.1

## 10.4.0

### Patch Changes

- Updated dependencies [b7388ad]
- Updated dependencies [19cd6aa]
  - @forkpoint/agent-lighthouse-core@10.4.0
  - @forkpoint/agent-lighthouse-report@10.4.0
  - @forkpoint/agent-lighthouse-server@10.4.0

## 10.3.0

### Patch Changes

- Updated dependencies [33f7e6e]
- Updated dependencies [33f7e6e]
  - @forkpoint/agent-lighthouse-core@10.3.0
  - @forkpoint/agent-lighthouse-report@10.3.0
  - @forkpoint/agent-lighthouse-server@10.3.0

## 10.2.0

### Minor Changes

- 42dbe0c: Add `agent-lighthouse --registry`, which prints what the installed version checks: the core version, the number of audits and categories, the count per tier and the registry mass, overall and per category. `--registry --json` prints the `getRegistrySummary()` object. The MCP server gains a `registry_summary` tool with the same JSON. Neither runs a scan. The bundled skill now asks an agent to read the count from the tool rather than quote one.

### Patch Changes

- Updated dependencies [4144a23]
- Updated dependencies [3fbf918]
  - @forkpoint/agent-lighthouse-core@10.2.0
  - @forkpoint/agent-lighthouse-report@10.2.0
  - @forkpoint/agent-lighthouse-server@10.2.0

## 10.1.0

### Patch Changes

- fbc7535: Improve the bundled Agent Lighthouse plugin guidance for declared and detected page populations, obsolete notices, browser snapshot findings, and comparable rescans. Correct MCP capability guidance and valid page types. Add evaluation cases for missing evidence, changed scan scope, and untrusted page instructions.
- Updated dependencies [45a1d88]
- Updated dependencies [cb638ba]
- Updated dependencies [4648663]
- Updated dependencies [fbc7535]
- Updated dependencies [6a5d1ab]
- Updated dependencies [1dbf1e7]
  - @forkpoint/agent-lighthouse-core@10.1.0
  - @forkpoint/agent-lighthouse-report@10.1.0
  - @forkpoint/agent-lighthouse-server@10.1.0

## 10.0.0

### Patch Changes

- Updated dependencies [80adba8]
- Updated dependencies [80adba8]
- Updated dependencies [80adba8]
- Updated dependencies [80adba8]
- Updated dependencies [80adba8]
- Updated dependencies [80adba8]
- Updated dependencies [80adba8]
  - @forkpoint/agent-lighthouse-core@10.0.0
  - @forkpoint/agent-lighthouse-report@10.0.0
  - @forkpoint/agent-lighthouse-server@10.0.0

## 9.2.1

### Patch Changes

- Updated dependencies [bd056c3]
  - @forkpoint/agent-lighthouse-core@9.2.1
  - @forkpoint/agent-lighthouse-server@9.2.1
  - @forkpoint/agent-lighthouse-report@9.2.1

## 9.2.0

### Patch Changes

- Updated dependencies [7c55327]
  - @forkpoint/agent-lighthouse-core@9.2.0
  - @forkpoint/agent-lighthouse-report@9.2.0
  - @forkpoint/agent-lighthouse-server@9.2.0

## 9.1.1

### Patch Changes

- 553713d: Accessibility audits returned another audit's result when run from the CLI or MCP server; scores in operability-safety change.

  Fix the accessibility audits in core's CommonJS build. Up to 9.1.0, every audit built on the shared accessibility rule engine evaluated the rule of `operability-safety/presentation-conflict` instead of its own. That affected 16 audits, among them `label`, `accessible-names`, `aria-roles`, `aria-attributes`, `document-title` and `frame-title`. The CommonJS build is the one the `agent-lighthouse` CLI, the `agent-lighthouse-mcp` server and any `require()` of the packages load. In those, each of the 16 audits reported the verdict of the presentation-role check, and its `expected` text named that rule. The ESM build (`import`) was correct. Audit ids, tiers, grades and weights are unchanged. Sites scanned through the CLI or the MCP server may see these audits, and their operability-safety score, change to what their own rules find.

- Updated dependencies [553713d]
- Updated dependencies [d78c3a1]
- Updated dependencies [88dce89]
  - @forkpoint/agent-lighthouse-core@9.1.1
  - @forkpoint/agent-lighthouse-report@9.1.1
  - @forkpoint/agent-lighthouse-server@9.1.1

## 9.1.0

### Minor Changes

- 5ccff8e: Add page detection to the task server. `POST /detect` reports a page's type, apart from a scan, from either a URL the server fetches once or a browser snapshot the client sends. The server keeps the payload in memory for 10 minutes, and `POST /tasks` with the returned `detectionId` scans that page without fetching the detected response again. `DELETE /detect/:id` drops a payload sooner. `POST /tasks` also accepts a plain `snapshot`. The new repeatable `serve --allow-origin <origin>` flag lets a browser extension call the server with CORS. Scan reports gain an optional `pageIdentity` field that records the detection a scan started from; a detected type stays `detected` and never changes scoring. Core adds `detectPage`, `PayloadOrigin`, and the `targetPage` and `pageIdentity` scan options.

  The fetcher now stops reading a response body once it holds enough for the 5 MB it keeps, instead of buffering the whole body first; the kept text is unchanged.

### Patch Changes

- Updated dependencies [f182e70]
- Updated dependencies [4b769cd]
- Updated dependencies [5ccff8e]
- Updated dependencies [e44348d]
  - @forkpoint/agent-lighthouse-core@9.1.0
  - @forkpoint/agent-lighthouse-report@9.1.0
  - @forkpoint/agent-lighthouse-server@9.1.0

## 9.0.0

### Major Changes

- b6cb4ef: Consumer-evidence review: a new `obsolete` tier, re-grades, and checks that say plainly when nothing reads a file.

  **New tier.** `AuditTier` gains `obsolete`, for things a consumer withdrew, a vendor documents ignoring, whose specification is dead, or that a governing project superseded. An obsolete audit has grade D and weight 0, is not applicable when the thing is absent, warns when it is present, and never fails. Its `deprecated` notice (now with `kind` and an optional `replacement`) names the source and what to use instead. Every report format shows these in an "Obsolete (not scored)" section, separates obsolete checks that did not run from those that found nothing, and leaves them out of category counts. `conditions.unscored.reasons` gains an `obsolete` key; the MCP summary gains `obsoleteFound` and `notices`.

  **Moved to obsolete:** `agent-interfaces/agents-json`, `agent-interfaces/mcp-discovery` (superseded by the MCP Server Card; now only `/.well-known/mcp/servers.json`, with the UCP profile moved to `agentic-commerce/ucp-profile`), `agent-interfaces/search-endpoint` (now only WebSite `SearchAction`), `structured-data/howto-schema`, `structured-data/faqpage-schema`, `access-crawl-control/bravebot`. `agent-interfaces/ai-plugin-json` returns as an obsolete audit (legacy 5.11).

  **No AI vendor reads these:** the five llms.txt audits, `machine-discovery/rss-feed-content`, `machine-discovery/cors-ai-files`, `operability-safety/trust-txt-reciprocity-coherence`, `answer-readiness/meta-author` and `access-crawl-control/chatgpt-user` are informative, carry an `unconsumed` notice, and never warn or fail. A defect is still named in the message. `meta-author` and `howto-schema` now read every page type.

  **Re-graded:**

  - `machine-discovery/websub-hub-advertisement` C to B (scored). `http` hub URLs and hubs that refuse the probe with 401, 403 or 429 no longer warn.
  - `access-crawl-control/tdm-rep` experimental to informative (now runs by default).
  - `access-crawl-control/https-enabled` A to B. The grade rests on Chrome 154's prompt before plain-http sites; a plain-http site now fails at priority high, not critical.
  - `operability-safety/wikidata-round-trip-verification` B to C (informative).
  - `operability-safety/form-autofill-token-coverage` A to B, and now judges credential tokens only. On a sign-in or sign-up form with a password field and no username field, the first email field counts as the account identifier. Contact, address and payment tokens move to the new `operability-safety/profile-autofill-token-coverage` (C, informative).

  **New audits:** `agent-interfaces/a2a-agent-card` (B, scored; A2A `/.well-known/agent-card.json`, IANA permanent), `agentic-commerce/ucp-profile` (B, scored), `operability-safety/change-password-url` (C, informative). A JSON body that lacks the artifact's own keys, such as a catch-all response served at every `/.well-known/` path, counts as no file.

  `operability-safety/synthetic-media-disclosure-validity` now warns instead of failing on bare-token, https and trailing-slash spellings, and reports them in `details.warnings`.

  The public dossier section "Example failure" is renamed "Example finding".

### Minor Changes

- 9b3361a: New informative audit `agent-interfaces/mcp-tool-annotation-coverage` (grade A, informative, weight 0). It costs no score. It reads the tools a declared MCP server already returned from `tools/list` and reports their behaviour hints. It fails when a tool carries neither a boolean `readOnlyHint` nor a boolean `destructiveHint`: hosts treat a tool with no hints as possibly destructive and ask before every call, including calls to tools that only read, and the Claude and ChatGPT directory reviews require a hint on servers submitted to them. It warns when a tool lacks any of `readOnlyHint`, `destructiveHint` and `openWorldHint`, which OpenAI requires as explicit booleans on every tool of a plugin in the ChatGPT Directory. It stays informative because those requirements cover only submitted servers, which the audit cannot detect, and an endpoint found through UCP is often a commerce platform's server the site cannot change. A site with no MCP server, a sign-in wall on `tools/list`, or no tools is not applicable. The audit adds no request: it reuses the shared `tools/list` read. The registry grows from 220 to 221 audits.
- b6cb4ef: Add `agent-lighthouse serve` and the new `@forkpoint/agent-lighthouse-server`
  package: scans run as tasks, and their progress streams to a browser over
  Server-Sent Events, with a JSON polling route as a fallback. Core emits a new
  `phase:total` scan event when a phase's planned total changes.

### Patch Changes

- Updated dependencies [38a9890]
- Updated dependencies [9b3361a]
- Updated dependencies [b6cb4ef]
- Updated dependencies [b6cb4ef]
  - @forkpoint/agent-lighthouse-core@9.0.0
  - @forkpoint/agent-lighthouse-report@9.0.0
  - @forkpoint/agent-lighthouse-server@9.0.0

## 8.0.1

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
  - @forkpoint/agent-lighthouse-report@8.0.1

## 8.0.0

### Major Changes

- 548691c: Remove presets. A preset never changed which audits run or how they score after v2 replaced category weights with evidence mass; it only printed a name in the run header, and its descriptions claimed otherwise.

  - Core no longer exports `PresetName`, `PRESETS`, `getPreset` or `PresetOptions`, and `AgentLighthouseConfig` has no `preset` field.
  - The CLI drops `-p`/`--preset` and the config key `preset`, and the run header no longer names a preset. The CLI ignores flags and config keys it does not know, so a script that still passes them keeps running unchanged.
  - The GitHub Action drops its `preset` input. A workflow that still sets it gets GitHub's unexpected-input warning; the run is not affected.

  Use `--categories` to narrow a scan.

### Minor Changes

- 2628c5b: Log lines say where they came from. Besides `site`, `scan` and `component`, each line now carries the scan `phase`, the `audit` whose run wrote it (also for the requests and gatherer work that audit started), and the `gatherer` whose shared work wrote it. Warn and error lines also carry `caller`, the source file and line. The CLI turns on source maps so `caller` names the source file, not the bundle. One `jq` query over a `--log-file` now shows which audit sent which requests.
- 4e07fdd: Structured logging.

  - Every line carries a time, a level, a message and fields: the site, the scan id and the component that wrote it. Components are fields from child loggers, not prefixes in the message.
  - `runScan` takes a `logger` option. Any logger with pino's methods works, pino included, and every line of that scan goes to it. Calls use pino's order, `log.info({ fields }, "Message")`.
  - `runScan` takes a `scanId` option and now fills the report's `scanId`, which was always empty. Omitted, it is a random UUID. Log lines carry the same id, so a log and its report join on it.
  - New `trace` level below `debug`. Levels: `error` for scanner faults (with the stack), `warn` for what changes a result, `info` for one line per scan, `debug` for decisions and phases, `trace` for each request and audit.
  - Field names follow OpenTelemetry where it has one (`http.request.method`, `url.full`, `http.response.status_code`, `user_agent.original`); durations are `durationMs`; errors are `err` with `type`, `message`, `stack`, `code` and `cause`.
  - The logger removes credentials before it writes: a URL's `user:password@` anywhere in a line, and the value of keys named like a secret (`authorization`, `cookie`, `token` and similar). The old debug line that printed the scan URL with its credentials is gone.
  - Logs go to stderr only; before, debug and info lines went to stdout.
  - A failed request is now a debug line. The scan logs one warning that counts the failures by error code, and one when requests are still open after the audits.
  - New CLI flags: `--log-level <level>` sets the terminal level (default `warn`), and `--log-file <path>` appends every line as JSON. `LOG_FORMAT=json` writes JSON to stderr. An unknown `LOG_LEVEL` now warns and falls back to `info` instead of turning on every level.
  - Core exports `LogField`, `LoggerLike`, `withLogContext`, `LogFormat`, `formatLogRecord`, `parseLogLevel`, `parseLogFormat`, `logger.child()`, `logger.addSink()` and `logger.isLevelEnabled()`.

### Patch Changes

- 7b3261e: Three command-line fixes. `--help` exits 0 instead of 1, and asks for help wherever it appears. Flags may come before the URL: `agent-lighthouse --timeout 30 https://example.com` scans the URL instead of reporting "No target URL specified". The "Auditing …" line no longer echoes a `user:password@` part of the target URL.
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
  - @forkpoint/agent-lighthouse-report@8.0.0

## 7.3.0

### Patch Changes

- Updated dependencies [dcdb0a5]
- Updated dependencies [e3d256b]
  - @forkpoint/agent-lighthouse-core@7.3.0
  - @forkpoint/agent-lighthouse-report@7.3.0

## 7.2.0

### Minor Changes

- 6e57533: Add optional versioned browser-rendered HTML snapshot input and a separate, unscored browser assessment. Reuse the existing parser and audit runner for six individually reviewed DOM checks. Keep crawler findings, scoring, coverage, HTTP evidence gates, and URL-only behavior unchanged.

  Export browser-safe snapshot contracts and validation schemas. Preserve snapshot provenance, capture conditions, coverage, and missing-evidence reasons through JSON, hydration, shared views, HTML, Markdown, terminal output, CLI config, and MCP. Bound and validate untrusted input without executing or fetching snapshot resources. The bump is minor: the report gains an optional field and the scan gains an optional input; no existing id, tier, grade, weight or field changes.

### Patch Changes

- Updated dependencies [6e57533]
  - @forkpoint/agent-lighthouse-core@7.2.0
  - @forkpoint/agent-lighthouse-report@7.2.0

## 7.1.1

### Patch Changes

- d5287b1: Reject malformed, non-finite, missing, and out-of-range CLI score thresholds before scanning. Keep zero thresholds valid. Guard tier and recommendation lookups against inherited object keys.

  Keep the latest selected report in the website viewer, announce unscored reports clearly, and show manual-copy guidance when clipboard support is unavailable.

- Updated dependencies [d5287b1]
  - @forkpoint/agent-lighthouse-core@7.1.1
  - @forkpoint/agent-lighthouse-report@7.1.1

## 7.1.0

### Patch Changes

- Updated dependencies [676a9c3]
  - @forkpoint/agent-lighthouse-core@7.1.0
  - @forkpoint/agent-lighthouse-report@7.1.0

## 7.0.1

### Patch Changes

- ad20912: Print an object or array `timeout` or `pageType` from the config file as JSON
  in the error message, instead of `[object Object]`.
- Updated dependencies [ad20912]
- Updated dependencies [ad20912]
  - @forkpoint/agent-lighthouse-core@7.0.1
  - @forkpoint/agent-lighthouse-report@7.0.1

## 7.0.0

### Major Changes

- d524d37: Separate article purpose from general pages. The page types are now `homepage`,
  `category`, `product`, `article` and `general`. `article` is an editorial page with
  author and date obligations. `general` is any other page, such as about, FAQ, help,
  contact or policy pages, and it is also what the classifier returns when it cannot
  tell, with confidence `unknown`. The `content` and `unknown` page types are removed:
  `--page-type`, config files and the MCP tool refuse them with an error that names
  `general`, and saved reports that carry them read back as `general`. Results add
  classification source, signal strength and signal names. Detected typed findings
  remain informative.

  Make page identity independent of crawl order. Restrict 12 article obligations to
  article-purpose pages and preserve the previous general-page population for 10
  other typed checks. Normalize custom audit metadata to `applicablePageTypes` at
  the runner boundary; accept equivalent `pageTypes` aliases and reject conflicts,
  including conflicts involving empty arrays. Older report conditions remain readable.

  This starts the 7.0.0 contract migration. Mixed-provenance execution, selected-page
  evidence, and the full coverage/report contract remain separate planned work.

- d524d37: Align manual page declarations across SDK, CLI config, and MCP for the v7 applicability contract. Reject invalid declarations before fetching, including malformed override URLs that older SDK versions silently skipped.

  Expose page classification, failed fetches, selected-page coverage, and separate advisory populations in HTML, Markdown, terminal diagnostics, MCP summaries, and the shared report view. Per-audit coverage is listed only for audits with a typed or advisory population, unread inputs, or a warn or fail result, so a passing check over the full sample adds no URL list. Preserve old saved reports without inferring absent evidence. Keep audit counts and scores based on one primary result per audit.

### Minor Changes

- d524d37: Export every string union in the public types as an enum-style constant, so code can name a value instead of repeating a magic string: `PageType`, `PageTypeSource`, `ClassificationConfidence`, `CheckStatus`, `CheckPriority`, `FixEffort`, `ScoreDisplayMode`, `EvidenceGrade`, `AuditTier`, `EvidenceKey`, `ScoreTier`, `FieldStatus`, `CoverageProvenance`, `AttemptOutcome`, `PhaseId`, `LogLevel`, `PresetName`, `HttpMethod`, `AuditOutcome` and `WafProvider` (for example `CheckStatus.Pass`, `PageType.Product`). `OUTPUT_FORMATS` lists the report formats a config file accepts, with the `OutputFormat` type. `PAGE_TYPES` lists every page type. Each type keeps its name and its string values, so code that passes plain strings such as `"pass"` or `"product"` still type-checks. The Zod schemas now read their allowed values from these constants, so a type and its schema cannot drift apart. `AuditMetaSchema` now validates `applicablePageTypes` and `pageTypes` against the page-type enum instead of accepting any string.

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
  - @forkpoint/agent-lighthouse-report@7.0.0

## 6.0.0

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
  - @forkpoint/agent-lighthouse-report@6.0.0

## 5.2.0

### Patch Changes

- Updated dependencies [b2ddf0b]
- Updated dependencies [8866724]
  - @forkpoint/agent-lighthouse-core@5.2.0
  - @forkpoint/agent-lighthouse-report@5.2.0

## 5.1.1

### Patch Changes

- c43c7ec: Generate package declarations with the TypeScript 7 compiler. Keep TypeScript 6 scoped to the Astro website. Public entry points and JavaScript bundle formats remain unchanged.
- Updated dependencies [c43c7ec]
  - @forkpoint/agent-lighthouse-core@5.1.1
  - @forkpoint/agent-lighthouse-report@5.1.1

## 5.1.0

### Patch Changes

- Updated dependencies [069a482]
  - @forkpoint/agent-lighthouse-core@5.1.0
  - @forkpoint/agent-lighthouse-report@5.1.0

## 5.0.0

### Major Changes

- 2b77990: Detect the homepage of a site mounted under a subpath. Page-type detection used to call the scanned URL a homepage only when its path was exactly `/`, so a GitHub project site (`/<project>/`), a store at `/shop/`, a docs portal or a locale root (`/en-us/`) was read as a content page, and article checks ran against its homepage. The scanned URL is now a homepage when its path is a directory and the page's own links say it is a site root: its header's first same-origin link points back at that path, or every same-origin link on the page stays under it. A header inside sectioning content (an article's own header, for example) does not count as the site header, links resolve against the document's `<base href>`, same-page fragment links are ignored, and the fallback rule needs three distinct paths. A section of a larger site, such as `/blog/` whose logo links to `/`, is unaffected. Scans of subpath sites change page type, which audits apply, and their scores — on this project's own docs site, from an unscored content page to a scored homepage.
- e1fa8a6: Discover sitemaps for sites mounted under a subpath. A detected or declared homepage directory supplies the sitemap scope. Robots declarations still come from the origin root; conventional sitemap paths are tried under the mount before origin fallbacks. Shared sitemap entries are filtered to the mount before caps and sampling, so sibling sites cannot supply page verdicts through the sitemap. Relative and malformed entries associated with the site remain visible to sitemap content audits. The sitemap-exists audit no longer fails absence when the child-walk limit or unreadable shared-index children prevented a verdict. Ordinary content-page scans and origin-level files retain their current scope.

### Patch Changes

- 004455e: Stop showing "no data" as a failing grade. A category where no scored check reached a verdict now reads "Not assessed" in the terminal, HTML and Markdown reports and in the website's report viewer instead of "0 / 100", and it no longer drags its section group's score down: group scores are weighted by assessed evidence mass, the same rule the overall score uses. The scan summary no longer names such a category as the primary improvement area, and an unscored scan's summary says "not scored" instead of "Overall Readiness null%". Category check counts include scored-tier checks the scan ran as informative (page-typed audits on a detected page type) in the not-scored count. Core exports `isCategoryAssessed`, `categoryAssessedMass` and `generateScanSummary`, and the report package re-exports core's summary instead of keeping its own copy; the MCP `audit_website` summary adds `assessed` to each category. `--assert-category` fails an unassessed category as "not assessed" instead of "scored 0".
- Updated dependencies [2b77990]
- Updated dependencies [e1fa8a6]
- Updated dependencies [004455e]
  - @forkpoint/agent-lighthouse-core@5.0.0
  - @forkpoint/agent-lighthouse-report@5.0.0

## 4.2.2

### Patch Changes

- Updated dependencies [ab64149]
  - @forkpoint/agent-lighthouse-report@4.2.2
  - @forkpoint/agent-lighthouse-core@4.2.2

## 4.2.1

### Patch Changes

- Updated dependencies [287796a]
  - @forkpoint/agent-lighthouse-core@4.2.1
  - @forkpoint/agent-lighthouse-report@4.2.1

## 4.2.0

### Patch Changes

- Updated dependencies [93afb49]
  - @forkpoint/agent-lighthouse-core@4.2.0
  - @forkpoint/agent-lighthouse-report@4.2.0

## 4.1.0

### Minor Changes

- c1a9976: A scan now runs under a wall-clock budget. `SCAN_TIMEOUT_MS` was declared and never read; the only bound was the 10 s per request, so a slow origin that answered every request stretched a scan without end (twilio.com: 1054 s). The constant is now read, and its exported value moves from 60 000 to 180 000: 180 s clears the 95th percentile of the curated corpus with margin, where 60 s would have cut one site in five.

  - `runScan` accepts `timeoutMs`; the default is `SCAN_TIMEOUT_MS`, and `0` disables the budget. A negative or NaN value throws a `RangeError`. When the budget runs out the scan finishes with what it has: requests in flight abort, no further request is sent, and every audit not yet started, or still running, reports `na` tagged `skipped:scan-budget` with an explanation that names the budget. A running audit is withheld rather than believed, because a request the budget refused reads to an audit as a broken link or a missing artifact. The caller's own `signal` still ends the scan with a throw, including during a 429 retry wait.
  - `conditions.budget` on the report records `limitMs`, `elapsedMs`, `exhausted` and `skippedCount`. If the budget's cut, together with what the evidence gate removed, leaves more than 35% of the registry's evidence mass unassessed, the scan reports no score and `unscoredReason` says why. A scan of a slow origin that used to return a score after many minutes may therefore now return `overallScore: null` at 180 s; raise the budget to keep the old behaviour.
  - The audit trace gains the outcome `budget`.
  - The CLI gains `--timeout <seconds>` (config file key `timeout`, also on `AgentLighthouseConfig`) and prints one line when the budget ran out. A bare flag, a negative or non-numeric value, from the flag or the file, is refused. The HTML and Markdown reports show the budget beside the other scan conditions.

### Patch Changes

- Updated dependencies [c1a9976]
  - @forkpoint/agent-lighthouse-core@4.1.0
  - @forkpoint/agent-lighthouse-report@4.1.0

## 4.0.0

### Major Changes

- 9caf97b: Audit boundary enforcement & gatherer uniformity (Phase 4 of audit architecture migration):

  - Enforced architectural boundary: zero direct `ctx.fetch`, bare `fetch()`, or HTTP client imports in `packages/core/src/audits/`.
  - Created AST contract script `scripts/check-audit-boundaries.mjs` and added `"check:audit-boundaries"` script to `package.json`.
  - Created dedicated gatherer modules `gatherers/mcp.ts`, `gatherers/discovery.ts`, `gatherers/rsl.ts`, `gatherers/security.ts`, and `gatherers/author.ts` with WeakMap per-scan fetch caching.
  - Moved `_mcp-client.ts` out of `audits/` into `gatherers/mcp.ts`.
  - Refactored all 235 production audits across 8 categories to consume gatherers exclusively.
  - Updated `scripts/lib/requires-analysis.mjs` with gatherer evidence mappings.

- 64c23e7: One URL, One Score, The Origin Cached (Phase 5 of audit architecture migration):

  - Fixed `MAX_PAGES_PER_SCAN = 1` and `DEFAULT_SCAN_LIMIT = 1`, removing legacy multi-page discovery heuristics and regex guessers.
  - Scans now evaluate the exact target URL as the single page unit while preserving explicit page overrides (`options.pages`).
  - Introduced `OriginCache` module (`computeOriginCacheKey`, `shouldBypassOriginCache`, TTL eviction, and credential stripping) with versioned cache keys (`${origin}|${ORIGIN_EVIDENCE_VERSION}`).
  - Scans on the same origin reuse cached origin evidence (root files and homepage), making multi-page evaluations fast, isolated, and idempotent.
  - Authenticated scans (`Authorization`, `Cookie`, or basic-auth credentials) automatically bypass the shared origin cache to guarantee secret isolation.
  - Stamped `originEvidence` metadata (`origin`, `version`, `readAt`, `cached`) into `ScanReport`.
  - Added comprehensive unit tests in `packages/core/src/tests/origin-idempotence.test.ts` verifying all three Phase 5 gates: Idempotence across URLs, Cache Isolation & Credential Protection, and Version Invalidation.

- 111cdbf: Page type becomes consent (Phase 3 of audit architecture migration):

  - Added `ScanOptions.pageType?: PageType` and CLI `--page-type` flag.
  - Added `PageContext.pageTypeSource: 'declared' | 'detected'`.
  - Renamed `AuditMeta.applicablePageTypes` to `AuditMeta.pageTypes`.
  - Introduced runner scope function: typed audits matching detected page types run in `informative` mode (unscored); only user-declared page types authorize scoring.
  - Category mass calculations updated to use `assessedMass`.
  - Removed direct `page.pageType` accesses across all 17 audit sources.

- cebbba0: The Score States Its Conditions & The Warrant Expires (Phase 6 of audit architecture migration):

  - Added `conditions` to `ScanReport` and `ScanConditionsSchema`: transparently reports the target URL, page type (`declared` vs `detected`), origin evidence status (`cached` vs `fresh`, version, and `readAt`), evidence coverage breakdown (`registryMass`, `assessedMass`, `pageMass`, `originMass`, `gatedMass`), and unscored audit breakdown.
  - Updated all report renderers (`terminal`, `markdown`, `html`) to display the Scan Conditions block beside and beneath the headline score.
  - Implemented `scripts/sweep-audit-reviews.mjs` and scheduled GitHub workflow `.github/workflows/audit-review-sweep.yml` to track evidence dossiers older than 6 months (180 days).

### Patch Changes

- a719d16: `--page-type` now reaches the scan. The flag was parsed and then dropped before `runScan`, so every page-typed audit ran as informative and a product scan silently lost 9.8 weight of score. The value is validated against the four page types at argument parsing; an unknown value exits with the valid list, the way an unknown category does. The flag is documented in `--help`.
- 88cb080: Code hygiene and linter zero-warning hardening:

  - Configured `.oxlintrc.json` with ignore pattern for `.astro` templates (which are compiled and verified by `astro check`).
  - Resolved all unsafe optional chaining operations, redundant fallbacks in object spreads, and regex character escapes across core audits and test suites.
  - Removed unused imports and eliminated all compiler warnings in `content.config.ts`.
  - Brought `pnpm lint` and `pnpm typecheck` to 0 errors, 0 warnings, and 0 hints across the entire codebase.

- 2cbdd13: Widen the oxlint surface from `correctness` alone to `correctness` plus
  `suspicious`, and add the `import` and `promise` plugins.

  `.oxlintrc.json` previously declared nothing but an ignore pattern, so oxlint
  ran its default set: the `correctness` category over the default plugins. The
  config now names the plugin list explicitly — `eslint`, `typescript`,
  `unicorn`, `oxc`, `import`, `promise` — enables `suspicious` as an error
  category, and turns on three rules that the categories leave off:
  `no-return-await`, `unicorn/no-unnecessary-await` and
  `unicorn/prefer-regexp-test`. Rule count rises from 96 to 113.

  The five findings the wider set surfaced are fixed, none of them behavioural:

  - `agent-interfaces/openapi-servers`, `operability-safety/engine/dom` and
    `operability-safety/engine/table` each imported one module twice. The second
    import in the two engine files carried a comment calling itself lazy; an ESM
    import is hoisted either way, so the comment described something the module
    graph never did. Merged into the single import at the top.
  - `getGaugeColor` in the HTML renderer was declared inside
    `generateHtmlReport` and captured nothing from it. Moved to module scope.
  - `isValidUrl` in the CLI constructed a `URL` purely for its throw. The
    construction is now `void`-marked so the intent reads as a parse probe.
  - `metaRefresh` in the a11y engine called `String#match` on a non-global regex
    and used only its truthiness. Now `RegExp#test`.

  `pnpm lint` stays at 0 errors and 0 warnings.

  `promise/prefer-await-to-then` was evaluated and left off: its 16 hits are
  almost all top-level `main().catch()` entry points, where `then`/`catch` is the
  correct shape. `import/no-cycle` was also left off; the a11y engine has 7
  deliberate cycles that need untangling before the rule can be an error.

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
  - @forkpoint/agent-lighthouse-report@4.0.0

## 3.1.0

### Patch Changes

- Updated dependencies [90d815b]
- Updated dependencies [90d815b]
- Updated dependencies [90d815b]
- Updated dependencies [90d815b]
- Updated dependencies [90d815b]
  - @forkpoint/agent-lighthouse-core@3.1.0
  - @forkpoint/agent-lighthouse-report@3.1.0

## 3.0.0

### Major Changes

- 13082c6: A scan that saw too little now says so, instead of scoring the site anyway.

  **The gate is on.** An audit whose required evidence the scan never obtained is
  skipped, reports `na` tagged `skipped:no-evidence` with the reason attached, and
  is never constructed. Pass `enforceEvidenceGate: false` to `runScan` to run
  every audit regardless.

  **The score can be absent.** `ScanReport.overallScore` and `scoreTier` are now
  `number | null` and `ScoreTier | null`. They are null when the scan never
  reached the site, was refused, or lost so much of the registry's evidence mass
  to the gate that what remains is not a reading of the site. The report carries a
  new `scanValidity` block saying which evidence classes were obtained, why the
  missing ones are missing, and — when suppressed — why there is no score. Every
  surface renders that as "Not scored" with the reason, never as `0`.

  **Two audits stop lying about being blocked.** `no-blocking-captcha` reported a
  pass on a site that walled the scanner: it looked for CAPTCHA markup in pages it
  never received. It now fails and names the wall, and returns `notApplicable`
  when no page was fetched. A rate limit is excluded — that is the scan asking too
  fast, not the site refusing agents.

  **A homepage 429 is retried once**, after `Retry-After` when the site sends one,
  before the scan concludes it was blocked.

  **`na` no longer leaks into `recommendations`.** Core now filters to `fail` and
  `warn`, which is what `packages/report` always did.

### Patch Changes

- Updated dependencies [13082c6]
- Updated dependencies [13082c6]
- Updated dependencies [13082c6]
- Updated dependencies [13082c6]
- Updated dependencies [13082c6]
- Updated dependencies [13082c6]
  - @forkpoint/agent-lighthouse-core@3.0.0
  - @forkpoint/agent-lighthouse-report@3.0.0

## 2.0.0

### Major Changes

- b0adaf5: v2 taxonomy: 8 agent-journey categories, `category/slug` ids, 8 more sunsets.

  **Breaking: the 10 v1 categories are replaced by 8 built around what an agent
  actually does with a site.** Gone: `content-discoverability`,
  `crawler-permissions`, `meta-tags`, `semantic-html`, `technical-readiness`,
  `answer-engine`, `generative-engine`, `agent-tools`, `accessibility`,
  `structured-data` as v1 defined it. In their place:

  | category               | what it answers                                   |
  | ---------------------- | ------------------------------------------------- |
  | `access-crawl-control` | can an agent reach the site at all                |
  | `content-extraction`   | can it get clean content out of a page            |
  | `machine-discovery`    | can it find the machine-readable surfaces         |
  | `structured-data`      | is the meaning explicit rather than inferred      |
  | `answer-readiness`     | is a page answerable without the rest of the site |
  | `agent-interfaces`     | is there something an agent can call              |
  | `agentic-commerce`     | can an agent transact                             |
  | `operability-safety`   | is the site safe and stable to operate against    |

  Membership changed with the names: an audit keeping its slug did not
  necessarily keep its home (`technical-readiness/https-enabled` is scored under
  `access-crawl-control`, `semantic-html/image-alt-text` under
  `content-extraction`, `generative-engine/descriptive-urls` under
  `answer-readiness`). Category scores are not comparable across the major.

  **Breaking: numeric ids are gone.** v1 identified audits by a `major.minor`
  number whose major half encoded the old taxonomy. `CheckResult.id` is now a
  `category/slug` path — `machine-discovery/llms-txt-exists` — validated by
  `AUDIT_ID_PATTERN`. Nothing in a v2 report, CLI output or MCP payload carries a
  numeric id, and `--debug-audit` takes a slug id.

  **Translate v1 ids with the shipped map.**
  `@forkpoint/agent-lighthouse-core/migration-map.json` is keyed by v1 numeric id
  and carries all 207 of them: 181 `renamed` (use `to`, which is registered and
  running in this release) and 26 `removed` (nothing to re-point at). Every
  surviving entry links its evidence dossier. Note that the 181 `renamed` entries
  point at only 148 distinct v2 ids — several v1 series collapse onto one — see
  the merge-wave note in this release.

  ```js
  import map from "@forkpoint/agent-lighthouse-core/migration-map.json";

  const v2IdFor = (v1Id) => {
    const e = map[v1Id];
    if (!e || e.status === "removed") return null; // gone, drop the series
    return e.to; // live in this release
  };
  ```

  **Breaking: 8 more audits are removed as not-a-factor**, on top of the 18 sunset
  in 1.0.0 — 26 v1 audits are now gone in total. The 2026-08-21 grading pass
  graded these D (or, for `1.18` mobile-friendly, `unrated`), and the adversarial
  evidence review could not name a consumer:

  `1.18` mobile-friendly, `1.23` commerce-links, `7.22` marquee, `8.14`
  no-render-blocking, `8.15` image-dimensions, `8.16` lcp-not-lazy, `8.19`
  privacy-policy, `8.20` terms-of-service.

  They no longer run, no longer appear in any report, and no longer emit a
  `CheckResult`. Dashboards keyed on those ids need the series dropped. Rationale
  and sources:
  [docs/evidence/sunset/](https://github.com/ForkPoint/agent-lighthouse/blob/main/docs/evidence/sunset/README.md).

  **Breaking: `SECTION_GROUPS` is regrouped** onto the v2 categories. The three
  group keys and labels are unchanged, but membership and the flattened
  `CATEGORY_ORDER` every surface renders from are not — notably `structured-data`
  now reports under **AI Search Optimization** rather than Technical Foundation:

  - **Agentic Readiness** — `access-crawl-control`, `machine-discovery`,
    `agent-interfaces`, `agentic-commerce`
  - **AI Search Optimization** — `content-extraction`, `structured-data`,
    `answer-readiness`
  - **Technical Foundation** — `operability-safety`

  Consumers pinning section membership or category ordering must be updated.

  The full upgrade guide is
  [MIGRATION.md](https://github.com/ForkPoint/agent-lighthouse/blob/main/MIGRATION.md);
  the audit-by-audit v1 → v2 table, with the reasoning behind every move, merge
  and split, is in
  [docs/evidence/v2-audit-map.md](https://github.com/ForkPoint/agent-lighthouse/blob/main/docs/evidence/v2-audit-map.md).

### Minor Changes

- 40064df: A scan can now emit one record per audit, so a verdict can be traced back to
  the evidence it came from.

  A report says what each audit concluded. It does not say which audits never ran
  and why, how long each took, or what a verdict was drawn from — and an audit
  that produced nothing looks the same in a report as one that considered the
  question and answered "not applicable".

  `--trace [path]` writes one NDJSON record per registered audit, including the
  ones skipped before running and the ones that errored. Each record carries the
  outcome (`ran`, `skipped`, `error`), the status, score, weight, tier and grade,
  the wall time inside `audit()`, and the structured evidence behind the verdict.
  The file is truncated at the start of a scan and appended to as it runs, so a
  crash still leaves everything up to the point it stopped. Two runs produce two
  comparable files.

  Programmatically, `runScan` takes an `onAuditTrace` handler that receives the
  same records. With neither, `LOG_LEVEL=debug` logs one line per audit; with
  none of the three, nothing is built.

### Patch Changes

- 3d23272: Rename the shouted documentation filenames to lowercase (`docs/CLI.md` →
  `docs/cli.md` and ten others). Published site routes are unchanged; only the
  source filenames and the links between them move.
- 3d23272: Correct the audit count in the CLI README. It said 172; the registry ships 215.
- b0adaf5: v2 grade-A graduation wave: the registry grows from 148 to 172 audits.

  24 checks from the 2026-08-20 research pass move out of the proposed folder
  into the live registry. Every one carries evidence grade A — a proven consumer
  path, documented in its dossier under `docs/evidence/audits/` — so every one
  lands in the scored tier at weight 1.0, except
  `structured-data/claimreview-advisory`, which is informative at weight 0
  because its honest finding is that fact-check markup is not an AI-readiness
  lever.

  New in this release, by category:

  - **access-crawl-control**: ai-crawler-edge-parity, bot-content-delta-declared,
    robots-ai-group-shadowing
  - **content-extraction**: css-hidden-ghost-content, hydration-payload-share
  - **machine-discovery**: agent-commerce-feed-parity,
    ai-crawler-surface-reachability, sitemap-lastmod-verifiability
  - **answer-readiness**: snippet-gate-coverage, text-fragment-addressability
  - **agent-interfaces**: mcp-modern-era-reachability, mcp-oauth-discovery-chain,
    mcp-tool-contract-validity, mcp-tools-list-determinism, mcp-version-downgrade
  - **agentic-commerce**: acp-policy-link-surface, agent-ua-commerce-parity,
    checkout-offer-field-mapping, landed-cost-and-returns
  - **operability-safety**: aria-layer-injection-scan,
    form-autofill-token-coverage, invisible-instruction-scan,
    native-control-substitution
  - **structured-data**: claimreview-advisory

  Category evidence mass moves with the audits, so overall scores shift: a site
  that scored well on the 148-audit registry is not guaranteed the same number
  here. That is the intended effect of adding proven checks, not a regression.

  **Breaking: `probeAsBot`, `BotProbeResult` and `BotProbeSignal` are removed**
  from `@forkpoint/agent-lighthouse-core`. They collapsed every non-2xx crawler
  response into a single "blocked" signal, which cannot distinguish a Cloudflare
  challenge from pay-per-crawl, a proof-of-work wall, a rate limit, or an opaque
  403 that may be correct impersonation defence. Use `probeUaParity` and the
  `UaProbe` block classification instead.

  Also fixed: `fetcher` collapsed repeated response headers, so a site sending
  two `X-Robots-Tag` lines had one of them silently discarded. Repeated headers
  are now joined per RFC 9110 §5.3, which also corrects doubled `nosniff` and
  multi-`Link` canonical handling.

- b0adaf5: Plan 5b Wave A: 12 grade-B proposals graduate into `operability-safety`. The
  registry grows from 172 to 184 audits.

  Each carries evidence grade B — a documented consumer path, proved in its
  dossier under `docs/evidence/audits/operability-safety/` — so each lands in the
  scored tier at weight 0.6, except
  `operability-safety/first-contact-consent-gate-operability`, which is
  informative at weight 0: its honest finding is an action cost, not a defect.

  New in this release:

  - **Agent operability**: drag-and-slider-dependency,
    ghost-clickable-element-ratio, hover-only-content-and-navigation,
    stateful-control-introspectability,
    url-addressable-state-and-pagination-fallback,
    first-contact-consent-gate-operability
  - **Injection safety**: agent-ua-content-divergence-diff,
    reflected-parameter-injection-canary, third-party-dom-write-blast-radius,
    ugc-trust-boundary-markers, unicode-covert-channel-scan,
    unsafe-agent-triggerable-affordances

  `operability-safety` gains 6.6 evidence mass, so its share of the overall score
  rises and every other category's share falls. A site that scored well on the
  172-audit registry is not guaranteed the same number here. That is the intended
  effect of adding proven checks, not a regression.

  `operability-safety/reflected-parameter-injection-canary` sends at most five
  read-only GET probes to the scanned origin, carrying a random per-scan canary
  token, to find out whether a query parameter is reflected into the fields an AI
  answer lifts verbatim. It never probes an authenticated path and never sends
  anything but GET.

  `operability-safety/agent-ua-content-divergence-diff` adds one request per
  compared URL: an unrecognised control bot, so a reduced page served to every
  unknown client is reported as bot management rather than as AI-crawler
  branching. Its crawler-UA probes reuse the per-scan cache the
  `access-crawl-control` audits already fill.

- b0adaf5: Plan 5b Wave B: the token-economics and answer-selection-forensics proposals
  land. Nine graduate as new audits and three fold into audits that already
  shipped. The registry grows from 184 to 193 audits.

  New in `content-extraction`:

  - **preamble-tax** — how many tokens an agent reads before the page says
    anything about its subject.
  - **boilerplate-tax** — across the crawl, how much of what an agent fetches it
    has already read.
  - **extraction-determinism** — whether three extractors reading the same page
    agree on what the page says.
  - **json-ld-duplication-mass** — how many tokens the structured data repeats
    from the body. Informative at weight 0: repeating a description in JSON-LD is
    a cost, not a defect, and the audit never fails a page for it.

  New in `answer-readiness`:

  - **chunk-boundary-referent-integrity** — pronouns and positional references
    that stop resolving once a retriever cuts the page into chunks.
  - **extractor-survival-recall** — the share of a page's key spans that survive
    extraction, and the ancestor chain that deleted the ones that did not.
  - **section-split-risk-profile** — how the page survives being cut into
    512-token windows: headings separated from their bodies, sections with no
    heading, sections too thin to answer anything, and tables cut in half.
  - **site-wide-passage-uniqueness-ratio** — the share of each page's sentences
    that are its own, and near-duplicate clusters whose members all name
    themselves canonical, which leaves the canonical election with no answer.
  - **table-markdown-round-trip-loss** — every main-content table converted to
    GFM markdown and read back, with each lost cell reported by coordinate.

  Three proposals folded into audits that already shipped, rather than landing
  beside them:

  - `content-extraction/token-ratio` now measures signal density the way the
    signal-density-index proposal specifies: real `o200k_base` tokens, a
    readability-extracted numerator, and a bucket breakdown of where the rest of
    the payload went.
  - `content-extraction/svg-bloat` now also counts base64 `data:` URIs, which
    cost an agent tokens the same way an inline SVG path does.
  - `content-extraction/markdown-alternate` now verifies the alternate it finds:
    it fetches the file, checks the RFC 7763 media type, and measures how much of
    the HTML's headings and prose the markdown actually carries. A declared
    alternate that 404s fails; one that is served but unreadable passes with
    `details.verified = false`.

  Two new runtime dependencies of `@forkpoint/agent-lighthouse-core`, which
  consumers will install:

  - `gpt-tokenizer` — real `o200k_base` token counts. Every token number this
    release reports is a tokenizer count, never `chars / 4`.
  - `@mozilla/readability` — the main-content extractor, run over jsdom, that the
    new audits measure against.

  `answer-readiness` gains 3.0 evidence mass and `content-extraction` 1.8, so both
  categories take a larger share of the overall score and every other category's
  share falls. A site that scored well on the 184-audit registry is not
  guaranteed the same number here.

  No audit in this wave sends a request that the previous release did not, except
  `content-extraction/markdown-alternate`, which fetches the markdown alternate a
  page declares — a same-origin GET of a file the site advertises.

- b0adaf5: Plan 5b Wave C: the bot-auth-access, competitor-gap-verify and feeds-indexing
  proposals land. Ten graduate as new audits and one folds into another. The
  registry grows from 193 to 203 audits.

  New in `access-crawl-control`:

  - `ai-usage-signal-coherence-across-channels` — reads every channel a site can
    declare AI usage in (robots.txt AI groups, robots.txt `Content-Signal`, the
    `Content-Usage` header, TDM Reservation Protocol, inline RSL) and reports the
    ones that disagree. The `competitor-gap-verify/content-signal-coherence`
    proposal covered the same defect on one channel and folds into this audit;
    the folded dossier is under `docs/evidence/merged/`.
  - `aipref-content-usage-declaration-validity` — validates `Content-Usage`
    syntax, category names and scope paths, and reports a declaration made inert
    by the robots.txt rule that decides the same path.
  - `rsl-licensing-terms-conformance` — checks Really Simple Licensing documents
    across four discovery channels for a usable permit and payment shape.
  - `machine-actionable-402-paid-access` — when an origin answers 402, checks
    that the response is machine-actionable. It never completes a payment and
    never retries with a price.
  - `web-bot-auth-request-tolerance` — signs one request with a per-scan
    ephemeral Ed25519 key and reports whether the origin tolerates HTTP Message
    Signatures. It claims nothing about identity and presents no agent.

  New in `machine-discovery`:

  - `conditional-request-support` — four requests per discovery surface: two
    identical GETs to see whether the validator is stable, then `If-None-Match`
    and `If-Modified-Since`.
  - `feed-entry-identity-and-canonical-integrity` — per-entry id and timestamp
    conformance, duplicate ids, and the five newest item URLs compared against
    the `rel="canonical"` of the pages they open.
  - `root-text-file-resolution-integrity` — two GETs of random 32-hex `.txt`
    names that must 404, plus `/robots.txt` as the positive control. Emits
    `details.discoveryProbeReliable`.
  - `three-way-freshness-lag` — the newest page date against the newest sitemap
    `<lastmod>` and the newest feed entry. Only the freshness half of the
    proposal ships; the orphan half stays with `discovery-index-coverage` rather
    than being scored twice.
  - `websub-hub-advertisement` — WebSub discovery-link conformance. Informative
    tier at weight 0; it never fails a scan.

  What a scan now sends that it did not before: up to four extra GETs per
  discovery surface for the conditional-request probe, five item-page GETs for
  the feed canonical comparison, five sitemap-URL GETs for the dead-entry check,
  three GETs for the root `.txt` probe, one signed GET for the web-bot-auth
  probe, and one HEAD per declared WebSub hub — the only cross-origin request
  the wave adds. Every request is a GET or a HEAD, every URL passes the SSRF
  gate, and no probe writes anything.

  Shared gatherers added: `gatherers/feeds.ts`, `gatherers/conditional.ts`,
  `gatherers/structured-fields.ts` and `gatherers/currency.ts`, so the eleven
  audits share one fetch per surface.

  Also fixes a latent defect in the audit base class: a `fail()` or `warn()`
  whose fourth argument is a remediation sentence rather than a priority token
  threw a `ZodError` at report time. Thirty-two call sites were affected. The
  result now carries `remediation`, and `answer-readiness/section-split-risk-profile`
  no longer emits a number array in `details`, which the result schema rejects.

- b0adaf5: Plan 5b Wave D: the injection-safety, mcp-server-quality and agentic-commerce
  proposals land. Twelve graduate as new audits and one folds into another. The
  registry grows from 203 to 215 audits, which completes Plan 5b.

  New in `operability-safety`:

  - `c2pa-manifest-survives-delivery` — reads up to six images as bytes and
    reports the ones whose C2PA manifest was stripped by an image CDN between the
    origin and the variant a crawler is served.
  - `c2pa-signer-trust-status` — parses the manifest's signing certificate and
    reports self-signed versus CA-issued, expiry, and whether a timestamp token
    is present. It never claims trust-list membership.
  - `organization-identifier-registry-resolution` — resolves a declared LEI
    against GLEIF and compares the registered name with the one the site
    publishes. One GET, cached per scan.
  - `synthetic-media-disclosure-validity` — validates IPTC `digitalSourceType`
    values against the vendored concept list and reports a disclosure that
    contradicts the image's own C2PA manifest. It never claims to detect
    undisclosed AI imagery.
  - `trust-txt-reciprocity-coherence` — parses `trust.txt`, follows at most three
    `belongto=` associations and checks that the AI-crawler posture agrees with
    robots.txt. Informative tier at weight 0; it never fails a scan.
  - `wikidata-round-trip-verification` — checks that the Wikidata entity a site
    claims names this site back through `P856`.

  New in `agent-interfaces`:

  - `mcp-origin-validation-cors` — one preflight from a throwaway RFC 2606
    origin. Reflected origin with credentials, or a wildcard on a credentialed
    endpoint, fails; a permissive endpoint with no auth surface is a note.
  - `mcp-registry-listing-ownership` — searches the official MCP Registry for
    servers whose `remotes[].url` lives on this domain, classifies the namespace
    and verifies the ownership proof at `/.well-known/mcp-registry-auth`.
  - `mcp-tool-description-coverage` — description coverage over the tool surface:
    every tool, every required parameter, and 90% of all parameters, with
    offending paths named as `create_invoice.line_items[].tax_code`.

  New in `agentic-commerce`:

  - `buyable-variant-resolution` — establishes from the rendered HTML that a page
    offers a variant choice, then requires the markup to resolve each one to an
    addressable, priced unit.
  - `cart-handoff-reachability` — reads the cart and checkout paths as a browser
    and as ChatGPT-User and reports an account wall, a bot challenge on the
    document, or a hard block. GET only; a robots.txt `Disallow` on a cart path
    is reported rather than fetched.
  - `offer-truth-consistency` — reconciles the Offer in the markup against the
    price, currency and stock the same page renders. The
    `competitor-gap-verify/offer-dom-price-parity` proposal reconciled the same
    two artifacts and folds into this audit; the folded dossier is under
    `docs/evidence/merged/`.

  What a scan now sends that it did not before: up to six image GETs for the
  C2PA pair, one GET each to GLEIF and Wikidata, at most three `trust.txt`
  association GETs, two MCP Registry searches plus one ownership-proof GET, one
  CORS preflight, and two GETs per cart path. Every request is a GET, a HEAD or
  an OPTIONS; every URL passes the SSRF gate; nothing is ever posted, purchased
  or added to a cart.

  Shared gatherers added: `gatherers/media.ts` (container parsing and C2PA
  manifest extraction), `gatherers/commerce.ts` (price candidates, offer nodes
  and platform fingerprints) and `gatherers/domains.ts`. The fetcher gained a
  `binary` option, because a UTF-8 decode destroys image metadata. `listTools`
  moves into the shared MCP client so the two tool-surface audits split one
  `tools/list` read, and `sharedUaFetch` joins the ua-parity gatherer so an audit
  that needs a response body shares the per-scan cache.

- b0adaf5: v2 merge wave: the registry lands at 148 audits, and every one the evidence
  review flagged for rework was rewritten against its evidence dossier.

  **Breaking: the registry is 148 audits, down from 181.** The v2 taxonomy note
  described 181 v1 ids carried forward; carrying them forward is not the same as
  keeping 181 separate checks. 57 of those ids resolve onto just 24 v2 audits —
  33 fewer checks than ids — so the shipped registry is:

  | category               |  audits |
  | ---------------------- | ------: |
  | `access-crawl-control` |      29 |
  | `answer-readiness`     |      26 |
  | `operability-safety`   |      24 |
  | `content-extraction`   |      21 |
  | `machine-discovery`    |      16 |
  | `agent-interfaces`     |      16 |
  | `structured-data`      |      13 |
  | `agentic-commerce`     |       3 |
  |                        | **148** |

  The collapse is 2 consolidations and 22 merge folds, plus 2 splits that move a
  signal rather than remove one (one of the two splits, `webmcp-tool-naming`, is
  already counted among the 22 folds — its id stops emitting):

  - **2 consolidations** — 5 per-bot audits (`bytespider`, `cohere-ai`, `youbot`,
    `diffbot`, `ai2bot`) become one `access-crawl-control/ai-bot-directives`, and
    4 header audits (`hsts-header`, `csp-header`, `content-type-options`,
    `security-txt`) become one `operability-safety/security-header-hygiene`.
    Both are new ids that no v1 audit owned.
  - **22 merge folds** — a signal moves into an existing audit and its own id
    stops emitting: `no-noindex` and `meta-robots` into
    `access-crawl-control/robots-directives`, `og-site-name` and `twitter-card`
    into `answer-readiness/core-open-graph`, `fast-response-time` into
    `content-extraction/server-responsiveness`, `cache-headers` into
    `machine-discovery/ai-file-delivery`, and so on.
  - **2 splits** — `structured-data/service-schema` keeps the Service half and
    hands the Product half to `structured-data/advanced-product-details`;
    `webmcp-tool-naming` hands its naming rule to
    `agent-interfaces/openapi-operation-ids` and defers its runtime half out of
    v2.0.

  A dashboard keyed on a folded id must re-point at the merge target, and several
  old series now share one new one. Look every id up in the shipped map rather
  than guessing.

  **Breaking: `migration-map.json` is all-`renamed`.** The interim `merging`
  status and its `interim` field are gone: every surviving v1 id now carries
  `status: "renamed"` and a `to` that is registered and running in this release.
  Consumers read `to` directly.

  ```js
  import map from "@forkpoint/agent-lighthouse-core/migration-map.json";

  const v2IdFor = (v1Id) => {
    const e = map[v1Id];
    if (!e || e.status === "removed") return null; // gone, drop the series
    return e.to; // live in this release
  };
  ```

  The census is unchanged — 207 v1 ids, 26 `removed`, 181 `renamed` — but those
  181 point at only 148 distinct v2 ids.

  **Breaking: every remaining audit was rewritten to evidence-backed pass
  conditions.** A v1 audit passed when a pattern matched; a v2 audit passes when
  the dossier says the agent-visible signal is actually present. Pass conditions,
  thresholds, `na` handling and priorities all moved, so **the same site will
  score differently on the same audit id**. There are no holdovers: the last six
  — `agent-interfaces/webmcp-registered-tools`,
  `access-crawl-control/ai-content-declaration`, `access-crawl-control/tdm-rep`,
  `operability-safety/form-error-messages`, `answer-readiness/direct-definitions`
  and `agent-interfaces/cors-api-routes` — were rewritten too, and four of them
  changed shape enough to be worth calling out:

  - `agent-interfaces/webmcp-registered-tools` no longer reads
    `/.well-known/webmcp`, an invented path with no spec and no IANA
    registration; it reports tools registered at runtime through
    `navigator.modelContext` and returns `na` when it cannot see any, since it
    has no JavaScript runtime. A guaranteed high-priority zero on nearly every
    site becomes `na`. The exported class is renamed `WebmcpManifestAudit` →
    `WebmcpRegisteredToolsAudit`, and `/.well-known/webmcp` is dropped from the
    root-file fetch list, so scans issue one fewer request.
  - `access-crawl-control/ai-content-declaration` stops demanding a meta tag that
    does not exist and stops claiming GPTBot and ClaudeBot read it. It passes on
    an AIPREF `Content-Usage` header or robots.txt rule, warns on
    `noai`/`noimageai` with the "no documented consumer" caveat, and is `na`
    otherwise.
  - `access-crawl-control/tdm-rep` reports `tdm-reservation` 1 (rights reserved)
    and 0 (mining permitted) as distinct outcomes rather than one shared pass,
    validates the well-known file against the spec's array-of-objects shape
    behind a content-type and leading-`<` guard, reads the `tdm-reservation`
    response header, and returns `na` when nothing is declared instead of a
    `warn` on nearly every scan (the audit is weight 0, so no score moved).
    `audit()` is now synchronous.
  - `agent-interfaces/cors-api-routes` probes the endpoints the OpenAPI document
    declares (`servers[].url` plus concrete paths, `isSafeUrl()`-gated) instead of
    a hardcoded `/api/`, requires an `Access-Control-Allow-Origin` that admits a
    third-party origin, and is `na` for any site that publishes no OpenAPI
    document.

  `operability-safety/form-error-messages` and `answer-readiness/direct-definitions`
  moved too — see the list below.

  The changes that move the most results:

  - `access-crawl-control/robots-directives` now warns on `nosnippet`,
    `noarchive` and `max-snippet:0` — no v1 audit did. Sites with a deliberate
    AI-snippet policy will see a new warn.
  - `access-crawl-control/sensitive-paths` fails, instead of warning, when the
    crawl observed low-value URL families (cart, checkout, search, login,
    account, admin) and none of them is disallowed for AI crawlers — including
    when no `robots.txt` is served at all; warning would have scored deleting the
    file above shipping an empty one. A site whose crawl surfaced no such family
    returns `na` before `robots.txt` is read, so a missing file alone never
    fails this audit.
  - `answer-readiness/dates-on-content` warns on publication-only dates that
    claim to be current, and `answer-readiness/review-signals` warns when review
    counts come from a third-party widget rather than markup.
  - `agent-interfaces/openapi-exists` returns `na` (not `fail`) when a site
    exposes no API surface at all, and ships informative at weight 0 until a
    documented consumer exists. `agent-interfaces/ai-catalog-metadata` and
    `ai-catalog-urls` return `na` when there is no manifest, which removes two
    guaranteed zeros from every no-catalog scan and raises `agent-interfaces`
    scores accordingly.
  - `content-extraction/server-responsiveness` scores TTFB on pinned 800 ms /
    2500 ms bands, absorbing the old `fast-response-time` signal.
  - `content-extraction/aside-element` goes from a binary to a three-state
    result, and `operability-safety/security-header-hygiene` never returns
    `fail` — it is informative at weight 0 by design.
  - `operability-safety/form-error-messages` stops passing a whole site on one
    input carrying `aria-describedby`. It reports coverage as a ratio over the
    fields the server rendered as `aria-invalid`, or — the normal case on a GET —
    over the required fields, accepts `aria-errormessage` on equal terms, counts
    fields outside a `<form>`, and is `na` when nothing declares a constraint. A
    site with one wired input among many now warns; a site using
    `aria-invalid` + `aria-errormessage` now passes instead of being warned.
  - `answer-readiness/direct-definitions` drops its bold-colon branch, which
    every `<strong>Note:</strong>` satisfied, gates on definitional intent
    detected structurally and in eleven languages, counts CJK definitions
    correctly, and reports prose definitions instead of failing them. It never
    returns `fail`.

  **Breaking: `_a11y.ts` is gone, split into 17 per-rule audit files.** The
  accessibility rules were a single module behind a shared base class; each rule
  is now its own file under `operability-safety/` with its own dossier, and the
  exported audit classes lost their `A11y` prefix (`A11yLandmarkUniqueAudit` →
  `LandmarkUniqueAudit`, and so on). Audit ids and metadata are unchanged — only
  importers of the class symbols are affected.

  Every id, every fold and the reasoning behind each one is in the audit-by-audit
  table at
  [docs/evidence/v2-audit-map.md](https://github.com/ForkPoint/agent-lighthouse/blob/main/docs/evidence/v2-audit-map.md);
  the per-audit evidence, grades and sources are in
  [docs/evidence/audits/](https://github.com/ForkPoint/agent-lighthouse/blob/main/docs/evidence/audits/README.md);
  the upgrade guide is
  [MIGRATION.md](https://github.com/ForkPoint/agent-lighthouse/blob/main/MIGRATION.md).

- b0adaf5: v2 polish wave: engine fixes, tier surfacing, two live CLI flags.

  **Scoring change.** A category where every check is notApplicable now leaves the
  overall denominator. A site with no commerce surface is no longer scored down
  for having no checkout, so narrow sites score higher than they did on the same
  registry. That is the intended correction.

  **Security fix.** `isSafeUrl` now gates every hop of a redirect chain, not just
  the URL the caller passed — a site could previously redirect the scanner into
  link-local or RFC 1918 space. `FetchResult.finalUrl` is now the URL that
  actually answered.

  **Fixed:** `AuditResult.details` no longer silently drops unknown keys, so an
  audit's structured evidence reaches the report; `fail()` and `warn()` no longer
  discard a per-result fix snippet in favour of the generic one.

  **New:** advisory and experimental checks are badged in the HTML report, marked
  in terminal output, counted in the markdown summary and filterable in the audit
  explorer, so a weight-0 check no longer reads as a defect. `--categories <list>`
  finally filters the registry and rejects unknown ids; `--experimental` opts in
  to experimental-tier audits, which are excluded by default.

  Also: nine audit-behavior defects, five strengthened tests, and the website
  audit explorer regenerated from the live 172-audit registry.

- b0adaf5: v2 registry: evidence-mass overall score and an enforced audit contract.

  **Breaking: `CATEGORY_WEIGHTS` is gone.** A category's share of the overall score is no longer a hand-tuned percentage; it is the category's _evidence mass_ — the summed weight of its registered audits — exported as `CATEGORY_MASS` and derived from the registry:

  ```
  overall = Σ(categoryScore × categoryMass) / Σ(categoryMass)
  ```

  A category made only of informative/experimental audits has mass 0 and cannot move the overall score. Scores shift accordingly: influence now follows proven evidence (e.g. Access & Crawl Control carries 29 mostly grade-A audits and weighs far more than its old 0.08).

  **Breaking: `AuditMetaSchema` enforces the v2 contract.** `evidenceGrade`, `tier` and `dossier` are required — an audit must state where its weight comes from and which dossier proves it — and `id` must match `AUDIT_ID_PATTERN` (`/^[a-z-]+\/[a-z0-9-]+$/`, i.e. `category/slug`), so numeric v1 ids no longer validate. Translating an existing id is covered in the taxonomy note.

  **Breaking: `buildCategoryResult(id, checks, mass?)`** takes the category's evidence mass instead of looking up a weight table; omitted, the category weighs nothing.

  The registry itself is now sourced from the eight category `index.ts` files, so adding an audit to a category folder registers it. Readiness vitals were remapped onto v2 ids: `botAccessibility` reads the `access-crawl-control` category and `technical` reads `content-extraction`.

- b0adaf5: Weighted category scoring, plus the gatherer helpers the v2 audits are built on.

  **Breaking: a category score is now a weighted mean, not a flat average.**

  `calculateCategoryScore` previously averaged the `score` of every applicable check equally. It now weights each check by the `weight` declared in its audit meta:

  ```
  score = Σ(check.score × check.weight) / Σ(check.weight)
  ```

  Not-applicable checks (`status === 'na'`) stay out of the denominator, as before. What changed is that evidence strength now moves the number.

  **New: an audit's weight is derived, not chosen.** Every audit declares an `evidenceGrade` (`A` | `B` | `C` | `D`, taken from its evidence dossier) and a `tier` (`scored` | `informative` | `experimental`), and its weight is a pure function of the two — exported as `weightForGrade(grade, tier)`:

  - `scored` + grade `A` → `1.0`; `scored` + grade `B` → `0.6`; `scored` + grade `C` or `D` → `0`.
  - `informative` and `experimental` → `0` at any grade. These audits still run and still report their findings, but they are deliberately unable to move a score, and every surface that ranks or scores checks filters them out of recommendations, top fixes/passes and readiness vitals.

  `CheckResult` now carries `evidenceGrade` and `tier` alongside `weight`, so a consumer can see why a check weighed what it did without reaching back into the registry. **Expect published scores to shift for the same site**; they are not comparable to scores from a previous release.

  Two consequences worth calling out for anyone constructing `CheckResult` objects directly rather than via `Audit`:

  - A check with no `weight` contributes nothing to either side of the ratio. A category whose checks all lack a weight totals zero weight and scores `0`.
  - `AuditMetaSchema.weight` now accepts `0` (it required a positive number before), which is what makes the informative tier expressible.

  **New in `CheckResult`:** an optional `weight` field, stamped from `AuditMeta.weight` when the audit produces the check, so a consumer can see the weight that scoring actually applied.

  **New in `FetchOptions`:** a `userAgent` option that overrides the default scanner User-Agent for a single request — used to probe a site as a specific AI crawler.

  **Newly exported gatherer helpers**, previously internal:

  - `./gatherers/fetch-classify` — `classifyFetch`, `isRealFile`, `stripBom`, `normalizeNewlines`, and the `FetchClass` / `ExpectedKind` types. Classifies a fetched root file as `ok`, `soft-404`, or `error` from body evidence rather than trusting status 200.
  - `./gatherers/robots` — `parseRobots`, `matchesUserAgent`, `groupsForBot`, `isPathAllowed`, `isBlanketBlocked`, and the `RobotsRule` / `RobotsGroup` types.
  - `./gatherers/bot-probe` — `probeAsBot`, `BotProbeResult`, and `BotProbeSignal`, for detecting edge blocking that targets AI crawler user agents. A result reports `signal: 'ok' | 'blocked' | 'inconclusive'`, where `inconclusive` means the probe never completed and is explicitly not a pass; the `edgeBlocked` boolean is a convenience mirror of `signal === 'blocked'`.
  - `./gatherers/pages` — `pagesOfType`, `judgePages`, and `PageJudgement`, for judging every crawled page instead of generalizing from the first one.
  - `topLevelJsonLd` and `allJsonLdNodes` — JSON-LD traversal with an explicit depth contract. `topLevelJsonLd` expands arrays and `@graph` while propagating `@context`, but does not hoist nested property objects; `allJsonLdNodes` walks the whole graph for audits that legitimately search deep.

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
  - @forkpoint/agent-lighthouse-report@2.0.0

## 1.0.0

### Patch Changes

- 5c84ed9: **Removed 18 audits with no proven consumer ("not a factor").** They no longer
  run, no longer appear in any report, and no longer emit a `CheckResult` under
  their old id. An adversarial evidence review — one researcher per audit, tasked
  with _redeeming_ it by naming a consumer with grade A/B evidence — could not
  find one for any of these: either nothing reads the signal, or the only thing
  that ever did publicly stopped (OpenAI archived the ai-plugin.json spec; Google
  states it no longer uses rel=prev/next). Shipping them as informative would
  have kept noise on the report with a badge attached, so they are deleted.

  Removed audit ids: 1.21, 3.10, 3.16, 4.12, 4.14, 4.17, 5.4, 5.11, 5.17, 5.25,
  6.12, 6.16, 7.1, 8.5, 8.6, 8.17, 8.21, 10.12.

  **Expect scores to move for the same site.** Every category score, the overall
  score, and `readinessVitals` / the derived `readinessScore` can come out
  different — the removed checks are gone from the denominators. Audit 8.21
  (framework-detection) in particular used to feed a near-constant pass into the
  technical vital, propping it up regardless of the site; that unearned signal is
  gone, so the new number can be lower and is the honest one.

  **Consumers keying on these check ids must migrate via `migration-map.json`,**
  shipped in the core package and keyed by v1 audit id. Each entry carries
  `slug`, `status: "removed"`, `reason: "not-a-factor"`, and a `link` to that
  audit's rationale anchor. Look every missing id up there before treating its
  absence as a scan failure; a `"removed"` id has no replacement to re-point a
  dashboard at. See `MIGRATION.md`.

  Full rationale — steelmanned claim, why it is not a factor, verdict and sources
  per audit, plus the complete research dossiers — lives in
  `docs/evidence/sunset/not-a-factor.md`.

  Also in this release: the exported `calculateCategoryScore` now excludes
  informative checks from its mean, so its return value changes for any input
  containing them (previously they counted like any other check). Callers
  constructing `CheckResult` objects directly should expect a different result
  for the same array. The deprecation machinery — `AuditMeta.deprecated` /
  `CheckResult.deprecated` (`DeprecationNotice { notice, link }`), the
  `isInformative` predicate, and the report's deprecation-notice rendering — is
  kept for future deprecations and the planned informative tier.

- Updated dependencies [5c84ed9]
  - @forkpoint/agent-lighthouse-core@1.0.0
  - @forkpoint/agent-lighthouse-report@1.0.0

## 0.4.0

### Minor Changes

- 7fe831f: Add structured scan progress events:
  - Core: typed `ScanEvent` stream via `runScan(url, { onEvent })` — phase/unit events with computed monotonic `fraction` and `elapsedMs`, per-audit progress, and `unit:fail` visibility for errored audits
  - CLI: interactive progress renderer (spinner, progress bar, ETA, per-phase summary lines) and `--progress-json` NDJSON event stream on stderr
  - MCP: `notifications/progress` forwarded when the request carries a `progressToken`

  Breaking (pre-1.0): the legacy progress callback forms were removed, not just deprecated —
  - `runScan(url, onProgress, pageOverrides, signal)` → use `runScan(url, { onEvent, pages, signal })`
  - `runAudits(ctx, config, (completed, total) => …)` → use `runAudits(ctx, config, (event: AuditProgressEvent) => …)`; an optional precomputed `AuditPlan` from `planAudits` can be passed as a fourth argument
  - The `ProgressCallback` and `AuditProgressFn` types are no longer exported

### Patch Changes

- Updated dependencies [7fe831f]
  - @forkpoint/agent-lighthouse-core@0.4.0
  - @forkpoint/agent-lighthouse-report@0.4.0

## 0.3.0

### Patch Changes

- 5569df0: Add 8 new AI-readiness audits:
  - SVG context bloat — detects inline SVGs bloating agent context (6.18)
  - Token-to-content ratio — flags pages where markup tokens dwarf actual content (6.19)
  - Fake headings — detects heading-styled elements that skip semantic `<h1>`–`<h6>` tags (6.20)
  - Form backend actionability — checks forms expose actionable backends agents can submit to (5.27)
  - Product transactional certainty — verifies Product schema carries machine-readable offer/price/availability signals (3.24)
  - TDM-Rep data-mining rights — detects declared text-and-data-mining usage rights (2.27)
  - AI crawler vs conversational agent separation — checks robots.txt distinguishes training crawlers from user-driven agents (2.28)
  - OpenAPI description quality — scores endpoint descriptions for LLM tool-calling usability (5.26)
- Updated dependencies [5569df0]
  - @forkpoint/agent-lighthouse-core@0.3.0
  - @forkpoint/agent-lighthouse-report@0.3.0

## 0.2.4

### Patch Changes

- 23ad2b8: Relicense the project and published packages from GPL-3.0-only to Apache-2.0.
- Updated dependencies [23ad2b8]
  - @forkpoint/agent-lighthouse-core@0.2.4
  - @forkpoint/agent-lighthouse-report@0.2.4

## 0.2.3

### Patch Changes

- c845f40: Use package metadata for generated report and MCP version labels, and avoid stale static docs version badges.
- Updated dependencies [c845f40]
  - @forkpoint/agent-lighthouse-core@0.2.3
  - @forkpoint/agent-lighthouse-report@0.2.3

## 0.2.2

### Patch Changes

- 229c08b: Add launch, showcase, and badge assets, and refresh generated report and MCP version labels.
- Updated dependencies [229c08b]
  - @forkpoint/agent-lighthouse-core@0.2.2
  - @forkpoint/agent-lighthouse-report@0.2.2

## 0.2.1

### Patch Changes

- 939a2c6: Improve package discoverability with clearer descriptions, npm README pages, expanded keywords, promotion assets, and an accurate CLI version banner.
- Updated dependencies [939a2c6]
  - @forkpoint/agent-lighthouse-core@0.2.1
  - @forkpoint/agent-lighthouse-report@0.2.1

## 0.2.0

### Minor Changes

- 54ef55c: Initial release of Agent Lighthouse:
  - Core gatherer & audit engine with 10 audit categories for agentic readiness
  - Standalone zero-dependency HTML report generator with SVG score gauges
  - Zero-config terminal CLI (`@forkpoint/agent-lighthouse`)
  - Model Context Protocol (MCP) server

### Patch Changes

- Updated dependencies [54ef55c]
  - @forkpoint/agent-lighthouse-core@0.2.0
  - @forkpoint/agent-lighthouse-report@0.2.0
