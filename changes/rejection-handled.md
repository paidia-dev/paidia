---
audience: languages
kind: fix
---

A promise rejection that nothing catches no longer restarts the worker when the worker's own `unhandledrejection` listener calls `event.preventDefault()`, as for `error` events. A program's `Promise.reject(…)` can be printed as its error, and the page's other runs go on. See `docs/protocol.md` §3.1.
