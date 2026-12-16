---
audience: sites
kind: breaking
---

A `Playground` reaches a feature's methods only through `feature(name)`:
`(await pg.feature("lsp")).hover(at)` for the queries, `feature("marks")` for `mark()` and
`link()`, `feature("diff")`, `feature("examples")`, `feature("storage")`, `feature("share")` and
`feature("remote")` for the rest. `pg.diagnostics`, `capabilities`, `marked`, `linked`, `hovered`
and `uses` are the snapshot's keys (`pg.snapshot.diagnostics`). `docs/migrating.md` lists each. `hasFeature(name)` goes: `installed(name) !== undefined` answers it.
