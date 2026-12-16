---
audience: sites
kind: fix
---

`model.onEvent`, and so the element's events, carry only what the model made: its own events and a feature's `emit`. An event another script dispatches on the model, a feature's through `host.model` too, reaches the model's own DOM listeners only.
