---
audience: operators
kind: fix
---

When all places for connections without a session are taken, the remote closes the one that has waited longest without a hello, not the reader who comes next. Connections that said nothing could keep every reader out.
