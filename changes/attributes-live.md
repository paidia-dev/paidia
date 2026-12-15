---
audience: sites
kind: fix
---

Every attribute of `<paidia-playground>` acts when it changes: a change of `argv`, `inputs`, `autorun`, `attach` or `diff` makes a new playground with the code as it is, and removing `label`, `share`, `run-timeout`, `start` or `keymap` brings back the default. A later change of the `markers` attribute replaces markers set as a property for good. `<paidia-output>` draws its pane again when `chrome` or `controls` changes (removing `controls` removes the toolbar), and fires `playground-bind` only when its playground changes.
