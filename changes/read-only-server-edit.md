---
audience: sites
kind: fix
---

A language server can no longer change the code of a read-only playground by sending an edit of its own
(`workspace/applyEdit`): the edit is refused.
