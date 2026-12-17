---
audience: sites
kind: fix
---

A model from `createModel()` that names a remote the site does not have loads its package and
says `remote-unknown` as its error, with or without the `remote` feature; a run rejects with it.
Before, without the feature, the package failed to load. A model made without the `remote` feature runs a package whose Run stays in the browser and whose language server is on the remote: Run works and there is no server; nothing starts on a remote, also where the site agreed for the reader (`consent: "site"`).
