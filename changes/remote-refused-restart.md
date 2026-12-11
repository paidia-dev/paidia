---
audience: sites
kind: fix
---

When the remote refuses a worker as the engine restarts, what can run in the browser goes on there,
as after a refused start. A package whose language server runs only on the remote keeps a working
Run, `state.server` is `"failed"`, and the next Run or `activate()` asks the remote again. Before, the
whole engine failed.
