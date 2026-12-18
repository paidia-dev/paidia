---
audience: languages
kind: breaking
---

`checkPackage` and `paidia check <dir> options.json` refuse an option the kit does not know, or one of the wrong shape, where they ignored it: `checkPackage` throws a `TypeError` naming it, and `paidia check` exits 2. A misspelt probe no longer lets the check pass unchecked.
