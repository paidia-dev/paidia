---
audience: sites
kind: fix
---

`paidia pages` and `paidia check` no longer print Node.js's warning about `vm.USE_MAIN_CONTEXT_DEFAULT_LOADER` for a package
whose worker uses it: standard error is empty when all is well ([docs/building.md](docs/building.md)).
