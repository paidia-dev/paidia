---
audience: sites
kind: fix
---

A `session` attribute with a name the model does not take no longer stops the element: it is dropped with one console warning and the playground runs without a session. Set as a property from script, it throws a `TypeError`.
