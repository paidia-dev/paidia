---
audience: sites
kind: fix
---

Run after Stop of an endless loop starts up to 0.75 s sooner: a worker that does not end the stopped run is restarted 250 ms after Stop once the reader, or the page with `run()`, asks for another run, not after a whole second.
