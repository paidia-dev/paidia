---
audience: languages
kind: feature
---

`run(text, options)` of `startPackage` opens a text, runs it and closes it, and gives its status, `stdout`, `stderr`, diagnostics, verdicts and items. A run that fails rejects with an error whose `shown` has what it printed until then ([the guide](docs/guide.md#a-languages-own-checks)).
