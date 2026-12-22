---
audience: languages
kind: feature
---

`assemble` (and `mkLanguage`) takes a file of a variant as `{ "path": …, "lazy": true }` beside a
plain path, so a package can mark a file its worker reads only on demand; the path may hold a `*`. The mark is
for hosts to come: this version still fetches such a file at start.
