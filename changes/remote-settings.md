---
audience: operators
kind: breaking
---

The settings of a remote are one JSON file, described once: `paidia-remote --config <file>` runs it, `--check-config` checks it, the command's options are the same settings, and the NixOS module takes them as `services.paidia-remote.instances.<name>.settings` and checks them when it builds. The check refuses what the text alone shows to be wrong, tickets behind a proxy without `publicUrl` among it. `listen` takes an IP address or `localhost`, no other name. Each limit has its unit in its name (`queueSeconds`, `busySeconds`), and those an operator has no reason to change are gone. See [`docs/migrating.md`](docs/migrating.md).
