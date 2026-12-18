---
audience: everyone
kind: breaking
---

The toolbar's note (part `note`) has the class `pg-toolbar-note`, no longer `pg-note`, which is a note's box in the code alone. A sheet added with `addStyleSheet` that styled the toolbar's note by its class names the new one; `::part(note)` is unchanged. `docs/styling.md` lists the step controls', goals' and tags' parts, and the tokens that restyle the notes.
