---
audience: sites
kind: breaking
---

`stop()` of a playground ends its runs and keeps the engine, as the Stop button does, and takes the output to stop; it replaces the model's `cancel()`. `release()` ends the runs and gives the engine up: the engine stops once every playground that shares it has been released, where the old `stop()` did nothing while a second playground of the language was on the page. See `docs/migrating.md`.
