---
audience: languages
kind: feature
---

A worker that names the feature `documentContext` is told the files beside the reader's code, and where that code starts, with each document (`playground/documentContext`), so a run has them and its checks no longer mark code that uses such a file. `serve()` gives your functions `document.files`, `firstLine`, `codeStart` and `codeEnd`, a run also `ctx.files` and `ctx.after` (the hidden text after the code), and a function in `requests` gets the document as its third argument; an example may have `files`, and `paidia check` takes the option `documentContext` ([docs/guide.md](docs/guide.md)).
