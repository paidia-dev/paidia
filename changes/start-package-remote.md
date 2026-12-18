---
audience: languages
kind: feature
---

`startPackage(dir, { remote })` runs every worker of a package through a remote, as `paidia check --remote` does: a package's own checks reach a worker with no browser variant. For a loopback remote over an engines directory, start `startEngineServer` of `@paidia/remote/testing` and pass its URL and tickets as `remote`.
