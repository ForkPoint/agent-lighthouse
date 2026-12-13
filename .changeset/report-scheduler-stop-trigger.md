---
"@forkpoint/agent-lighthouse-core": minor
---

Reports of a homepage fetch held back by the request scheduler now name the
triggering response when it is known. Scheduler state and fetch results carry
optional stop details. The diagnostic includes the responding host and a
public endpoint label, omitting arbitrary paths, credentials, query strings
and fragments.
