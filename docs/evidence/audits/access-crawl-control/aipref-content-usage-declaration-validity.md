---
audit: access-crawl-control/aipref-content-usage-declaration-validity
category: access-crawl-control
source_file: packages/core/src/audits/access-crawl-control/aipref-content-usage-declaration-validity.ts
slug: aipref-content-usage-declaration-validity
evidence_grade: B
tier: scored
disposition: "new in v2 — graduated from proposal 2026-08-23"
reviewed: 2026-12-26
graduated: 2026-08-23
sources:
  - ietf-aipref-vocab-09
  - ietf-aipref-attach-05
  - cloudflare-content-signals-policy
  - contentsignals-site
  - cloudflare-managed-robots-txt
---

# AIPREF Content-Usage declaration validity

> Shipped in v2. Evidence grade **B** · scored tier · unique · implementation: `static-fetch`

## What it checks

Checks whether the site expresses AI usage preferences in the IETF AIPREF form that standards-conformant crawlers will actually parse: `Content-Usage` in robots.txt, as an HTTP response header, or both. It then validates the syntax and the vocabulary, and checks whether the declared preferences are attached to paths where they legally have effect.

## Claimed mechanism (falsifiable)

draft-ietf-aipref-attach-05 defines the only two attachment points a conformant crawler reads. They are the `Content-Usage` HTTP response header, and the `Content-Usage:` robots.txt directive with an optional path prefix (s11). draft-ietf-aipref-vocab-09 (2026-12-14) fixes the value grammar: an RFC 8941 structured-field dictionary over the categories `train-ai`, `ai-use` and `search`, with token values `y` and `n`. Anything absent is _unknown_, and crawlers resolve unknown using their own default rather than yours (s10). Three falsifiable consequences follow. First, a site publishing only Cloudflare's `Content-Signal: search=yes, ai-train=no` emits zero AIPREF preference: an AIPREF parser sees `unknown` for every category. Second, `yes` and `no` are not valid AIPREF tokens, so `Content-Usage: train-ai=no` fails structured-field parsing. Third, attach-05 states that 'Disallowed paths have no associated usage preferences', so a `Content-Usage` scoped to a path the same agent group Disallows is inert by specification.

## Evidence

- **[A Vocabulary For Expressing AI Usage Preferences (draft-ietf-aipref-vocab-09)](https://datatracker.ietf.org/doc/draft-ietf-aipref-vocab/)** — IETF aipref WG (Paul Keller, Open Future; Martin Thomson, Mozilla) (draft-spec, verified 2026-12-26)
  - ACTIVE, version 09, 2026-12-14, intended status Standards Track, WG-adopted. Table 1 lists three categories: `train-ai` (modify learned parameters of a generative AI model), `ai-use` (use an asset as input to a generative AI model, other than user-chosen input) and `search` (select assets and direct users to their location, with excerpt conditions). Version 07 (2026-08-19) defined only `train-ai` and `search`. The draft marks its vocabulary section as not yet having consensus. Values are single-character tokens: `y` = allow, `n` = disallow, absent = unknown. Expressed as an RFC 8941 Structured Field dictionary, e.g. `train-ai=y, search=n`. Three-value outcome model: allowed / disallowed / unknown.
- **[Attaching AI Usage Preferences to Content (draft-ietf-aipref-attach-05)](https://datatracker.ietf.org/doc/draft-ietf-aipref-attach/)** — IETF aipref WG (draft-spec, URL verified 2026-08-20)
  - ACTIVE, version 05, 2026-08-18. Two attachment mechanisms: (1) HTTP response header `Content-Usage: train-ai=n`; (2) robots.txt directive `Content-Usage: train-ai=n` with optional path prefix, e.g. `Content-Usage: /ai-ok/ train-ai=y`, using the same path-prefix matching as Allow/Disallow. Precedence rules: preferences apply only to crawlable resources — "Disallowed paths have no associated usage preferences"; longest matching path prefix wins. No well-known location is defined.
- **[Content Signals Policy (announcement)](https://blog.cloudflare.com/content-signals-policy/)** — Cloudflare (vendor-doc, URL verified 2026-08-20)
  - Defines the `Content-Signal:` robots.txt directive with signals `search`, `ai-input`, `ai-train` and values `yes`/`no` (omission = no preference). Canonical example: `User-Agent: *` / `Content-Signal: search=yes, ai-train=no` / `Allow: /`. Deployed as default on ~3.8M Cloudflare domains. Cloudflare deliberately does not emit an `ai-input` signal.
- **[Content Signals](https://contentsignals.org/)** (verified 2026-10-25) — A separate optional publication format. Its absence from an AIPREF parser does not justify requiring AIPREF adoption.
- **[Managed robots.txt — Cloudflare Bots](https://developers.cloudflare.com/bots/additional-configurations/managed-robots-txt/)** — Cloudflare (vendor-doc, URL verified 2026-08-20)
  - Cloudflare prepends its own block to the origin's robots.txt: `User-Agent: *` / `Content-signal: search=yes, ai-train=no, use=reference` / `Allow: /`. When the origin already serves robots.txt it combines both files, Cloudflare's block first. Explicit managed-block markers support a qualified Cloudflare note. Line order alone does not establish ownership or policy precedence.

## Example failure

`Content-Usage: train-ai=no` uses a Content-Signal value in a different format. AIPREF requires `y` or `n`. A site publishing only Content-Signal has no AIPREF declaration to validate and receives no warning for that choice.

## Scoring

Tier per evidence policy: **scored** — grade B meets the A/B bar required for scored audits.

## Implementation deviations

- `ai-input` is reported as an unknown category inside `Content-Usage`. It is Cloudflare's Content-Signal vocabulary, not AIPREF. The cross-channel audit still reads it on `Content-Signal`.
- The parser is plain RFC 8941 (`parseDictionary` in `gatherers/structured-fields.ts`). It accepts `train-ai=yes`. This audit rejects `yes`/`no` against the vocabulary, with a message naming the directive.
- Inertness is reported only for robots.txt declarations. A crawler that received a `Content-Usage` header was allowed to fetch the resource.
- A syntax or vocabulary error, a channel disagreement, or every declaration inert fails. A valid declaration beside an inert one warns. Content-Signal alone is not applicable; separate optional formats need not coexist. No declaration at all is not applicable.

## Deferred

- **Longest-prefix resolution between two declarations.** attach-05 says the
  longest matching prefix wins. This audit compares only declarations with the
  same scope, which under-reports rather than inventing a conflict.
- **Newer registered categories.** The audit accepts the categories in
  vocab -09 Table 1: `train-ai`, `ai-use` and `search`. A category a later
  draft registers fails as unknown until this list follows it.
- **Grade re-check.** Anthropic's crawler article (checked 2026-12-24) says
  Anthropic has recognised an IETF AIPREF no-training signal since 2026-10-30.
  That fires the "a named crawler documents honoring it" re-check trigger. A
  move from B to A would be a major change and is not made here.
- **Parameters are not validated.** `parseDictionary` drops everything after
  `;` in a member, so `train-ai=n;;;` parses as `train-ai=n`.

## Limits

Content Signals is not superseded by AIPREF. Neither format requires adoption of the other. Managed block ownership cannot be inferred from line order.

## Review history

- 2026-12-26: `Content-Usage: ai-use=n` failed as "not an AIPREF category". draft-ietf-aipref-vocab-09 (2026-12-14) registers `ai-use` beside `train-ai` and `search`. The audit now accepts it, and the evidence cites -09. Verdict correction; grade and tier unchanged.
