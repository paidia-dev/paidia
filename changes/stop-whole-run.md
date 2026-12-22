---
audience: sites
kind: fix
---

Stop, and `cancel()`, end the whole run. Before, they ended the output in progress, and the run went on with its next one. `cancel(output)` also skips an output the run has not come to yet.
