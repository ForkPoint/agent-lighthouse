---
"@forkpoint/agent-lighthouse-core": patch
---

An audit result whose text quotes a very long value from the scanned site is now shortened instead of failing as an audit error. Every result's message, explanation, expected, found, remediation and display value is cut to the report schema's limit, marked "... (truncated)". `operability-safety/trust-txt-reciprocity-coherence` also cuts its quoted observation to 1000 characters; a live scan hit a trust.txt association value long enough to break the result.
