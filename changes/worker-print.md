---
audience: languages
kind: feature
---

`print(stream, text)` in the context of `serve()`'s `produce` and `action`, for what a program
prints: call it at each write. The first writes go at once, so a program that prints and then never
yields shows its last lines; many are gathered, one message each 40 ms. A package needs no buffer or
timer of its own.
