---
audience: languages
kind: feature
---

A variant with `requires: ["threads"]` gets shared memory where its frame is isolated, and can start module workers and name files with `new URL(path, import.meta.url)`, as Emscripten's `-pthread` builds do. Keep a variant without threads after it: foreign code, Firefox and WebKit run that one ([docs/protocol.md](docs/protocol.md)).
