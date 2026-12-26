---
audit: operability-safety/third-party-dom-write-blast-radius
category: operability-safety
source_file: packages/core/src/audits/operability-safety/third-party-dom-write-blast-radius.ts
slug: third-party-dom-write-blast-radius
evidence_grade: C
tier: informative
disposition: "new in v2 — graduated from proposal 2026-08-23"
reviewed: 2026-12-26
graduated: 2026-08-23
sources:
  - mdn-sri
  - mdn-csp
  - brave-comet
  - anthropic-claude-for-chrome
---

# Third-Party DOM-Write Blast Radius

> Shipped in v2. Evidence grade **C** · informative tier (weight 0) · partial overlap · implementation: `static-fetch`

## What it checks

Quantify how many independent parties can inject text into the DOM that an agent will read. Count distinct third-party script origins lacking integrity= pinning. Evaluate whether a CSP script-src actually constrains them. Enumerate cross-origin iframes lacking sandbox whose text contributes to page reads.

## Claimed mechanism (falsifiable)

An agent reads the page after load, so every origin that can execute script on it can decide what the agent sees at read time. SRI exists precisely because 'if an attacker gains control of the third-party host, then they can inject arbitrary malicious content into its files', and CSP script-src exists to bound which scripts run at all. A page with a dozen unpinned, unconstrained third-party tags has a dozen independent parties who can each publish instructions on the owner's domain to every visiting agent, with the owner unable to observe or audit it. Falsifier: a page whose script execution is nonce- or hash-gated and whose third-party subresources are hash-pinned has no unaudited DOM-write path.

## Evidence

- **[Subresource Integrity](https://developer.mozilla.org/en-US/docs/Web/Security/Subresource_Integrity)** — MDN / Mozilla (vendor-doc, URL verified 2026-12-26)
  - integrity= pins a cryptographic hash on <script> and <link>; the browser refuses the resource on mismatch. Explicit threat model: 'if an attacker gains control of the third-party host, then they can inject arbitrary malicious content into its files.' The page says nothing about AI agents or prompt injection (checked 2026-12-26). Applying SRI to what an agent reads is this dossier's inference.
- **[Content Security Policy guide](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/CSP)** — MDN / Mozilla (vendor-doc, URL verified 2026-12-26)
  - script-src constrains which JS may load and execute (blocking external attacker-controlled scripts, inline scripts, inline handlers, javascript: URLs, eval); strict CSP with nonces/hashes is recommended over allowlists. frame-ancestors addresses framing. The page says nothing about AI agents (checked 2026-12-26). Reading `script-src` as a bound on what an agent reads is this dossier's inference.
- **[Comet Prompt Injection: Agentic Browser Security](https://brave.com/blog/comet-prompt-injection/)** — Brave Software (article, URL verified 2026-12-26)
  - Perplexity Comet fed page content to its LLM without separating user instructions from page data. Injection was hidden in a Reddit comment behind a spoiler tag; Brave explicitly names 'white text on white backgrounds, HTML comments, or other invisible elements' as the hiding techniques. PoC chain: agent read hidden instructions from UGC, pulled the user's email from their Perplexity account, triggered an OTP, read the OTP from the already-logged-in Gmail tab, and posted both back to Reddit. Establishes UGC on a third-party site as a live injection surface.
- **[Piloting Claude for Chrome](https://claude.com/blog/claude-for-chrome)** — Anthropic (vendor-doc, URL verified 2026-12-26)
  - Red-team attack success rate 23.6% in autonomous browsing mode, 11.2% after mitigations; a browser-specific challenge set went 35.7% -> 0%. Names the exact vectors: 'hidden malicious form fields in a webpage's Document Object Model (DOM) invisible to humans, and other hard-to-catch injections such as through the URL text and tab title that only an agent might see.' Every mitigation it lists is on the agent side: classifiers, site permissions and action confirmations. It does not mention third-party scripts, SRI or CSP, and has no advice for site operators (checked 2026-12-26).

## Example failure

A media site loads 14 third-party tags, no CSP, no SRI. One ad-tech vendor is compromised and its script appends an off-screen div to every article. The publisher's own monitoring shows nothing; every AI summary of every article on the domain carries the attacker's sentence until the vendor notices.

## Scoring

**Grade: C** — prompt injection through page content is documented: Anthropic names "hidden malicious form fields in a webpage's Document Object Model (DOM)", and Brave documents instructions hidden in a Reddit comment. But no source ties the number of third-party script origins, SRI or CSP to what an agent reads or does. MDN's SRI and CSP pages describe supply-chain and XSS defences for people's browsers and never mention agents. Anthropic's mitigations are all on the agent's side, and Brave's vector is user-generated content, not a third-party script. The step from "more unpinned origins" to "worse for agents" is this dossier's inference. A plausible but unproven mechanism is grade C. Tier per evidence policy: **informative**, weight 0. The origin census is still reported and can still `fail`, but no site's score moves on it.

## Implementation deviations

- The CSP is read from the response header first and from `<meta http-equiv>` second.
- "Constraining" follows CSP3. A nonce, a hash, `strict-dynamic` or a plain host allowlist constrains. A source list with `https:`, `http:`, `data:`, `blob:` or `*` does not. Neither does `'unsafe-inline'` with no nonce or hash beside it.
- Origins are grouped by eTLD+1 with a short suffix list, not a bundled Public Suffix List. `cdn.vendor.com` and `static.vendor.com` count as one origin.
- A cross-origin frame under 50 pixels in either declared direction is a beacon and is not reported.
- The `found` line always ends with "runtime-injected tags not counted".
- `requires` is `origin-reachable` and `unblocked-fetches` only. Every origin the served HTML names is counted even when the body does not render. An empty census on a page with no readable text returns `notApplicable`: a JS shell's vendors arrive at runtime. The exemption is recorded in `scripts/lib/requires-analysis.ts`.
- Messages call each counted origin "a separate host", not "a separate company". A registrable domain is a host, not proof of an owner.
- Third-party stylesheets (`link rel="stylesheet"`) are counted with scripts, and the result calls the total "script origins". A stylesheet cannot add text nodes to the DOM.
- The count band (`0`, `1-3`, `4-9`, `10+`) is reported in `details.tier` but does not change the verdict. One unpinned origin with no constraining policy fails exactly as fourteen do.

## Deferred

- Runtime tag-manager tier. Tags injected after load are not in the served HTML. Counting them needs a live browser.
- Whether a script actually writes to the DOM. The count is a capability measure, which is what the finding claims.
- `Content-Security-Policy-Report-Only` is not read. It enforces nothing.
- First-party CDNs on another registrable domain stay counted. No cheap, documented signal ties two registrable domains to one owner.

## Review history

- 2026-12-26: grade B moved to C, tier scored to informative (issue #283). The 12.1.0 corpus run failed most scored sites on one unpinned vendor script. All four sources were re-read: MDN SRI and CSP never mention agents, Anthropic's Claude for Chrome post lists only agent-side mitigations and no site-operator advice, and Brave's Comet write-up documents an injection through user-generated content. None ties origin count, SRI or CSP to an agent outcome. The sources stay: they document the browser mechanisms the census reports and the injection risk it is about.
