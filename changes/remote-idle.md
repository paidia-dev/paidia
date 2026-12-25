---
audience: operators
kind: fix
---

A page that is left open no longer takes a new session each time the last one ended for `idleSeconds` or `wallSeconds`, and
no longer says that the language failed. Its engine starts again when the reader comes back.
