---
audit: agent-interfaces/ai-catalog-urls
category: agent-interfaces
source_file: packages/core/src/audits/agent-interfaces/ai-catalog-urls.ts
slug: ai-catalog-urls
evidence_grade: B
disposition: "kept — rewritten to ARD entries[].url liveness 2026-08-22 (Plan 4, Task 10)"
reviewed: 2026-12-27
signals:
  - name: "ARD `entries[].url` dereferenced by real clients"
    grade: B
    domain: agent-tools
sources:
  - hf-discover
  - hf-discover-fields
  - ard-spec-repo
  - ard-spec-v091
---

# ai-catalog-urls (`5.9`)

> agent-interfaces · source `ai-catalog-urls.ts` · evidence grade **B** · tier **scored** (weight 0.6) · disposition: **kept — rewritten 2026-08-22 (Plan 4, Task 10)**

## What it checks

Whether every `entries[].url` in the site's ARD or AI Catalog manifest answers. A url is live when it returns 2xx or 3xx, or 401, 403, 405, 406 or 429, which an auth-gated, POST-only or media-type-strict endpoint answers to a GET. Entries that embed their artifact in `data` are skipped.

Some urls dead warns; all dead fails. A client that follows a dead url gets nothing, and a dead nested-catalog url cuts off every entry behind it.

## Evidence

### Signal: ARD `entries[].url` dereferenced by real clients — grade B (agent-tools)

**Mechanism:** A discovery client follows an entry's `url` to reach the artifact it advertises. For catalog- or registry-typed entries, it follows that url into a nested catalog. One dead url therefore does not degrade a listing. It truncates a whole branch of discovery.

**Grade: B** — ARD is a released specification (v1.0, 2026-12-17), and its first-party client follows entry urls in public, readable code, which is stronger than a convention. It is not A for two reasons: no vendor documents a penalty for a dead url, and the traversing client is a command a person runs rather than a hosted agent. Re-checked 2026-12-26.

**Evidence:**

- `hf-discover` navigate mode "follows linked AI catalogs to a limited depth and searches the registries they reference" — https://github.com/huggingface/hf-discover (verified 2026-12-26)
- In `navigate()`, an entry whose `type` is a registry media type has its `url` turned into a registry search URL, and a catalog-typed entry's `url` is queued as a nested catalog. Any other matching entry is returned to the user with its `url` resolved against the manifest — https://raw.githubusercontent.com/huggingface/hf-discover/main/src/discover/navigation.py (verified 2026-12-26)
- ARD v1.0 §4.2 requires exactly one of `url` or `data` per entry ("MUST (exactly one)"), so an entry that embeds its artifact has no endpoint to dereference and is fully conformant — https://github.com/ards-project/ard-spec/blob/main/spec/ard.md (verified 2026-12-26)

**Counter-evidence:** No vendor document states that a crawler penalises or downranks a site for a dead catalog url. The consequence is mechanical rather than a published ranking signal: traversal stops, and the tool call fails. The federation-following behaviour also lives in a user-driven client. Hugging Face's hosted server states that "Navigation is intentionally not exposed by the hosted server". ARD was a draft (v0.9) when this was written; it is now v1.0 (Release, 2026-12-17). The inline-`data` case above is also a live false-positive risk that any liveness check must respect. The pre-2026-08-22 implementation was unreachable on real sites for the opposite reason. It aborted unless the manifest exposed a `services` array, which no spec or deployment uses.

## Implementation deviations

- The manifest comes from the shared `_ard.ts` reader: `/.well-known/ard.json` or `/.well-known/ai-catalog.json`, with only `entries` required (ARD v1.0, verified 2026-12-26). Before 2026-10-18 a manifest without `host` or `specVersion` was rejected upstream and this audit returned `notApplicable`.

- Reachable means 2xx, 3xx, or 401, 403, 405, 406 or 429. Catalog entries often point at auth-gated or POST-only endpoints.
- 429 counts as reachable. Counting it as broken would let the audit's own probing cause the failure it reports.
- Entries that embed `data` are skipped. ARD §4.2 requires exactly one of `url` or `data`.
- No manifest, a non-ARD manifest, or a manifest with only inline entries is `na`.
- Relative urls resolve against `ctx.baseUrl`.
- Every url is gated by `isSafeUrl()`. A refused url counts as broken and is labelled "refused".
- Probes run through a pool of 5. Every linked entry is probed; the total is not capped.
- The message names at most three broken entries, then "and N more".
- The fetched body is not checked against `entry.type`. The dossier scopes liveness only.
- An entry with neither a `url` nor `data` is neither probed nor counted. A manifest of only such entries is `na` with "No catalog entry carries a url".
- An entry carrying both `url` and `data`, which §4.2 forbids, is probed like any linked entry. The conflict is not reported.

## Review history

- 2026-12-27: HTTP 406 counts as reachable. It comes from a live endpoint that does not serve the media type a plain GET asks for, as an MCP endpoint does.
- 2026-12-27: an entry url the scan never requested, because it had paused the host, is not counted as broken. When every requested url answers and some were not requested, the result is `notApplicable`.
- 2026-12-26: grade B held. hf-discover's `navigate()` still dereferences catalog- and registry-typed entry urls and hands other entry urls to the user, and ARD is now a v1.0 Release. Not A: the one consumer is a command a person runs, and no vendor documents a penalty. Two unsourced Evidence bullets were dropped: the third-party implementations (a 0-star crawler and a 5-star registry, too small to carry a grade) and the bullet naming scanned sites' live manifests. `hf-discover-fields` is cited for the code claim.
