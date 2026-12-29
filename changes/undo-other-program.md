---
audience: sites
kind: fix
---

With `storage`, Undo stays within the program that is open. Before, Ctrl+Z after another example was chosen, or another key opened (`openKey()`), could write parts of the program before into the new one, and the store kept them. An editor of your own that has an undo needs `clearHistory` for it ([docs/model.md](docs/model.md#an-editor-of-your-own)).
