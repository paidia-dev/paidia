---
audience: sites
kind: breaking
---

The language-server session is the editor's only client: `configure({ lsp })`, the playground option `lsp`, `@codemirror/lsp-client` and `Editor.setLanguageServer` are gone, and so are the library client's rename key (F2) and references list (the model's `rename()` and `references()` stay). Delete the `lsp` key; see `docs/migrating.md`. A server's Markdown loads its `marked` chunk at first use.
