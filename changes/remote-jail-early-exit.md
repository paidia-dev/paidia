---
audience: operators
kind: fix
---

A bubblewrap jail that ends during its own start (a worker that exits at once, or bubblewrap or
`prlimit` refusing to start) is now seen to end: its session closes and its cgroup is removed.
Before, the session could hang open, so a drain never finished, and the cgroup stayed behind. A
start that fails after the jail's shell runs now also ends that shell and removes the cgroup.
