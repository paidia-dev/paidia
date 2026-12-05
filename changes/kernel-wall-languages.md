---
audience: languages
kind: breaking
---

The `Launcher` type moved from `paidia/core` to `paidia/conformance`, beside `Engine`.
`paidia/testing` under Node also exports `Engine`, `Launcher` and `readerToken()`, a stand-in
for the reader's action in tests, which throws where `document` exists.
