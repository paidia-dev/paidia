---
audience: sites
kind: breaking
---

Each word of a playground's snapshot means one thing. `snapshot.phase` is gone, since `snapshot.state` says it; `state.progress` is `state.download`; `state.variant` is `state.runtime` and `state.fallback`; `state.editor` is `state.editorReady`, true or false. See `docs/migrating.md`.
