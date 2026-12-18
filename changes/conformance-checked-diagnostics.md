---
audience: languages
kind: fix
---

The kit's diagnostics check of a variant that declares `checking` names the host feature and, while the worker says it has ranges left to check, waits for the rest: a server that checks a document in parts and says so is not judged on the empty list of its first part. A worker that sends no `playground/checking`, or declares no `checking`, is judged on its first list, as before.
