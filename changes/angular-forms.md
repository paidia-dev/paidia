---
audience: sites
kind: feature
---

`@paidia/angular` has a standalone component per element with signal inputs and outputs, `[(value)]` and `[formField]` of a signal form, no zone.js and no `ControlValueAccessor`, and `playgroundSignal` (a signal over the model); it needs `@angular/core` 19 or later, and `@angular/forms` 21.1 or later only for `[formField]`. `@paidia/preact/signals` gives Preact signals over the model.
