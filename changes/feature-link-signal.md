---
audience: sites
kind: breaking
---

A feature's `link()` takes the methods alone, and `Link.notify` is gone: pass a `signal` to `request()` and abort it to cancel a query. A query about another document than the playground's is a `TypeError`.
