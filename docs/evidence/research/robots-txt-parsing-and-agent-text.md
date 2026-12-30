---
title: "robots.txt: parser differences and text addressed to agents"
domain: robots-ai-crawlers
status: research
reviewed: 2026-12-30
---

# robots.txt: parser differences and text addressed to agents

A review of robots.txt beyond the allow and block rules the audits already
read. It records where the shared parser disagrees with documented behaviour,
and which robots.txt ideas have no documented reader. No audit changed because
of this note.

## Where our parser differs

Each case was run through `packages/core/src/gatherers/robots.ts` on
2026-12-30. In all four the parser says **allowed** and the cited source says
**blocked**.

| Case                              | robots.txt                                                                 | Path           | Source                                                                            |
| :-------------------------------- | :------------------------------------------------------------------------- | :------------- | :-------------------------------------------------------------------------------- |
| Wildcards left out of rule length | `Allow: /page` and `Disallow: /*.htm`                                      | `/page.htm`    | Google's own example: the longer `/*.htm` wins                                    |
| Path encoding not normalised      | `Disallow: /café` or `/caf%c3%a9`                                          | `/caf%C3%A9`   | RFC 9309 §2.2.2: compare percent-encoded forms                                    |
| Another directive splits a group  | `User-agent: GPTBot`, `Crawl-delay: 5`, `User-agent: CCBot`, `Disallow: /` | `/` for GPTBot | RFC 9309 §2.2.4: other records "MUST NOT interfere" with parsing the defined ones |
| Version after a space             | `User-agent: GPTBot 1.0`, `Disallow: /`                                    | `/` for GPTBot | Google's parser keeps only the leading product token                              |

The third case also applies to `Content-Signal`. Google's open-source parser
ends a run of `User-agent` lines only at `Allow` or `Disallow`.

Sources: [Google robots.txt specification](https://developers.google.com/crawling/docs/robots-txt/robots-txt-spec),
[RFC 9309](https://www.rfc-editor.org/rfc/rfc9309.html),
[google/robotstxt](https://github.com/google/robotstxt/blob/master/robots.cc)
(all verified 2026-12-30).

## Cases the audits do not judge

- **A 5xx or 429 robots.txt.** RFC 9309 §2.3.1.4 says a crawler "MUST assume
  complete disallow" on a server error. Google stops crawling at first on 5xx
  and 429. The permission audits return not applicable, so a site in this
  state gets no warning. One study found 71 such domains in the top 10,000. A
  check would need a repeat request, because one failed fetch may be a blip.
- **A sitemap on another host.** Google says the URL "doesn't have to be on
  the same host as the robots.txt file". The scan drops it, and
  `sitemap-exists` then fails the site for having none.
- **HTML served as robots.txt.** The same study found 398 domains. Google
  tries to extract rules from it. The audits treat it as unreadable.

Study: [AI Crawler Check, top 10,000 sites](https://aicrawlercheck.com/blog/ai-crawler-robots-txt-study-2026)
(verified 2026-12-30), a single snapshot from October 2026.

## Already handled

Cloudflare can prepend a managed block, which leaves a file with two
`User-agent: *` groups. The parser merges them, as RFC 9309 §2.2.1 requires.
See [Cloudflare's documentation](https://developers.cloudflare.com/bots/additional-configurations/managed-robots-txt/)
(verified 2026-12-30).

## Text addressed to agents

[Signals Corps](https://www.signalscorps.com/blog/robots-txt-instructions-to-ai-agents/)
(verified 2026-12-30) read 3,881,598 robots.txt files from Common Crawl. 9.7%
carried text addressed to AI: usage policies, pointers to `llms.txt`, and a
Shopify default that points agents to `agents.md` and a commerce endpoint.

- **Parsers drop comments.** A crawler using a standard parser never sees them.
- **Some agents do see them.** A shell fetch passes the whole file to the
  model. So does the reference MCP fetch server when robots.txt blocks a page.
- **Seeing is not obeying.** In 15 runs with a planted sign-up request, no
  agent followed it. The test covered Claude models in one harness on one day.

No vendor documents an agent that acts on robots.txt comments, an
`LLM-Policy:` line or a Markdown "LLM sitemap". A check for any of them would
be grade C at best and could not affect a score.

Request volume is not evidence of influence either. Crawlers fetch robots.txt
to learn what they may crawl, so a high count does not show that its layout or
wording changes citations.
