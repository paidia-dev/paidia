---
audience: languages
kind: fix
---

A completion that a server sends as a snippet inserts the text that LSP 3.17's grammar gives it: escaped characters (`\$1`), a placeholder inside another, a choice with an escaped comma and variables are read. A server need not send snippets: the host says it takes none.
