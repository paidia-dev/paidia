---
audience: languages
kind: feature
---

A diagnostic's `code` is shown after its message, and is a link when the diagnostic has LSP's
`codeDescription: { href }` with an `http(s)` URL. It works in `textDocument/publishDiagnostics` and in the
diagnostics item. The code of a foreign package, or of foreign code, is text.
