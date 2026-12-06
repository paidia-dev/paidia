---
audience: sites
kind: breaking
---

`<paidia-playground>` is a form control: with a `name` it submits its code, and its `code`
property is now `value` (with `defaultValue`, the page's own text). The detail of
`playground-change` is `{ changes, value, by }`. The element also follows a change of the page's
own text, survives being moved in the same task, and fires `input` and `change` for the reader's
edits.
