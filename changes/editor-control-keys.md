---
audience: sites
kind: breaking
---

A control's key (`defineControl({ key })`) presses it in the editor on the `plain`, `basic` and `full` rungs, with the key press as its event, and any Enter with Ctrl or Meta runs on every rung. `defineControl` refuses a key that types or moves (a letter, Shift with a letter, Enter, Tab, Escape: no Ctrl, Alt or Meta, and not F1 to F24) with a `TypeError`. An editor of the site's own (`attach(host, { editor })`) gets `onKey(event)` in place of `onRun`: it calls it with each `keydown` and prevents the key's default when it returns `true` (`docs/migrating.md`).
