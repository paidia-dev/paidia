---
audience: sites
kind: fix
---

A model from `createModel()` that names a remote the site does not have loads its package and
says `remote-unknown` as its error, with or without the `remote` feature; a run rejects with it.
Before, without the feature, the package failed to load.
