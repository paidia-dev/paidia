---
audience: sites
kind: feature
---

A site changes a label by saying only that one. `configure({ messages: { de: { run: "Los" } } })`, `registerLocale()` and `paidia site --messages <dir>` lay your texts over the shipped translation, key by key and whichever comes first, where they used to replace it and leave every other label in English. Words for a language reach its regions: those for `pt` hold on a page in `pt-BR`. The console names a key that does not exist. See [Your own labels](docs/styling.md#your-own-labels).
