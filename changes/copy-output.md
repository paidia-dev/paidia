---
audience: sites
kind: feature
---

`<paidia-control name="copy" output="…">` copies that output's text, and is disabled while it has none. A Copy press says "Copied" for about 2 s, in the button and once in the playground's live region. A site's control can do the same: its press returns `{ said: <key> }`, and `acknowledgement(pg)` and `onAcknowledgement()` of `@paidia/core/controls` let its own view say it.
