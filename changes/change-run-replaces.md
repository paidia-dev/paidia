---
audience: languages
kind: fix
---

An output that streams items on `change` shows them in place of the last run's, and the items of its
answer after them, as on any trigger. Before, they came after the old ones until the answer replaced
both, so a worker had to send its items twice: send each once. An output that began with a stored or
precomputed result has working buttons once such a run has replaced it.
