---
audience: languages
kind: feature
---

A table of symbols (`editor.abbreviations`) can now serve the keys of an array language. It may have the space alone as a name, `{ " ": "‿" }`, and a symbol may say what it is called, `{ "r": { "symbol": "↑", "title": "Take, Prefixes" } }`: the list shows that, and Ctrl+Space after `take` finds the symbol. An older version refuses such a table as a whole, so a package with one needs this version ([docs/guide.md](docs/guide.md#symbols-by-name)).
