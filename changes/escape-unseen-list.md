---
audience: sites
kind: fix
---

Escape, then Tab, leaves the editor also right after typing a word that the language server has nothing for. Before, the first Escape closed a completion list that was not shown, and Tab indented.
