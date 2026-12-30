---
audit: access-crawl-control/meta-external-fetcher
category: access-crawl-control
source_file: packages/core/src/audits/access-crawl-control/meta-external-fetcher.ts
slug: meta-external-fetcher
evidence_grade: C
disposition: "informative with an unconsumed notice (2026-12-26)"
reviewed: 2026-12-26
recommended_tier: informative
consumers:
  - meta-externalagent
  - meta-externalfetcher
  - Meta-WebIndexer
  - Meta-ExternalAds
  - facebookexternalhit
signals:
  - name: Meta-ExternalAgent allow/block state in robots.txt (and meta-externalfetcher / Meta-WebIndexer)
    grade: A
    domain: robots-ai-crawlers
sources:
  - rfc-9309
  - meta-web-crawlers-docs
---

# meta-external-fetcher (`2.17`)

> crawler-permissions · source `meta-external-fetcher.ts` · evidence grade **C** · tier **informative** (weight 0)

## What it checks

Reads the robots.txt rules that apply to Meta-ExternalFetcher — its own group if it has one, otherwise the catch-all — and reports whether they let it fetch the site root. A named group is not required: under RFC 9309 §2.2.1 an open catch-all grants the same access.

## Evidence

### Signal: Meta-ExternalAgent allow/block state in robots.txt (and meta-externalfetcher / Meta-WebIndexer) — grade A (robots-ai-crawlers)

**Mechanism:** Disallowing meta-externalagent stops Meta collecting the site for foundation-model training and direct product indexing, and Meta documents a robots.txt opt-out for the agent with no stated exemption. The page gives no explicit sentence that it respects robots.txt. Disallowing meta-externalfetcher does not reliably stop fetches, because Meta reserves a user-request exemption.

**Grade: C** — The grade-A material in this signal belongs to `meta-externalagent`, whose robots.txt opt-out Meta documents without exemption. It does not transfer to this token. Meta says that "the Meta-ExternalFetcher crawler may bypass robots.txt because it performs fetches that were requested by the user" ([Meta Web Crawlers](https://developers.facebook.com/docs/sharing/webmasters/web-crawlers/), verified 2026-12-26). No consumer documents obeying a Meta-ExternalFetcher group, so the strongest proven path is grade C. "May bypass" is a hedge, not a documented refusal, so the audit is informative with an `unconsumed` notice rather than obsolete. The same reasoning moved `access-crawl-control/chatgpt-user` to informative on 2026-10-18.

**Evidence:** Meta's web crawlers page documents meta-externalagent as crawling 'for use cases such as training foundation AI models or improving products by indexing content directly', with no stated robots.txt exemption. The newer Meta-WebIndexer 'navigates the web to improve AI search result quality for users' (verified 2026-12-26) and helps 'cite and link to your content in Meta's AI products'. That makes Meta-WebIndexer the allow-side visibility token and meta-externalagent the training-side block token.

**Counter-evidence:** Two documented robots.txt exemptions in the same family must not be conflated with meta-externalagent. meta-externalfetcher 'fetches individual links at a user's request', and 'may bypass robots.txt rules'. facebookexternalhit may bypass robots.txt for 'security or integrity checks, such as checking for malware or malicious content'. A meta-externalfetcher disallow should therefore be reported informatively, not scored as an effective control.

## How it scores

Informative, weight 0. The audit still reports whether the rules that apply to Meta-ExternalFetcher permit `/`, and the report carries Meta's caveat beside the verdict. No verdict moves the site's score, because Meta documents that the crawler may bypass robots.txt.

## Sources

- [Meta Web Crawlers](https://developers.facebook.com/docs/sharing/webmasters/web-crawlers/) (verified 2026-12-26)
- [RFC 9309: Robots Exclusion Protocol](https://www.rfc-editor.org/rfc/rfc9309.html) (verified 2026-08-21)

## Implementation deviations

The shared base class `_crawler-bot-audit.ts` grades access, not the shape of the file.

- The audit passes when the rules that apply to Meta-ExternalFetcher permit `/`: its own group, the catch-all, or no applicable group. Under RFC 9309 §2.2.1 an open catch-all grants the same access a named group would.
- The message names which of the three applied. A disallow that reaches the token fails.
- An unreadable robots.txt is not applicable: missing, non-200, an empty body, or a 200 that parses to no groups and no sitemaps. RFC 9309 §2.3.1.3 lets a crawler access everything when the file is unavailable.
- The fail remedy warns that a named `Allow: /` group replaces the catch-all for that bot and drops its catch-all `Disallow` lines.

## Deferred

- **A 5xx robots.txt.** RFC 9309 §2.3.1.4 tells a crawler to assume a complete
  disallow when robots.txt is unreachable. This audit reports any non-200 as
  not applicable and does not grade that case.

- **The chatgpt-user shape.** `access-crawl-control/chatgpt-user` stopped
  grading access when it moved to informative and reports only the named
  group. This audit keeps the inherited `CrawlerBotAudit` verdicts at weight
  0, because the 2026-12-26 grade review changed metadata only. Adopting the
  chatgpt-user shape is open.

## Review history

- 2026-12-30: a block that only some parsers see warns instead of failing. In
  `User-agent: *`, `Crawl-delay: 10`, `User-agent: ExampleBot`,
  `Disallow: /`, RFC 9309 and Google's parser apply the last rule to both
  agents. Protego and CPython apply it only to the second. See
  [the robots.txt research note](../../research/robots-txt-parsing-and-agent-text.md).
- 2026-12-26: grade A, scored, weight 1.0 → grade C, informative, weight 0,
  with an `unconsumed` notice. The dossier's own grade reasoning already said
  a directive the vendor says its agent may ignore cannot carry a pass or a
  fail. Meta's page, fetched 2026-12-26, still says the crawler "may bypass
  robots.txt because it performs fetches that were requested by the user".
  Verdict logic unchanged; guidance text and default priority (Medium → Low)
  reworded to match. Removed `cloudflare-ai-crawler-purpose-industry` from
  `sources:` and its sentence from Evidence: its Meta figures are about
  meta-externalagent, not this token.
- 2026-12-26 (wording): the Meta-WebIndexer quote now matches the live page, which reads "improve AI search result quality for users", not "Meta AI search result quality". The sentence is back in the `meta-web-crawlers-docs` record.
