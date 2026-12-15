---
"@forkpoint/agent-lighthouse-core": patch
---

JSON-LD present is now titled Structured data present. It accepts Microdata and RDFa alongside JSON-LD, and leaves malformed scripts to Schema validation. Schema validation skips pages with no JSON-LD to check and still diagnoses malformed scripts. Product identifiers and Advanced product details skip absent Product markup. Offer schema skips pages with neither Product nor Offer markup. Product transactional certainty skips products with no declared Offer. Optional product identifiers only receive a finding when declared without a usable value. The report preserves other usable identifiers alongside the finding.
