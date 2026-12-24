---
audience: languages
kind: feature
---

`positionAt(text, offset, { unit })` of `@paidia/protocol` gives LSP's position for an offset in UTF-16 units or in
bytes of UTF-8, and `renameUris(message, rename)` puts a language server's own names of documents into an LSP
message. Both replace code that each package had to write.
