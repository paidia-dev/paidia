---
audience: sites
kind: fix
---

`paidia annotate` waits for a package that says it is still checking the code (`playground/checking`), so an error an incremental server reports late fails the build. `--timeout` bounds the whole wait, and a package still checking then fails the build too. A package that says nothing is still given `--diagnostics-ms`.
