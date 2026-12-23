---
audience: languages
kind: breaking
---

A package lists its outputs in the manifest alone: `serve()` takes no `outputs`, and a worker answers none to
`initialize`. The host sends each option of an output with its value, also the default ([docs/migrating.md](docs/migrating.md)).
