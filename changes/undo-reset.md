---
audience: sites
kind: feature
---

Reset can be undone. While it can, its button says "Undo", with the name "Undo reset", and brings back the reader's code, whose it was, their input and the stored entry; a screen reader hears it once. It ends when the reader edits, a run starts or the page sets the code. In the model: `undoReset()` and `snapshot.canUndoReset`. A page that fills the slot `reset-label` or `reset-icon` may fill `undo-reset-label` and `undo-reset-icon` too. Reset's button is as wide as the wider of the two labels, also of your own. In the editor's undo history a Reset is a step of its own, also right after typing.
