---
audience: sites
kind: fix
---

`stop()`, `release()` and `focus()` of an element whose code then does not load no longer leave an
unhandled rejection on the page. The console names the element that did not load, as before.
