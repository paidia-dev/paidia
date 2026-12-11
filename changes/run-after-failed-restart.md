---
audience: sites
kind: fix
---

When an engine stopped and could not start again, the next Run or `activate()` starts it again, or
says at once why it cannot. It used to wait a minute and then time out.

An engine that is stopped while it starts stays stopped: the start used to go on, and the engine came
up again. A run that is cancelled while the workers start or restart ends at once.
