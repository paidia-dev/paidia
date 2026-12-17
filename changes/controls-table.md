---
audience: sites
kind: breaking
---

`@paidia/core/controls` no longer exports `BUILT_IN`. Every built-in control, eager or loaded on demand, is
a row of one table: ask `isBuiltIn(name)` and `await loadControl(name)` instead. See
`docs/migrating.md`.
