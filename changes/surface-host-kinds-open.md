---
audience: languages
kind: fix
---

A worker on `serve()` keeps every item kind the host lists that it can read, and leaves out a kind of a later version: before, one unknown kind in the list made it none, so a worker stopped sending goals to a newer page.
