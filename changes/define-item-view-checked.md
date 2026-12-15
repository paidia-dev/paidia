---
audience: sites
kind: breaking
---

`defineItemView()` checks its spec at the call and throws a `TypeError` that names the member: a kind
the framework draws, a name that is not `application/vnd.<package>.<name>+json`, a second view of one
kind, a missing `schema`, a `view` that is no function. It was a console error when the first item
was drawn.
