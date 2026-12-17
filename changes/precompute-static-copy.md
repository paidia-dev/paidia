---
audience: sites
kind: fix
---

`paidia precompute` writes a static copy of each output beside the data, as `@paidia/core/static` does, so a precomputed playground keeps its height when the element mounts. Rebuild a site to get the copies.
