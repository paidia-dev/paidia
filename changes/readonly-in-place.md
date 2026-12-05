---
audience: sites
kind: fix
---

Changing `readonly` at run time reconfigures the editor in place instead of making it again: the selection, scroll position and undo history stay, and a read-only editor still lets the reader select, copy and hover.
