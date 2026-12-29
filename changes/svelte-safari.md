---
audience: sites
kind: fix
---

In Safari a playground runs in a Svelte app that the browser draws with no server behind it. Before, only its code stood there, with no Run button and no word on the console. The same held for a `<paidia-playground>` in a template of Solid, or of another framework that copies its templates with `document.importNode()`.
