---
audience: sites
kind: fix
---

A program that prints without end is stopped by the bound on a run's output in Firefox and WebKit too when its worker sends a message for each line; before, only the time limit ended it. The model fires one `playground-items` event for all the items that arrive together, no longer one for each message of the worker.
