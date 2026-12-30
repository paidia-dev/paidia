---
audience: languages
kind: feature
---

A package's own renderer may compile WebAssembly: it declares `policy: "wasm"` beside its `module`. It runs only on a site that lets the package draw (`sandbox.renderers`), in a frame of its own that
allows this and nothing else. The default sandbox is unchanged ([docs/protocol.md](docs/protocol.md#54-renderers-of-your-own), [docs/sandbox.md](docs/sandbox.md#renderers)).
