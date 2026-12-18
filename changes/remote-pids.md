---
audience: operators
kind: feature
---

A jail's processes and threads are a limit of the limits file and the NixOS option: `pids` in `caps`, `defaults` and `floors`, 8 to 2^22, default and cap 128. An engine that states more than `caps.pids` is refused with 4507 `processes`; raise the cap to serve it. The default `jails` is lowered to what `TasksMax=` holds at `caps.pids` each, and the NixOS option `tasksMax` grows with `limits.jails` (`docs/remote.md`, "Limits").
