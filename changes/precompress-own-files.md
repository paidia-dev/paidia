---
audience: sites
kind: fix
---

`--precompress` leaves a package's own `x.json.gz` beside `x.json` as it is, no longer written over, and fails for one that is not `x.json` compressed: a server would send it in place of that file. Such a directory cannot be a source for another build, whose error now says why.
