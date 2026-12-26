---
audience: languages
kind: breaking
---

A manifest is refused where a file's path is another's directory, among an example's `files` or in `project` ([`docs/migrating.md`](docs/migrating.md)). No run and no language server gets such files any more, so a worker needs no check of its own.
