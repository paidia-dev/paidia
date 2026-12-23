---
audience: sites
kind: fix
---

The default look of a table, diagnostics, an SVG, an image, linked parts and the session chip comes with its view, not with the first paint. `element/playground.css` of a built directory no longer holds these rules; it still has the colours of `highlight()`'s HTML. Your own rules and tokens win as before.
