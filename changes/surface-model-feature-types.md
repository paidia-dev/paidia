---
audience: sites
kind: breaking
---

The core's own features (`lspFeature`, `cellsFeature`, …) are typed `Feature<Api>` and `use()` has one signature, `use<Api>(feature: Feature<Api>): Api`; a feature written with a second `install` argument no longer compiles, and no type of the package reaches the core's port. `diff`, `session`, `argv`, `autorun` and `degradations` join the features `feature(name)` types, with `DiffApi`, `SessionApi`, `ArgvApi`, `AutorunApi`, `DegradationsApi` and their `…Feature` values exported.
