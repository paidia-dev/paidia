---
audience: sites
kind: breaking
---

`defineControl()` checks the whole definition where it is called and throws a `TypeError` that names
the wrong member: a missing `state`, a `press` or `view` that is no function, a `key` that is not one
stroke in CodeMirror's notation, that another control has or that is Enter with Ctrl or Meta (the
reader's chord to run), a `command` other than `true`, or a member a control does not have. A site's
control no longer names the reader's act: `control()` drops `act` from its state, so
`<paidia-control>` draws no `data-pg-act` for it. See `docs/migrating.md`.
