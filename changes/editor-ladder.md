---
audience: sites
kind: feature
---

`editor` on `<paidia-playground>` says how much editor to download: `none` keeps your `<pre>` and ships no editor (read-only is implied), `basic` is CodeMirror without the language server, `full` (the default) adds the server's diagnostics, hover and completion as a chunk of its own. It is live: raising it loads what it needs then, lowering it keeps the text.
