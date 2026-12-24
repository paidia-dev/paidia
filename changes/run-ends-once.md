---
audience: sites
kind: fix
---

A run that a later run of its output or a Reset replaces ends with a last `playground-items` event (`final`, `cancelled`)
and resolves with what it gave until then. Before, it had no last event, and its result held what the output showed
afterwards: a later run's items, or the page's result as `ok` after a Reset.
