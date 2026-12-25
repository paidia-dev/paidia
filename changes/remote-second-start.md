---
audience: operators
kind: fix
---

A remote that is started a second time by mistake, with the same `controlSocket`, ends before it touches the sessions of the first. Before, with `--cgroup`, it ended them all. `paidia-remote status` says so while a remote is still starting.
