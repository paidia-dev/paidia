---
audience: sites
kind: fix
---

A feature of the site's that throws no longer breaks its playground: the error is reported with the feature's
name, the rest goes on, and `dispose()` always lets the engine go. An `install` that throws leaves nothing
behind, a listener that throws keeps no other from hearing, and what a control's press throws is reported.
