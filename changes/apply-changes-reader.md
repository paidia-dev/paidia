---
audience: sites
kind: fix
---

`applyChanges(changes, { provenance: "reader" })` on a playground with no editor updates the snapshot, tells the features that follow the code and sends the language server the new text, as it does with an editor.
