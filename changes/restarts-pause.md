---
audience: languages
kind: fix
---

A worker that fails is restarted at once, and nothing reaches it before its replayed `initialize`; after three faults without two minutes of running in between, the playground stops restarting it and shows the failure, and the reader's next Run starts it again. A message the host drops as malformed is said once in the console per worker and reason.
