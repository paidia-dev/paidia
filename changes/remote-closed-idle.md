---
audience: operators
kind: fix
---

A closed session is freed when its worker has ended. Before, output that came during the end kept
the session's idle clock, and so its memory, for another `idleMs` (10 minutes by default).
