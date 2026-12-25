---
audience: sites
kind: fix
---

A playground that starts by itself keeps Stop, whatever a fence's `toolbar` says: `none` shows Stop alone. With
`configure({ defaults: { autorun: true } })` an element's `toolbar` attribute gets Stop too, unless the playground says
`autorun` itself.
