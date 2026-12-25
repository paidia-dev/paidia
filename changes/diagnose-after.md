---
audience: languages
kind: feature
---

`diagnoseAfter` of `serve()` waits that many ms after a change before it calls `diagnose`, and checks only the last text. `diagnose` gets an `AbortSignal` that fires when a newer text comes.
