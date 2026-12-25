---
audience: operators
kind: fix
---

A program in a jail no longer reads the machine's host name (it is `jail`) or its kernel's command line. `docs/remote.md`, "What a jail is", lists what a program still sees of the machine, the path of the engines among it.
