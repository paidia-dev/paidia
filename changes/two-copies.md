---
audience: sites
kind: breaking
---
A page holds one copy of Paidia. A second one (a script tag and a bundle that both bring it) does not start: its `configure()` and its playgrounds fail with `PlaygroundError`, code `two-copies`, which names both copies. Elements that another copy defined first are left as they are, and the console says so once.
