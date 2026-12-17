---
audience: sites
kind: feature
---

A page downloads the engine's code (about 13 kB) only when a playground first starts (Run,
Activate, the editor's server, `autorun`), or when the reader points at or focuses Run, so a page that runs code parses about 9.7 kB less before
then. A site's own control can ask for the same early fetch with `starts: true` in `defineControl()`.
