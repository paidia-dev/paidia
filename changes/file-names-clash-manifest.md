---
audience: languages
kind: breaking
---

A manifest is refused where two files are one place on a disk or a file's path is another's directory, among an example's `files` or in `project`, and where an example's file has the name of a directory ([`docs/migrating.md`](docs/migrating.md)). The conformance kit refuses them in its option `documentContext` too. A page sends such files to no run and no language server. A worker on a remote can be spoken to by others than a page: it still resolves each name inside its own directory, never outside it. A name comes as the page wrote it: `./a` is `a`.
