---
audience: operators
kind: fix
---

A remote's busy limit (`busyMs`) also ends a looping jail on a host whose CPUs are all taken, where each jail gets less than half of one, once it used `busyMs` of CPU time; before, such a loop ran until its CPU budget or its session's time was spent.
