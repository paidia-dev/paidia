---
audience: languages
kind: fix
---

`serve()` of `@paidia/worker`: a run begins once the one before it, or one that was stopped, has answered (side by side it waits 0.1 s at most). Before, a second press of Run while a program computed could end with "The engine was restarted", as in Python.
