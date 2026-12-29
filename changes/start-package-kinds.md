---
audience: languages
kind: feature
---

`startPackage(dir, { kinds: ["text/plain", "text/x-ansi"] })` runs a package as on an older page, one that can show only those kinds of items. A run then rejects once it gives an item of another kind that has no `text`, since such a page refuses it ([docs/guide.md](docs/guide.md#a-languages-own-checks)).
