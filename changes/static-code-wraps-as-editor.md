---
audience: sites
kind: fix
---

A playground's code no longer shrinks when its editor arrives. Between mounting and the editor's
arrival the element draws the code itself, and it wrapped long lines on every rung; now it wraps
them only on `editor="none"` and `editor="plain"`, as the editor that follows does. A page that
links `playground.css` beside `static.css` now gets the build's static code as static.css draws it
(before, it lost its padding, font and line height). The snapshot and the model have `editorRung`,
the rung a view draws for.
