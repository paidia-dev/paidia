---
audience: sites
kind: fix
---

A program's text shows no remains of a terminal's escape sequences: every form of ECMA-48 is taken out, as `tput sgr0` or a
change of the cursor writes them, and `4:3`, a wavy underline, is an underline.
