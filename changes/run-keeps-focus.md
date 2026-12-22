---
audience: sites
kind: breaking
---

During a run the Run button is `aria-disabled`, not `disabled`, so it keeps the focus. A rule for
`::part(run):disabled` becomes one for `paidia-playground:state(running)::part(run)`
([`docs/migrating.md`](docs/migrating.md)).
