---
audience: sites
kind: fix
---

When the remote refuses a start, each worker of that start that has a browser variant runs in
the browser, and only a worker that has none fails. A package whose language server runs only on
the remote keeps a working Run; before, the whole engine failed. `state.remote.status` is then
`"refused"` while `state.engine` is `"ready"`.
