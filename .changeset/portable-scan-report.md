---
"@forkpoint/agent-lighthouse-core": minor
"@forkpoint/agent-lighthouse-report": minor
"@forkpoint/agent-lighthouse": minor
---

Add compact and portable scan reports via `toPortableReport`, `hydratePortableReport`, and the CLI `--output portable` format.

- Reduces payloads by omitting static registry metadata and derived report sections.
- Reconstructs report sections using the originating audit registry. Pass the original scan configuration when using a custom registry.
- `hydrateReport` in `@forkpoint/agent-lighthouse-report` now seamlessly accepts both `PersistedScanRow` and `PortableScanReport`.
