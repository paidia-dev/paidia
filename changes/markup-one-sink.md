---
audience: sites
kind: fix
---

A language server's Markdown (hover, completion and signature help) goes through one sanitiser
that returns nodes: tables now show, and an element it does not know keeps its text in a `span`
or `div` instead of being unwrapped into its parent.
