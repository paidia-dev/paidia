---
audience: everyone
kind: breaking
---

A number property of the elements (`followDelay`, `runTimeout`) set to anything but a finite number throws a `TypeError` naming it, as other properties do; before, a string was written to the attribute. An empty or blank number attribute (`follow-delay=""`) is absent, no longer 0.
