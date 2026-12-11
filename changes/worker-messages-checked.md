---
audience: languages
kind: breaking
---

The page checks every message of a worker against the method's schema before it uses it. An answer to `initialize`, `playground/produce`, `playground/action` or `playground/reset` that does not fit now fails the request with the reason; a run with another `status` than `ok` and `error` was shown before. A message before the worker's answer to `initialize`, or of a role the worker does not serve, is not used. A cancelled run shows nothing more, and a worker that goes on past the run's limit is restarted. `docs/protocol.md` §4.5 lists what is refused and what is dropped.
