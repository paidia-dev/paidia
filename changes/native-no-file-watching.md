---
audience: languages
kind: fix
---

A native program on a remote cannot watch files: `inotify` and `fanotify` fail with `EMFILE`, as where the number of watchers is used up. A language server hears of changes from the page.
