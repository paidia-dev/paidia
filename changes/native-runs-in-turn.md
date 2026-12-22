---
audience: languages
kind: fix
---

`paidia worker exec` begins a run when the one before has ended. Before, two runs at the same time shared one saved document, and one of them could compile and run the other's code.
