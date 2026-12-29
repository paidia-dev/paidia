---
audience: sites
kind: fix
---

`paidia pages` and the Astro integration run a playground with the attribute `variant` by the variants that it leaves. Before, an output computed in the build could come from another variant than the reader's ([docs/building.md](docs/building.md#when-something-is-wrong)).
