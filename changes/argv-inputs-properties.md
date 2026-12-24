---
audience: sites
kind: feature
---

`argv` and `inputs` of `<paidia-playground>` are properties too (`element.argv = "--fast"`), and a change of one keeps the playground: its outputs, the editor's history and what the reader typed in the fields stay, and the next run sends the new value. `inputs` is `true` for the attribute alone, `false` for none, else its words, and an empty text set to it is none, as with HTML's `hidden`; each wrapper's `inputs` prop takes `true`, `false` or the words (`<Playground inputs />`).
