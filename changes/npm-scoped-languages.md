---
audience: languages
kind: breaking
---

The npm package `paidia` is now `@paidia/core`: import `@paidia/core/conformance`, `@paidia/core/highlight` and `@paidia/core/testing` in a language's checks and tests. `Engine` and `readerToken` moved from `paidia/testing` to `@paidia/core/testing/node`; it and `@paidia/core/conformance` resolve under Node alone. Lock `@paidia/core` as `file:.paidia-core` (`nix build paidia#npm-core`), and drop it from the lock the workers are built with, which installs `@paidia/protocol` and `@paidia/worker` alone. The protocol layer and the worker library are `@paidia/protocol` and `@paidia/worker`; `paidia/protocol`, `paidia/worker`, `packages.npm-workers` and `lib.npmWorkersOverrides` are gone: use `lib.npmWorkerOverrides`.
