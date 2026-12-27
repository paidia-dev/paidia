---
audience: languages
kind: fix
---

`paidia check` and `checkPackage()` run on Node.js 22 too. Every worker had failed there at its start (`global is not defined`).
