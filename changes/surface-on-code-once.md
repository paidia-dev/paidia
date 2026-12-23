---
audience: sites
kind: fix
---

A feature's `host.document.onCode` listener hears every change of the code once, with the same `by` whether an editor is shown or not: `site` for `code`, `loadText()` and `reset()`, `foreign` for a collaborator's `applyChanges()`, a link or the store. Before, with an editor, it heard none of these, and `reset()` said `reader`. `from` is `editor` for an edit made in the editor or as one, `model` for code set whole.
