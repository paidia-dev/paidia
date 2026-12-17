---
audience: sites
kind: fix
---

When the remote refuses a start, each worker of that start that has a browser variant runs in
the browser, and only a worker that has none fails. A package whose language server runs only on
the remote keeps a working Run; before, the whole engine failed. `state.remote.status` is then
`"refused"` while `state.engine` is `"ready"`. When the remote refuses a worker as the engine restarts, the same holds: what can run in the browser goes on there, `state.server` is `"failed"` for a language server that runs only on the remote, and the next Run or `activate()` asks the remote again.
