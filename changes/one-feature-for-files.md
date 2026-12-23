---
audience: languages
kind: breaking
---

The worker feature `files` is gone: a worker that reads the files beside the code in a run names `documentContext`, as one that reads them in its checks does. With `serve()` that is the one word in `features`; a worker without it takes a run's files from the last `playground/documentContext` of the document, since a run's `context` has none ([docs/migrating.md](docs/migrating.md)). `paidia check` fails a package that still names `files`.
