---
audience: sites
kind: feature
---

A program of your own site may draw on a canvas for as long as it runs, and read the keys and the pointer
while its picture has the focus: an animation, a sort shown step by step, a small game. Turn it on with
`configure({ sandbox: { canvas: "on" } })` and `paidia site --canvas on` (`docs/sandbox.md`, "Canvas"). It is
off by default, and never on for code from elsewhere, which shows its first picture. A Pause button above
the picture holds it still, and it starts paused for a reader who asks for reduced motion.
