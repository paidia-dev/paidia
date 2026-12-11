---
audience: sites
kind: fix
---

After `setKeymap()`, `snapshot.keymap` is the new one at once and the listeners hear of it. It kept
the old one until something else changed.
