---
audience: sites
kind: fix
---

`getSnapshot` of a playground or model is one bound function, like `subscribe`, so `useSyncExternalStore(pg.subscribe, pg.getSnapshot)` works as written.
