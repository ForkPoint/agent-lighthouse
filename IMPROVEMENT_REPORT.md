# Agent Lighthouse improvement report

## Review status

**30 improvements passed all 15 local checks independently.** The branch contains 31 commits including the final report and [cycle log](.improvement-log.md). No targets were skipped. Cycle 20 needed a second attempt after oxlint rejected a return value in the MCP event switch.

- Release branch `release/auto-improvements-20261229` started on 29 December 2026 and finished on 30 December in Sofia.
- The original `k2kirov/wolffish` reference stayed at `d58090cf4362bf50ba04059f60b14b9ea0a85498`. The release history is linear. No pushes, merges, releases or deployments were performed.
- Ready for human review. Remote CI and mergeability against a moving integration branch remain unverified. Keep cycles 17 and 28 together when reviewing Markdown handling. Cycle 28 corrects a Windows line-ending regression introduced in 17.
- The changes leave audit grades, weights, schemas and generated registries untouched. Eight patch changesets document user-visible package fixes.

## What to inspect first

1. **Logging, cycles 8, 18 and 24.** Check the boundary between safe diagnostics and redaction. Tests cover circular causes, nested credential fields and structured error codes. Ordinary keys such as `tokenCount` stay visible.
2. **Sandbox input, cycles 4, 21 and 29.** Empty query and fragment delimiters can swallow appended paths. Malformed UTF-8 can silently alter an item ID. The local harness rejects both cases and still accepts a valid 64 KiB file. Tests use a simulated transport.
3. **Task polling, cycle 9.** Reading the latest updates now uses contiguous cursors to copy just the requested tail. Inspect the retention boundary, empty responses and cursor resets before changing the store's ordering contract.
4. **CLI argument handling, cycles 5, 11 and 27.** Check scripts that supply blank server options, omit a log level or repeat a timeout. Invalid arguments are diagnosed before work starts.
5. **Core token counting, cycle 1.** The tokenizer's counting API avoids allocating a document-wide array of token IDs. The encoding, head limit and tail estimate are unchanged. Tests compare counts with encoded lengths for mixed-language text, code and markup.

## Baseline and final cycle

| Local measurement                       |     Base | Cycle 30 |    Change |
| --------------------------------------- | -------: | -------: | --------: |
| Passing tests                           |   11,296 |   11,327 |       +31 |
| Test files                              |      426 |      427 |        +1 |
| Existing TODOs                          |        1 |        1 |         0 |
| Failing tests after verification        |        0 |        0 |         0 |
| Reported lint and type errors           |        0 |        0 |         0 |
| Astro deprecation hints                 |        2 |        0 |        −2 |
| Vite configuration warnings             |        1 |        0 |        −1 |
| Declaration bundler resolution warnings |        1 |        1 |         0 |
| Build wall time                         |     56 s |     16 s |     −40 s |
| Vitest duration                         | 271.06 s | 104.80 s | −166.26 s |

The first baseline run timed out on a large token fixture. A four-worker retry hit three timeouts. The passing baseline test run and all cycles used eight workers and a local 180-second test timeout. Test isolation, fixtures, assertions and the repository's 30-second default remained in place. Machine load and caches varied substantially, so the timings do not establish a build or test speedup.

**Focused polling benchmark.** On Node 22.23.4, 5,000 reads at cursor 9,999 with 10,000 retained events took a median **129.68 ms before and 0.12 ms after**. The comparison used the base and updated task-store sources in the same process, a fixed clock, one warm-up per version and nine alternating trials. Ten cursor cases returned equivalent results. This measures only in-memory polling and excludes HTTP, serialization and actual scans.

## Verification method

The gate used Node 22.23.4 and pnpm 10.34.6 after a frozen-lockfile install. Each commit followed a successful build, Vitest run, typecheck, oxlint, dossier checks, audit boundaries, requirements, audit map, enums, knip, retired names, package types, bundle parity, Prettier check and packed-package smoke test. Formatting used Prettier's content cache during cycles. The website build also checked links. No public-site scans were run.

A further full gate with the report staged passed all 15 checks using default Vitest settings and uncached formatting. It recorded 11,327 passing tests, one TODO, a 36-second build and a 265-second gate.

## Categories

| Category                            | Commits | Cycles            |
| ----------------------------------- | ------: | ----------------- |
| Correctness and edge cases          |       5 | 6, 13, 17, 26, 28 |
| Static safety and contracts         |       3 | 2, 12, 20         |
| Test coverage                       |       5 | 3, 10, 19, 25, 29 |
| Performance and resource efficiency |       4 | 1, 9, 14, 22      |
| Resilience and observability        |       5 | 5, 8, 15, 24, 27  |
| Security and hygiene                |       4 | 4, 11, 18, 21     |
| Maintainability                     |       4 | 7, 16, 23, 30     |

