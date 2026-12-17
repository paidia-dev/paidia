---
audience: languages
kind: breaking
---

`@paidia/core/conformance` follows semver: `checkPackage`, and `startPackage`, which starts a built package's workers under Node.js and drives them as a page does (`open`, `produce`, `action`, `diagnostics`, `request`). A run or request past its limit rejects with the page's `PlaygroundError`, code `timeout`. `Engine`, `Client`, `Router`, `Timeout` and `startNodeWorker` are gone from it; `docs/migrating.md` says what replaces each.
