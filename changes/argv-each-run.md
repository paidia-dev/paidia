---
audience: sites
kind: fix
---

A playground's `argv` reaches each run as it is when the run starts: `update({ argv })` changes
what the next run gets. Before, the first value stayed.
