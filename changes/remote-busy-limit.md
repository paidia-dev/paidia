---
audience: operators
kind: fix
---

A remote's busy limit (`busySeconds`) also ends a looping jail on a host whose CPUs are all taken, where each jail gets less than half of one, once it used that much CPU time; before, such a loop ran until its CPU budget or its session's time was spent.
