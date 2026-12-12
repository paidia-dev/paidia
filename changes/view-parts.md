---
audience: sites
kind: fix
---

A playground redraws only the part whose data changed: typing redraws neither the toolbar nor the
tabs. A part that loads later (the remote's question, the input fields, a tree, verdicts or graph
item) brings its rules with its chunk, and each such sheet is added once, not once per editor.
