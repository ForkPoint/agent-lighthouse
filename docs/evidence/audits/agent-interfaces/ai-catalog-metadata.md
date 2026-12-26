---
audit: agent-interfaces/ai-catalog-metadata
category: agent-interfaces
source_file: packages/core/src/audits/agent-interfaces/ai-catalog-metadata.ts
slug: ai-catalog-metadata
evidence_grade: B
disposition: "kept — rewritten to ARD §4.2 metadata 2026-08-22 (Plan 4, Task 10)"
reviewed: 2026-12-26
signals:
  - name: ARD entry metadata read by a discovery client
    grade: B
    domain: agent-tools
sources:
  - hf-discover
  - hf-discover-fields
  - ard-spec-repo
  - google-ard-announcement
  - ard-spec-v091
---

# ai-catalog-metadata (`5.8`)

> agent-interfaces · source `ai-catalog-metadata.ts` · evidence grade **B** · tier **scored** (weight 0.6) · disposition: **kept — rewritten 2026-08-22 (Plan 4, Task 10)**

## What it checks

Whether each entry in the site's ARD or AI Catalog manifest carries the text a discovery client matches a query against. An entry passes with a `description` plus at least one of `tags`, `capabilities` or `representativeQueries`. When the manifest has a `host` object, it must name the operator in `host.displayName`.

An entry without that text is listed in the manifest but a client searching for what it offers is unlikely to surface it. `updatedAt` and `trustManifest` are reported and never required.

## Evidence

### Signal: ARD entry metadata read by a discovery client — grade B (agent-tools)

**Mechanism:** A discovery client picks which catalog entry answers a query by matching text drawn from named entry fields. An entry that omits those fields is therefore present in the manifest and invisible to the query. The manifest lists it, and no search surfaces it.

**Grade: B** — the consuming code is first-party, public and readable, and the fields it matches on are the ones this audit scores. ARD is now a released specification (v1.0, 2026-12-17) from a Linux Foundation working group, and it names `representativeQueries` as the field search is built from. It is not grade A. The behaviour is documented in a client's source, not in a vendor statement about a named agent. The one client is a command a person runs; the hosted Hugging Face server does not navigate to websites. Google's Agent Registry support is announced, not shipped. Re-checked 2026-12-26.

**Evidence:**

- Hugging Face ships `hf-discover`, an ARD-compliant client whose navigate mode performs "automatic `.well-known/ai-catalog.json` discovery from a website" and follows federated registries — https://github.com/huggingface/hf-discover (verified 2026-12-26). It is a command a person runs: `hf-discover navigate [URL] QUERY`.
- Its navigation code, `_entry_haystack()`, builds the text it matches a query against from five entry fields: `displayName`, `description`, `tags`, `capabilities` and `representativeQueries`. An entry none of whose text holds a query term is dropped — https://raw.githubusercontent.com/huggingface/hf-discover/main/src/discover/navigation.py (verified 2026-12-26)
- ARD v1.0 ("Status: Release", 2026-12-17) requires `identifier`, `type` and exactly one of `url` or `data` per entry. `displayName` and `representativeQueries` are SHOULD; `representativeQueries` is "the signal a registry builds its semantic index from", and "An entry without it cannot be found by search". `description` and `tags` are optional and descriptive; `capabilities` is MAY — https://github.com/ards-project/ard-spec/blob/main/spec/ard.md (verified 2026-12-26)
- Google announced ARD on 2026-06-17: it "is licensed under Apache 2.0 and is built upon the foundational AI Catalog data model", with thanks to "the AI Catalog Working Group under the Linux Foundation". Its own consumer is future: "Native support for ARD will be available in Agent Platform in the coming months" — https://developers.googleblog.com/announcing-the-agentic-resource-discovery-specification/ (verified 2026-12-26)

**Counter-evidence:** No crawler is documented to downrank a site for thin catalog metadata. The consequence is mechanical — the client matches less text — rather than a published ranking signal. The hosted Hugging Face server does not fetch arbitrary well-known files at all: "Navigation is intentionally not exposed by the hosted server". The consuming path is therefore a user-driven CLI, not a background crawler. Historically this audit scored an invented field list: `owner`, `contact`, `lastUpdated` and `services`. None of those appears in any revision of the spec, in the ARD conformance example, or in the three live manifests checked in 2026-08. A spec-perfect manifest therefore scored zero until the 2026-08-22 rewrite.

## Implementation deviations

- The manifest comes from the shared `_ard.ts` reader: `/.well-known/ard.json` or `/.well-known/ai-catalog.json`, with only `entries` required (ARD v0.91 — https://github.com/ards-project/ard-spec/blob/main/spec/ard.md, verified 2026-10-18). A manifest with no `host` object is graded on its entries alone; the `host.displayName` warning fires only when a `host` object is present but unnamed. Before 2026-10-18 a manifest without `host` or `specVersion` was rejected upstream and this audit returned `notApplicable`.

- No manifest, or a manifest with no entries, is `na`. The catalog is optional. `ai-catalog-exists` reports its presence and any problems found at the well-known paths.
- Blank strings and empty arrays do not count as metadata.
- `updatedAt` is read per entry. `trustManifest` is read on the host or on any entry. A root-level copy of either is ignored. Both are bonuses and never gate the result.
- `host.identifier` is reported, not required. ARD §4.3 makes only `displayName` mandatory.
- An entry counts as indexable only with a `description` plus one of `tags`, `capabilities` or `representativeQueries`. A description alone is under-described. This is a judgement about hf-discover's match text, not a spec rule. ARD v1.0 singles out `representativeQueries` as the search field; the audit does not require it in particular.
- The `warn` message names at most five under-described entries, plus a count.
- The checks run in a fixed order: no indexable entry at all fails; a present but unnamed `host` warns next; under-described entries warn last. A manifest with both an unnamed host and thin entries reports only the host.
- An entry that is not a JSON object counts as an entry with no metadata, labelled by its position.

## Review history

- 2026-12-26: grade B held. hf-discover's `_entry_haystack()` still matches queries on `displayName`, `description`, `tags`, `capabilities` and `representativeQueries`, and ARD is now a v1.0 Release. Not A: the one consumer is a command a person runs, and Google's Agent Registry support is still announced for "the coming months". The Evidence now quotes ARD v1.0 (it said `displayName` was mandatory; it is SHOULD), cites `hf-discover-fields` for the code claim, and drops scanned-site names from the Counter-evidence.
