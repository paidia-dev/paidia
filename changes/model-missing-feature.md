---
audience: sites
kind: breaking
---

A model of `createModel()` whose option needs a feature that you did not install (`dependsOn` without `cellsFeature`) rejects its first `run()`, `activate()` or `attach()` with a `TypeError` that names both. Before, it ran without the option. Install the feature with `use()`.
