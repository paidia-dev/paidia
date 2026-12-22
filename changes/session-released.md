---
audience: sites
kind: fix
---

A `session` whose last playground got foreign code (a share link's, say) now ends in the worker that held it. Before, a playground that joined the session later still saw what the first had defined, while its chip counted from run 1.
