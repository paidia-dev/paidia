---
audience: languages
kind: fix
---

A message whose `id` is a number beyond 2^53 − 1 is dropped as no JSON-RPC message. Such an id
was rounded when read, so its answer named another request. Use a string or a smaller number.
