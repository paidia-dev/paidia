---
audience: languages
kind: fix
---

A worker that ends by itself now fails the conformance kit at once, with its own words, and the package's other workers are still checked. This includes a worker that calls `close()` when a run is cancelled.
