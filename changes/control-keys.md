---
audience: sites
kind: feature
---

A control says the key that presses it, in CodeMirror's notation: `defineControl({ key: "Mod-Shift-k", … })`.
`@paidia/core/controls` gives `keyOf(name)`, `keyed()` (every control with a key, built-in or yours) and
`onKeyed(listener)`, which hears a control with a key defined later. Run's key is `Mod-Enter`. A
key whose name no browser gives (`Mod-ENTER`, `Mod-Return`) is refused with a `TypeError`. A control's button says its key in `aria-keyshortcuts`: Run's says `Control+Enter`, or `Meta+Enter` on a Mac.
