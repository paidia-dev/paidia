---
audience: languages
kind: breaking
---

`RpcError` of `@paidia/core/conformance` is made as `@paidia/worker`'s is, `new RpcError(code, message, data?)`, no longer from a response's error object; both carry `code`, `message` and `data`. A worker on `serve()` that throws `new RpcError(code, message, data)` sends `data` with its answer.
