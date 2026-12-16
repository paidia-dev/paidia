---
audience: sites
kind: fix
---

Foreign code the reader edited, from a share link or another user's entry, is stored as foreign and read back as foreign, so the site's `run()` stays refused after a reload; the reader's Run still runs it. An entry that does not say it is the reader's is read as foreign from every backend: one saved by an earlier version loads as foreign and stays foreign through the reader's edits, and the site's `run()` of it waits for the reader's first Run, or `reset()`.
