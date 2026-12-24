---
audience: operators
kind: fix
---

A page whose session a stop of the service ends is told so (4512 `draining`), where it read that its engine had ended (4500): the unit has `KillMode=mixed`. Set it in a unit of your own too. A place is free, and a `drain` over, once the engine is gone and its session is in the log.
