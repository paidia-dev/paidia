---
audience: sites
kind: feature
---

A control says the key that presses it, in CodeMirror's notation: `defineControl({ key: "Mod-Shift-k", … })`.
Run's key is `Mod-Enter`. A
key whose name no browser gives (`Mod-ENTER`, `Mod-Return`) is refused with a `TypeError`. A control's button says its key in `aria-keyshortcuts`: Run's says `Control+Enter`, or `Meta+Enter` on a Mac.
