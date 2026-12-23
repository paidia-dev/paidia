---
audience: operators
kind: feature
---

Each jail gets a Landlock ruleset where the kernel has it: read and execute only under what it mounts, writes only in `/work` and `/tmp`, devices in `/dev`, no network, and no signals or abstract sockets outside the jail. The jail now needs the launcher, as it needs the seccomp filter: the Nix package and the NixOS module bring it; elsewhere build `packages/remote/jail/landlock-exec.c` and pass `--landlock <file>` to `paidia-remote` (or set `PAIDIA_LANDLOCK`). On a kernel without Landlock the remote logs a warning at start and runs as before.
