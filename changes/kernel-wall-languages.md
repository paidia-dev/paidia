---
audience: languages
kind: breaking
---

`@paidia/core` no longer exports the type `Launcher`. A test that drives the engine itself imports `Engine`, `Launcher` and
`readerToken()`, a stand-in for the reader's action, from `@paidia/core/testing/node`, which is outside the semver guarantee.
`readerToken()` throws where `document` exists.
