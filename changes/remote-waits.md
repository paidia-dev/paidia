---
audience: sites
kind: fix
---

A remote's `ticket` function is called before the connection opens and has 30 seconds, so a slow endpoint no
longer ends as a refusal by the remote; one that fails is named in the console. A wait in the remote's queue no longer
counts against the manifest's `startMs`.
