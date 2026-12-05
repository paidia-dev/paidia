---
audience: sites
kind: breaking
---

`sources`, `base`, `frames`, `frameDocument` and `integrity` freeze when the first engine
starts, like `sandbox` and `remotes`: a later `configure()` that changes one throws
`sandbox-frozen`. A directory `sources` lists is now fetched with its own pin however a page
reaches it, and the settings the page reads back are frozen (`docs/migrating.md`).
