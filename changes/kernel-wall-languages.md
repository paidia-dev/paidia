---
audience: languages
kind: breaking
---

The `Launcher` type moved from `@paidia/core` to `@paidia/core/conformance`, beside `Engine`.
`@paidia/core/testing/node` exports `Engine`, `Launcher` and `readerToken()`, a stand-in
for the reader's action in tests, which throws where `document` exists.
