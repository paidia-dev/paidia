---
audience: languages
kind: breaking
---

`serve()` of `@paidia/worker` checks a request's parameters by the method's schema before your handler: one that does not fit is answered `InvalidParams` (-32602), naming the member, and such a notification is dropped.
