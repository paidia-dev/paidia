---
audience: sites
kind: fix
---

A playground removed and put back within one task keeps its view, also when promises resolve in between (a framework's commit): the teardown waits for the end of the task, not the next microtask. The documented guarantees for a page that produces HTML now name the light-DOM writes of `<paidia-control>` and of a site's item views.
