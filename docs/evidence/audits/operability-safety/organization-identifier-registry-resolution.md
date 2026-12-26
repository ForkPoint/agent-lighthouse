---
audit: operability-safety/organization-identifier-registry-resolution
category: operability-safety
source_file: packages/core/src/audits/operability-safety/organization-identifier-registry-resolution.ts
slug: organization-identifier-registry-resolution
evidence_grade: C
tier: informative
disposition: "new in v2 — graduated from proposal 2026-08-23"
reviewed: 2026-12-26
graduated: 2026-08-23
sources:
  - google-organization-schema
  - gleif-api
---

# Organization identifier resolves in the authoritative registry

> Shipped in v2. Evidence grade **C** · informative tier (weight 0) · unique · implementation: `static-fetch`

## What it checks

Validates the machine-verifiable legal identity of the publishing organization end to end: correct modern encoding of the identifier, live resolution against GLEIF's public registry, active registration status, and agreement between the registered legal name and the name in the markup. No agent vendor documents running this check; the audit reports it for owners who publish an LEI.

## Claimed mechanism (falsifiable)

leiCode / iso6523Code 0199: is the only organization identifier in schema.org backed by a free, authoritative, queryable registry, so it is the only one whose truth an auditor can independently establish. Google separately documents a specific encoding preference: it 'encourage[s] using the iso6523Code field with prefix 0199: instead' of leiCode, and 0060: instead of duns. FALSIFIABLE on three axes: (a) the identifier is syntactically invalid, (b) GLEIF returns no record or a non-ISSUED registration, (c) GLEIF's registered legalName disagrees with the schema.org name/legalName. Each is a hard pass/fail against an external authority, not an opinion.

## Evidence

- **[Organization structured data](https://developers.google.com/search/docs/appearance/structured-data/organization)** — Google Search Central (vendor-doc, URL verified 2026-12-26)
  - For `leiCode`: "We encourage using the `iso6523Code` field with prefix `0199:` instead." For `duns`: "We encourage using the `iso6523Code` field with prefix `0060:` instead."
  - "Some properties are used behind the scenes to disambiguate your organization from other organizations", naming iso6523 among them.
  - The page never mentions GLEIF and does not say Google checks an identifier against any registry.
- **[GLEIF API](https://www.gleif.org/en/lei-data/gleif-api)** — Global Legal Entity Identifier Foundation (vendor-doc, URL verified 2026-12-26)
  - The API "gives developers access to the full LEI Data search engine functionality" and "is based on the data found in the GLEIF Golden Copy".
  - A keyless GET to `https://api.gleif.org/api/v1/lei-records` answered on 2026-12-26 with `lei-records` carrying `entity.legalName`, `entity.status` and `registration.status`, the fields this audit reads.

**Counter-evidence:** No AI agent or shopping-agent vendor documents resolving a merchant's LEI in GLEIF, or comparing its registered name with the markup. Google reads the identifier for disambiguation but documents no registry check. The audit's harm model, an agent misled by a lapsed or mismatched LEI, is an inference.

## Example failure

A marketplace publishes leiCode on its about page. GLEIF resolves the code to a dormant Delaware holding entity with registration.status LAPSED and a legalName sharing no tokens with the consumer-facing brand in the markup. A shopping agent asked to verify the merchant before checkout finds an identifier that technically exists but corroborates nothing — worse than publishing none, because it manufactures false confidence.

## Scoring

**Grade: C** — `iso6523Code` with `0199:` is a published schema.org encoding, and Google documents reading it to disambiguate an organization. But no source documents any agent resolving the identifier in GLEIF or comparing names, which is what this audit scores. A plausible mechanism with no documented consumer is grade C. Tier per evidence policy: **informative**, weight 0. A lapsed or mismatched LEI is still reported, and still returns `fail` or `warn`, but no site's score moves on it.

Counting search engines as consumers does not raise the grade. Google reads the identifier: "Some properties are used behind the scenes to disambiguate your organization from other organizations", iso6523 among them ([Organization structured data](https://developers.google.com/search/docs/appearance/structured-data/organization), verified 2026-12-26). The page never mentions GLEIF or a registry check, and the audit scores registry resolution, status and name agreement. That reason for C was not about search engines, so it holds.

## Implementation deviations

- The id is shortened. The proposal's name would make a 78-character id.
- Every Organization node on every crawled page is read, not only the homepage and one about page. The same LEI seen twice costs one lookup.
- A LAPSED, RETIRED, ANNULLED, PENDING_TRANSFER or PENDING_ARCHIVAL registration warns. Any other status besides `ISSUED` fails, because the audit cannot vouch for it. An entity status other than `ACTIVE` warns.
- A missing GLEIF record fails. A registry error such as a 503 warns, because it says nothing about the site.
- The lookup goes through `ctx.fetch` (via `probeSecurityUrl` in `gatherers/security.ts`), so the SSRF gate, timeout and budget apply.
- A GLEIF answer of HTTP 200 whose body is not JSON, or has no `data` array, reads as "no record" and fails, unlike a non-200 answer, which warns.
- When both `iso6523Code "0199:…"` and `leiCode` are present, only the `iso6523Code` LEI is resolved; a different `leiCode` beside it is not checked.
- A `duns` with no LEI produces only the encoding advisory, so the result is a warning with nothing resolved.

## Deferred

- **Cross-scan cache.** The suggested 30-day per-LEI cache needs a store the scanner does not have. The cache is per scan.
- **`registration.corroborationLevel` and `nextRenewalDate`** could be surfaced as trust context. Neither changes a verdict.
- **DUNS resolution.** Dun & Bradstreet publishes no free authoritative lookup. The `0060:` advisory checks encoding only.

## Review history

- 2026-12-26: grade B moved to C, tier scored to informative. All four cited sources were MCP and OAuth pages (`mcp-spec-2026-07-28-tools`, `mcp-spec-2026-07-28-versioning`, `rfc9728-protected-resource-metadata`, `mcp-spec-latest-index`); none mentions organization identifiers, so they were removed with their Evidence entries. The mechanism already quoted Google's Organization page, now cited as `google-organization-schema`, and the registry the audit queries is cited as the new `gleif-api` record. Neither documents an agent resolving an LEI.
- 2026-12-26: re-checked under the policy change that counts documented Google Search and Bing consumers toward a grade (docs/evidence/policy.md, "Search engines count as consumers"). Google reads iso6523Code to disambiguate but documents no registry check, and the C grade rested on that, so it holds at C, informative.
