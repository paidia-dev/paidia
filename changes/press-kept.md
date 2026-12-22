---
audience: sites
kind: fix
---

A press of Run, or of another button of the toolbar, counts even if the page moves or the button changes before the pointer comes up: when the output of the playground above arrives, or another playground starts the engine they share. Before, such a press was sometimes lost (seen in WebKit). Sliding off the button still presses nothing.
