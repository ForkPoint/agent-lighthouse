---
"@forkpoint/agent-lighthouse-core": patch
---

Landed-cost and returns now checks published shipping or return policy markup on sampled product offers. It skips offers with neither artifact, accepts return country arrays, and uses the sampled merchant's standard policy when an offer has no override.
