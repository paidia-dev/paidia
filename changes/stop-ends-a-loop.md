---
audience: sites
kind: fix
---

Stop ends a run at once, also one that computes without a pause, and so do `run.cancel()` and the
`signal` given to `run()`: if its worker does not end within a second it is restarted, and the
runs of other playgrounds that waited for it still give their output (D180). A run that was under way
then fails with the new error code `engine-restarted` and the new text `engineRestarted`; the `timedOut`
texts no longer say that the engine was restarted. An output that follows the code does not start again
by itself on the text it was stopped on, or whose run passed its time limit or printed too much. Where
Run makes several outputs, a screen reader no longer hears "Finished." after Stop.
