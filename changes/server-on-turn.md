---
audience: sites
kind: breaking
---

Run no longer downloads and starts the language server where it has a worker of its own: it comes
once the reader turns to the editor (focus, or a pointer that rests on the code after their Run).
Until then Run's label names the smaller download. A page that wants the server without that calls
`activate()`; a browser test calls `diagnostics()` of its handle, which starts the server and waits
([docs/migrating.md](docs/migrating.md#the-language-server-comes-with-the-editor-d178)).
