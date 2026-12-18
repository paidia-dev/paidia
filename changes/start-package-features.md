---
audience: languages
kind: feature
---

`startPackage(dir, { features })` names and serves host features as a page does: `checking: true` makes `pkg.diagnostics()` wait while a worker whose variant declares `checking` says it has ranges left to check, and `input: [lines]` answers each `playground/input` with the next line, then with the end of input (one list, shared by every run of the client). Without it the host names no feature, as before.
