---
audience: languages
kind: breaking
---

A manifest's `editor.brackets` holds brackets alone: what closes itself goes in the new `editor.quotes` (without it,
`"`). The new `editor.indentAfter` lists the texts after which a line is indented. `editor.module`, which nothing
loaded, is gone ([docs/migrating.md](docs/migrating.md)).
