---
audience: operators
kind: breaking
---

How many engines run at once is three budgets: `jails` (twice the CPUs), `totalMemoryMiB` and the new `totalPids`, by default what `MemoryMax=` and `TasksMax=` of the unit leave beside the remote. Each jail counts by what its engine asks for, so a machine of 2 CPUs and 8 GB runs two engines of 2 GiB at once under the NixOS module, which gives the unit 75 % of the memory, and three in a unit with all of it, where it ran one. The start's line of the log says how many jails of each engine fit (`fit`), and `status` how many processes are promised. A `tasksMax` that is small for `limits.jails` is no longer an error: fewer run at once.
