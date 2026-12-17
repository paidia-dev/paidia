---
audience: sites
kind: feature
---

`createModel()` (from `@paidia/core`) makes a playground's model with no language server, storage or share link in the bundle; `use(feature)` adds one, and `Feature` and `FeatureHost` are the (unstable until 1.0.0) interface. `createPlayground()` is unchanged. A share link or a stored program never replaces the code of a read-only playground, and a read-only block (`readonly`, or `editor="none"`) always shows the site's text. The snapshot carries the language, the declared outputs, `readOnly`, `keymap` and the example count a control needs.
