---
audience: sites
kind: fix
---

A playground reads its options, and the changes `update()` takes, by their own keys, once: a key another script put on `Object.prototype` is neither. A site feature whose `when()` throws is said once in the console and not asked again. The API a built-in feature gives (`feature(name)`) is frozen.
