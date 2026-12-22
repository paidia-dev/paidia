---
audience: sites
kind: breaking
---

`precomputePage`'s `compute` and `Precomputer.compute` give a list of `OutputSnapshot`, not a record of items by output, and `outputsTemplate`, `partsOf` and `textOf` are gone from `./precompute`. Pages that are already built load as before.
