---
audience: sites
kind: breaking
---

The editor keeps its problems itself, and `@codemirror/lint` is no dependency of `@paidia/core` any
more: `lintGutter()` or `forEachDiagnostic()` in `editorExtensions` finds none of them (read
`snapshot.diagnostics`), and a site that imports the package installs it. F8, Shift+F8, Ctrl/⌘+Shift+M
and Ctrl/⌘+F in the code are the editor's: a site's CodeMirror keymap needs `Prec.high` to take one.
