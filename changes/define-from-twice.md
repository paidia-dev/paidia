---
audience: sites
kind: fix
---

A second `defineFrom()` of the same `define.js` after a playground ran no longer throws
`sandbox-frozen`: setting a frozen setting again to the value in force is no change. Another
frames table still is.
