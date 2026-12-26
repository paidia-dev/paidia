---
audience: sites
kind: fix
---

With `bindShared`, a result that is deleted from the shared map goes from every reader's page. It stayed there, and the console said that a snapshot was broken.
