---
audience: languages
kind: fix
---

`ctx.input()` of `@paidia/worker` reads the run's `stdin` where it holds text, to its end, and asks
the reader only when it is absent or empty. Before, a host that could ask was always asked, and the
text the reader typed into the input field was lost. A worker written without `serve()` does the
same (`docs/protocol.md` §5.2).
