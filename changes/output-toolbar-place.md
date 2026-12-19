---
audience: sites
kind: fix
---

`<paidia-output controls>` keeps the place of its toolbar from its first paint, so nothing below it moves when the package loads. The empty pane is 13 px taller with the default look: its least height now counts below the toolbar.
