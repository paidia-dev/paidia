---
audience: languages
kind: fix
---

`paidia check <dir> --update <examples-dir>` exits with 0 when the first example is new or prints something new. It wrote the files, but failed at the check of the outputs alone.
