---
audience: sites
kind: fix
---

With `session` and `depends-on`, a run first runs the cells that it builds on. Stop, `runTimeoutMs`, Reset and taking the playground off the page now end such a cell's run too. Before, they had no effect until that cell was done.
