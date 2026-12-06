---
audience: sites
kind: fix
---

An empty `<paidia-output>` or `<paidia-items>` inside a clipping box (`overflow: hidden`) at a fractional offset now loads when it comes near in WebKit, which reported no intersection for a box with no area.
