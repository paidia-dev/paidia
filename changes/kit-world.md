---
audience: languages
kind: fix
---

Under `paidia check` and on a remote, a worker gets the events `error` and `unhandledrejection` and has a
`location`, as in a browser. It has no `crypto.subtle` there, as in Chromium. An `unhandledrejection` event that the package sends
itself ends the worker under `paidia check` too, unless a listener calls `preventDefault()`.
