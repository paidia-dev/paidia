---
audience: sites
kind: fix
---

Workers that crash or hang a while after each restart now stop after the third time, with the
reason, instead of restarting without end: the count clears only once they ran two minutes. A
watchdog's restart (an editor request unanswered for 60 s, an output that ignores its cancel)
counts too. The next run starts them again.
