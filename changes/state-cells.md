---
audience: languages
kind: feature
---

A program's state can be drawn as memory cells: registers as boxes, a vector register or an array as a row of boxes that touch, and the stack as places on each other. Declare a part of the output with `view: "cells"`; it works for a state alone and for the steps of a trace. Seven optional members make the drawing say more: what a cell holds (`count`, `size`, `flags`), where it points (`to`), and what is not used yet (`docs/guide.md`, "The steps of a run"). An older page leaves the part out and draws the list as before.
