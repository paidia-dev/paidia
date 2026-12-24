---
audience: sites
kind: fix
---

A playground made after `configure({ sandbox })` became stricter no longer takes over an engine that was opened
under the wider setting: it starts one of its own. The older engine ends with its last playground, and with the
call itself if none is left.