## Commits by component

| Component           | Cycle | Commit         | Category        | Change                                                               |
| ------------------- | ----: | -------------- | --------------- | -------------------------------------------------------------------- |
| cli                 |     5 | `6347bee56b07` | resilience      | Diagnose a log level flag missing its argument                       |
| cli                 |    11 | `56e46550041e` | hygiene         | Refuse whitespace-only server bind and credential flags              |
| cli                 |    14 | `026dca4d0cc5` | performance     | Group terminal notices without copying growing arrays                |
| cli                 |    27 | `ba45624816d4` | resilience      | Detect malformed repeated timeout flags before scanning              |
| core                |     1 | `a62a27c4b27d` | performance     | Count tokens without materializing the encoded array                 |
| core                |     8 | `be20323e2202` | resilience      | Bound circular and deep error cause chains                           |
| core                |    13 | `73379622b872` | correctness     | Preserve reserved part names in token budgets                        |
| core                |    18 | `8f83a66e6ce0` | hygiene         | Mask OAuth credential fields in structured logs                      |
| core                |    24 | `53b27a7d4bfe` | resilience      | Sanitize structured error codes before logging                       |
| integration-testing |     4 | `a0f4b35a7aa2` | hygiene         | Reject empty query and fragment delimiters in sandbox URLs           |
| integration-testing |    21 | `ac1199b87a89` | hygiene         | Reject malformed UTF-8 before parsing sandbox config                 |
| integration-testing |    29 | `8810174de88f` | coverage        | Verify exact byte limit for valid sandbox configuration              |
| mcp                 |    10 | `96fae03812cb` | coverage        | Verify progress token isolation at throttle boundaries               |
| mcp                 |    15 | `c6c2918ba4c7` | resilience      | Throttle progress against a monotonic clock                          |
| mcp                 |    20 | `db096f446786` | contracts       | Enforce exhaustive scan event handling in the notifier               |
| report              |     3 | `60b6c295315c` | coverage        | Pin fix ordering for held requests and missing evidence              |
| report              |    16 | `8703deb3de3e` | maintainability | Share priority ordering across live and hydrated reports             |
| report              |    22 | `dedd21861199` | performance     | Index hydrated checks by category in one pass                        |
| report              |    26 | `9eafca210e47` | correctness     | Omit inconsistent unscored counts including unknown reasons          |
| server              |     7 | `2d6dcba70264` | maintainability | Narrow task route captures without a tuple assertion                 |
| server              |     9 | `af9a8ee917f1` | performance     | Slice polling updates by contiguous event cursor                     |
| server              |    12 | `96b1c0c98292` | contracts       | Make settlement counter selection exhaustive                         |
| server              |    19 | `c7498a241b28` | coverage        | Exercise multibyte detection eviction and byte recovery              |
| server              |    25 | `f41d0b19c8cc` | coverage        | Verify startup failure releases a contested listener                 |
| tooling             |    30 | `8264c7a03a52` | maintainability | Load Vitest configuration as native ESM with module-relative aliases |
| website             |     2 | `12e04562147f` | contracts       | Use typed markdown fields in both link visitors                      |
| website             |     6 | `fd16df512505` | correctness     | Avoid duplicating the site base on resolved paths                    |
| website             |    17 | `beb948daac07` | correctness     | Respect indented and tab-separated markdown section boundaries       |
| website             |    23 | `31a3ef68c53c` | maintainability | Share published dossier resolution across documentation paths        |
| website             |    28 | `1b533a3a1df8` | correctness     | Preserve Windows line endings when matching section headings         |

## Remaining backlog

- **Package declarations.** Investigate the existing `entities/decode` resolution warning from the parse5 declaration bundle. Package type checks and clean-install smoke tests passed.
- **Test stability.** Profile isolated module imports and the large token fixture on a controlled runner before changing timeout policy. Compare repeated cold and warm runs with a fixed CPU allocation.
- **MCP listing budget.** Resolve the pre-existing pagination TODO in `mcp-tool-contract-validity.test.ts`. Check the reported page count at the four-page cap against its dossier.
- **Documentation links.** Test URI schemes containing digits, dots, plus signs and hyphens before expanding the relative-link resolver.
- **Persisted reports.** Define how to display a score-only category unknown to the installed registry. Current fallback logic appends unexpected categories when a check is present.
