---
audience: sites
kind: fix
---

After Stop of a program that floods the page with messages, the runs that wait behind it are sent again. Before, each could end
with "Stopped: the output was too long.", which was true of the stopped program alone, and the workers could pause as after a crash.
