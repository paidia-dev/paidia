---
audience: operators
kind: breaking
---

`paidia-remote <engines-dir> --site <dir>` serves a built site and its engines on your own machine, and gives its pages their tickets. It prints the address to open, with a key: only that browser gets tickets, not every account of the machine. It replaces `paidia serve --engines`, which the npm package could not run.
