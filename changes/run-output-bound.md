---
audience: sites
kind: feature
---

A run that prints without end no longer fills the page. Past 20,000 items, 524,288 lines or 32 Mi
characters the run is stopped: what it printed stays, its output says "Stopped: the output was too long.", and the
next Run works. The output's status is `failed`, its error's code the new `output-too-long`, which a
run with more than 16 MiB of output waiting also has now (it was `protocol`).
