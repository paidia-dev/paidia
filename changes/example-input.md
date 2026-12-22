---
audience: languages
kind: feature
---

An example in the manifest may name its input: `stdin` (a file of the package) and `argv` (a list
of strings). The conformance kit runs the example with them. The kit now compares an example's
status whether or not it names an expected text: one that answers `error` needs `"status": "error"`.
