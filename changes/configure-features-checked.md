---
audience: sites
kind: breaking
---

`configure({ features })` and `configure({ editorExtensions })` check their value at the call. A
feature with no dot in its id, with no `when` or `load` function, or with other functions under an id
registered already throws a `TypeError`; it was a console error, and the page went on without the
feature. The same functions under the same id are a repeat.
