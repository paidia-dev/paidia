---
audience: sites
kind: breaking
---

The elements' printed types are what they hold: `run()` resolves a `RunResult`; `snapshot` of `<paidia-output>` is an `OutputSnapshot` and of `<paidia-items>` an `OutputSnapshot`, an `ItemsDetail` or undefined; `setup`, `prelude` and `tests` may be undefined; `examples` is read-only; a view element's `playground` reads a model and takes a model or an element; `runTimeout` reads a number; each event's `detail` is the model's type (`playground-change` carries `value`). Code that relied on the old types may need a change; see docs/migrating.md.
