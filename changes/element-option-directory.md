---
audience: sites
kind: breaking
---

`paidia site --element`, `paidia check --modules --element` and `assembleSite({ element })` take the directory that holds the elements' `element/` and `chunks/` (the npm package's `cdn/`), not `element/` itself (`docs/migrating.md`).
