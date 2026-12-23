---
audience: sites
kind: breaking
---

`follow(output)` of a playground, which a view calls to keep an output current while it shows it, is `showing(output)`, after `live="shown"`. `follow` names one thing: the feature that produces an output where the cursor is, and the manifest's `follow: "cursor"`.
