---
audience: languages
kind: fix
---

A worker that fails at each start is no longer restarted without pause: after three failures within ten seconds the playground stops restarting it and shows the failure, and the reader's next Run starts it again. A single failure still restarts it at once, nothing reaches a restarted worker before its replayed `initialize`, and a message the host drops as malformed is said once in the console per worker and reason.
