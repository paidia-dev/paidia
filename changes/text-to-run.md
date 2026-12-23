---
audience: languages
kind: breaking
---

A run names the text to run in one place. `ctx.document` is always what to run, with the files beside it and
the line where the reader's code starts; `ctx.context`, `ctx.files` and `ctx.firstLine` are gone, and the
page's tests are `ctx.tests`. A worker without `serve()` runs `textDocument.text` where a run has one.
`paidia check` fails a worker that runs the open document instead ([docs/migrating.md](docs/migrating.md)).
