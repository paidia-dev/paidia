---
audience: languages
kind: fix
---

Each worker of a package gets the changes of a document as its own `initialize` result asks (`textDocumentSync`). Before, an outputs worker got changes with a `range` if the language server's worker had asked for them. `paidia check` sends a change with a range to a worker that asks for incremental sync, and says `not proved` where it has no program for that: an outputs worker needs an example that prints something, the language server's worker the option `diagnostic`.
