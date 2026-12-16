---
audience: operators
kind: breaking
---

A jail's `cpuSeconds`, `wallSeconds` and `idleSeconds` take at most 2147483 and its `busyMs` at most 2147483647, in a limits file and the NixOS option: a larger budget was no limit. A floor of `wallSeconds` or `idleSeconds` above the remote's `sessionMs` or `idleMs` stops the start, naming both, since that clock ends the session first.
