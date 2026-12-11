---
audience: sites
kind: fix
---

A `signal` given to `run()` no longer keeps something of every run it was given to. A page that
passes one long-lived `AbortSignal` to many runs does not grow, and aborting the signal ends only
the run under way.
