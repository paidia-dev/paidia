---
audience: sites
kind: feature
---

A playground can build on earlier ones: `depends-on="defs"` (or `depends-on=defs` in a Markdown fence, or `dependsOn` in the model) puts their code before its own in the one document it runs, shows it folded above the code and a "Uses:" link in the toolbar, and marks its outputs stale when they change. `precompute` and the exercises harness (`<cell>.depends-on` files) compose cells the same way.
