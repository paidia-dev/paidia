---
audience: sites
kind: fix
---

`data-pg-wrap="false"` on a block that `upgrade()` turns into a playground also holds against a language that wraps its long lines of its own accord. Until now such a block wrapped all the same ([docs/playgrounds.md](docs/playgrounds.md)).
