---
audience: languages
kind: fix
---

`remote.startMs` in a manifest is at most 600,000 (ten minutes). A larger number was taken by the browser
as no time at all.
