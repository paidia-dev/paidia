---
audience: languages
kind: fix
---

`paidia worker exec` starts each run in a new, empty directory and removes it afterwards, and runs go side by side. What a program puts elsewhere under `/work` or `/tmp` lasts as long as the reader's session: the session is the wall between readers, not the run. It shows each write as it comes: the last line before a program hangs is there, and a slow program that prints much is no longer stopped.
