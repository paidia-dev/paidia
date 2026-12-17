---
audience: sites
kind: breaking
---

`@paidia/core/data` and `@paidia/data` list their names one by one: the framework's own helpers (`cleanFenceAttribute`, `textLines`, `escapeText`, `codeHtml`, `usedDocuments`, `dependencyOrder`, the limits `FENCE_LIMITS` and `RESOLVE_LIMITS`, the attribute table's plumbing and others) are no longer exported, and every name that is has its line in `docs/` (D150).
