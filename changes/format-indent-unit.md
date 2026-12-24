---
audience: languages
kind: fix
---

`textDocument/formatting` and `rangeFormatting` name the step of the manifest's `editor.indentUnit` in their options (a
tab is `{ tabSize: 4, insertSpaces: false }`), where they always said two spaces.
