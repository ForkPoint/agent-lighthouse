---
"@forkpoint/agent-lighthouse-core": patch
---

The bundled HTML parser now uses domutils 4.1.2. Earlier packages shipped domutils 3.2.2, which has six published advisories: deeply nested or very wide HTML could overflow the call stack or take quadratic time to process. Core already refuses pages nested deeper than its analysis limit, which reduces the exposure.
