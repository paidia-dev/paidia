---
audience: languages
kind: feature
---

A worker that computes without yielding can be stopped without a restart: a variant that needs threads and lists `interrupt` in its `features` finds an `Int32Array` at `self.playground.interrupt` (`serve()` returns it as `interrupt`), and the host writes 2 at its index 0 when the run named at index 1 is cancelled or its time is up. `serve()` names it; a worker without `serve()` does so itself. See `docs/protocol.md` §4.4.
