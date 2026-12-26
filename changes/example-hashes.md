---
audience: sites
kind: fix
---

The examples of a package and their input are checked against hashes in its manifest, as its other files are: a changed one is refused, and so is one without a hash in a directory pinned with `integrity`. `paidia package` writes the hashes; build a package again before you pin it.
