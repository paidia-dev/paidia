---
audience: languages
kind: breaking
---
`@paidia/protocol` holds the protocol alone: the manifest, JSON-RPC, the methods, the items and their validators. A line of a check's report is a `Finding` of `@paidia/core/conformance`. A package's worker is built with `@paidia/protocol` and `@paidia/worker` only, so it no longer has `composeDocument`, `parseFence`, a snapshot's types and the other names of the pure data. A site or a build that installs `@paidia/core` imports them from `@paidia/core/data` (`docs/migrating.md` lists them).
