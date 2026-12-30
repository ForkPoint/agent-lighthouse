---
"@forkpoint/agent-lighthouse-core": patch
---

Remove four kinds of false finding and one audit error. `fake-headings` no longer reads the alignment class `text-xl-left` as large text. `about-credentials` no longer reports a missing page when a path answers with a refusal or a server error. `dates-on-content` leaves an unlabelled date right under the title unscored instead of reporting no date. `comparison-tables` ignores a heading that only links to another page. Token counts no longer fail on a page whose text contains a tokenizer marker such as `<|endoftext|>`.
