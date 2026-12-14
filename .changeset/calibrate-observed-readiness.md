---
"@forkpoint/agent-lighthouse-core": major
---

Make token ratio and extraction determinism advisory measurements. Their previous thresholds no longer affect readiness scores. The findings still show token counts, extractor overlap, and missing extraction output.

Return not applicable when sampled pages provide no review evidence, no readable FAQ signal, or confirmed absence of the optional AI catalog. Preserve findings for observed review UI and broken advertised catalog files. Report unread manifest probes separately from confirmed absence.
