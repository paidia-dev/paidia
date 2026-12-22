---
audience: sites
kind: fix
---

A press of Run, or of another button of the toolbar, with the mouse or with Space counts even if the page moves or the button changes before the release: when the output of the playground above arrives, or another playground starts the engine they share. Before, such a press was sometimes lost (seen in WebKit). The same holds for your own button in a `<paidia-control>`. Sliding off the button still presses nothing. A finger's tap still goes to what is under the finger when it lifts.
