---
audience: languages
kind: fix
---

A manifest whose renderer names a kind under `application/vnd.playground.` is refused: that
namespace is the framework's. Name a kind of your own, `application/vnd.<package>.<name>+json`.
