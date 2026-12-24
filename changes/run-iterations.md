---
audience: sites
kind: fix
---

Two iterations over one `run()` each get their batches and end; before, the first waited for ever. A `run()` that
rejects and that nobody awaits or iterates is an unhandled rejection now, where it was silent.
