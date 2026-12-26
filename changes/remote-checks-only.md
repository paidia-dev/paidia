---
audience: sites
kind: fix
---

A language that only checks code can be used with its server on your remote (`configure({ remotes })`): a press of Activate asks the reader, below the code, whether to send it there. The press did nothing before.

Where your remote runs the code too, a press of Step now asks about checking the code, and the question's button does the step. It said "Send and run" before, and did nothing but agree. A question of your own finds this in `state.remote.check`.
