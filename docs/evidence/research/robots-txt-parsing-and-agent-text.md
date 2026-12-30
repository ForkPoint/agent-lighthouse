---
title: "robots.txt: parser differences and text addressed to agents"
domain: robots-ai-crawlers
status: research
reviewed: 2026-12-30
---

# robots.txt: parser differences and text addressed to agents

A review of robots.txt beyond the allow and block rules the audits already
read. It records where the shared parser disagreed with documented behaviour,
and which robots.txt ideas have no documented reader.

## Where our parser differed

Each case was run through four parsers on 2026-12-30. "Blocked" is what the
rule asks for. Our parser said **allowed** in all four cases and was corrected
the same day.

| Case                                  | robots.txt                                                                            | Google  | Protego 0.7.0 | CPython main |
| :------------------------------------ | :------------------------------------------------------------------------------------ | :------ | :------------ | :----------- |
| Wildcards left out of rule length     | `Allow: /page`, `Disallow: /*.htm` for `/page.htm`                                    | blocked | blocked       | blocked      |
| Path encoding not normalised          | `Disallow: /café` for `/caf%C3%A9`                                                    | blocked | blocked       | blocked      |
| Another directive ends the agent list | `User-agent: GPTBot`, `Crawl-delay: 5`, `User-agent: CCBot`, `Disallow: /` for GPTBot | blocked | allowed       | allowed      |
| Version after a space                 | `User-agent: GPTBot 1.0`, `Disallow: /`                                               | blocked | allowed       | allowed      |

The Google column was read from its specification and parser source. The other
two were executed.

### The disputed case: Crawl-delay between agents

RFC 9309 §2.2.4 says other records "MUST NOT interfere with the parsing of
explicitly defined records". Google's parser follows it, and so does
[crawler-commons](https://github.com/crawler-commons/crawler-commons), a Java
library for crawlers. Protego and CPython end the group at `Crawl-delay`.
OpenAI, Anthropic and Perplexity do not document which way they read it.

The shared parser follows the standard. An audit does not fail a site on this
reading alone. When a block on `/` exists only because of it, the audit warns,
names the directive and says how to settle it: add an `Allow` or `Disallow`
line under the agent.

The pattern is common. In 841 live robots.txt files from the most visited
sites, 29 had a `Crawl-delay` between two agents. The owner usually meant two
separate groups. Under the standard, the first agent also gets the second
agent's rules.

`Content-Usage` does end the list. The
[IETF AI preferences draft](https://datatracker.ietf.org/doc/draft-ietf-aipref-attach/)
adds it to the grammar as a rule.

### Effect on real files

Old and new parsers were compared on 784 live files, 14 crawler tokens and up
to 81 paths each. 17 sites changed. Every change went from allowed to blocked,
none the other way. For four sites a crawler's access to the homepage changed,
each time because of a `Crawl-delay` line.

Sources: [Google robots.txt specification](https://developers.google.com/crawling/docs/robots-txt/robots-txt-spec),
[RFC 9309](https://www.rfc-editor.org/rfc/rfc9309.html),
[google/robotstxt](https://github.com/google/robotstxt/blob/master/robots.cc),
[Protego](https://github.com/scrapy/protego),
[CPython robotparser](https://github.com/python/cpython/blob/main/Lib/urllib/robotparser.py)
(all verified 2026-12-30).

## Cases the audits now report

- **A 5xx robots.txt.** `no-blanket-block` warns when two reads both answer
  5xx. Google stops crawling at first. Amazon documents the opposite: its bots
  act as if the file does not exist, or use a copy from the last 30 days. The
  other AI vendors say nothing. One
  study found 71 such domains in the top 10,000.
- **A sitemap on another host.** `sitemap-exists` is not applicable instead of
  failing the site for having none.

## Left out

- **A 503 served through Cloudflare.** It cannot be told apart from a refusal
  of this scanner, so it is not reported.
- **A 429 robots.txt.** Google treats it like a 5xx, but it may be this scan's
  own request rate.
- **HTML served as robots.txt.** The same study found 398 domains. Google
  tries to extract rules from it. The audits treat it as unreadable.

Study: [AI Crawler Check, top 10,000 sites](https://aicrawlercheck.com/blog/ai-crawler-robots-txt-study)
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

The crawler pages of OpenAI, Anthropic, Perplexity, Apple and Amazon do not
mention comments in robots.txt (read 2026-12-30). None documents an agent that acts on robots.txt comments, an
`LLM-Policy:` line or a Markdown "LLM sitemap". A check for any of them would
be grade C at best and could not affect a score.

Request volume is not evidence of influence either. Crawlers fetch robots.txt
to learn what they may crawl, so a high count does not show that its layout or
wording changes citations.
