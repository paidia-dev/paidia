---
audience: languages
kind: fix
---

The page holds a worker to a rate: 1000 `playground/items` and 100 `playground/progress` a second
for one run, 30 `textDocument/publishDiagnostics` a second for one document. Past it, items wait
and go together, and a run with more than 16 MiB of them waiting fails with its output cut; of
steps and diagnostics the newest is kept for the next second and the rest dropped. Send several
items in one message rather than one per line. A server may have 16 of its own requests waiting at once (4 edits), and an item
or step whose `request` is not the id it was sent is dropped.
