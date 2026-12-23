---
audience: languages
kind: breaking
---

`print()` and `emit()` in `serve()` never throw. They give `false` once the run is over: stopped, past
the most a run may send, or answered. End the program there; a runtime's write answers `EPIPE`.
[Migrating](docs/migrating.md) has the rows.
