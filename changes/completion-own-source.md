---
audience: sites
kind: breaking
---

The editor has CodeMirror's completion only while a language server answers. If your `editorExtensions` bring a completion source of their own, put `autocompletion()` of `@codemirror/autocomplete` beside it ([docs/elements.md](docs/elements.md#extending)).
