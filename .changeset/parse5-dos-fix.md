---
"@forkpoint/agent-lighthouse-core": patch
---

The bundled HTML parser now uses parse5 8.1.1. Earlier packages shipped parse5 7.3.0, which is affected by GHSA-wp8c-jm64-5g84: crafted HTML with mismatched surrogate pairs could stall parsing. A scan reads HTML from the scanned site, so this reached the scanner.
