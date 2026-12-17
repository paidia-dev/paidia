---
audience: languages
kind: breaking
---

`HOST_FEATURES` of `@paidia/protocol` lists `input` only, and `WORKER_FEATURES` and `WorkerFeature` are gone: a feature name is in a public list once its method is built. The names that `docs/protocol.md` reserves are still ignored where nobody serves them, and any worker may list a name.
