---
audience: operators
kind: feature
---

Where AppArmor keeps the remote from starting a jail, as on Ubuntu 24.04 and later, the error at the start names AppArmor's rule and the command that lifts it. Before, it gave only bubblewrap's own words, such as `setting up uid map: Permission denied` ([docs/remote.md](docs/remote.md#what-the-machine-needs)).
