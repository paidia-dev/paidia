---
audience: sites
kind: breaking
---

A word of the model's API means one thing. `isLive()` of a playground, which had nothing to do with `live`, is `isCurrent()`; what `select()` gives is `Selected<T>`; a word of `disable` is an `EditorAid` (`EditorFeature` before), since a `Feature` is a part of the model; `workerFeatures` is gone, and a feature reads `host.package()?.negotiated.worker`. See `docs/migrating.md`.
