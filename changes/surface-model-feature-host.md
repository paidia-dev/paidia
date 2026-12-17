---
audience: sites
kind: breaking
---

The feature interface is frozen at 1.0.0 like the rest of the API, and each `FeatureHost` member has a user. `host.outputs.produce()` is gone: a feature runs an output with `host.model.run(id)`.
