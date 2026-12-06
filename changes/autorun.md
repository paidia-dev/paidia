---
audience: sites
kind: feature
---

A playground marked `autorun` (the attribute, the fence flag, `data-pg-autorun`, or `defaults.autorun`) runs its own text when it comes near the viewport, one at a time, in the browser, never from a link, a stored edit or a later write. `sandbox.autorun: "off"` (build flag `--autorun off`) refuses every mark. `sandbox: { autorun: false }` is now a `TypeError`.
