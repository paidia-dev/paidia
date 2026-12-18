---
audience: languages
kind: feature
---

A worker started again (after a crash or a timeout) compiles none of its package's
WebAssembly files again: the sandbox frame compiles each file once and hands the Module to every
worker of the engine. Load modules with `WebAssembly.compile`, `instantiate`, `compileStreaming` or
`instantiateStreaming` to have it; `new WebAssembly.Module` still compiles in the worker.
