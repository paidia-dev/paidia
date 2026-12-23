---
audience: sites
kind: breaking
---

Engines stay inside the framework: `@paidia/core` no longer exports `Registry`, `registry()` and
`Language`, `@paidia/solid` no longer exports `Registry` and `registry()`, and a playground has
no `registry` option. `pg.registry` is `pg.packages`, and the item views take `packages` for
`registry`. See `docs/migrating.md`.
