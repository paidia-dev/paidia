---
audience: sites
kind: fix
---

After the engine restarted, `state.server` is `"ready"` again with it. It stayed `"starting"` for
good, so `capabilities` named nothing, and hover, completion and the other queries answered
nothing. A playground that uses no language server no longer says `"starting"` after a restart.
