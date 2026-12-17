---
audience: sites
kind: breaking
---

The language-server session is the editor's only client: `configure({ lsp })`, the playground option `lsp`, `@codemirror/lsp-client` and `Editor.setLanguageServer` are gone. Delete the `lsp` key; see `docs/migrating.md`. A server's Markdown loads its `marked` chunk at first use.
