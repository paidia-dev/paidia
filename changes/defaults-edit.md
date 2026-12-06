---
audience: sites
kind: feature
---

`configure({ defaults: { editor } })` sets the editor rung of playgrounds with no `editor`
attribute. A playground model has `edit({ editor? })` and `readOnly`: the Edit control and your
own button make read-only code editable, loading the editor only then.
