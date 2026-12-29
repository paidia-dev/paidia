---
audience: sites
kind: fix
---

With `session` and `depends-on`, a run first runs the cells that it builds on. Stop, `runTimeoutMs`, Reset and taking the playground off the page now end such a cell's run too. Before, they had no effect until that cell was done. Runs that wait for the same cell share one run of it, which ends with the last of them. When the reader stops the cell itself, these runs end and say so; before, they ran its code all the same.
