---
"@forkpoint/agent-lighthouse-core": patch
---

Extractor survival recall now reports lost spans grouped by place and cause, one line each, instead of one run-on line of CSS ancestor chains. Each line names the section (its id or heading), the element that deleted the spans (such as a `<button>`, which Readability removes with its contents), and quotes one example with block boundaries kept. The fix text is built from the causes found. The guidance example is marked as an example. Status and recall are unchanged.
