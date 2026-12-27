---
audience: sites
kind: feature
---

A generator without a Markdown plugin gets the full meaning of a fence: `paidia pages` makes the playgrounds of a built site from the words the generator left in its HTML, with their ids, marks and coloured code, and puts `setup`, `tests`, `stdin`, `hint`, `solution` and `expected` fences into them, so a `solution` is no longer a code block that every reader sees. mdBook works as it is, Hugo with a render hook of ten lines ([docs/generators.md](docs/generators.md#with-a-fences-words)).
