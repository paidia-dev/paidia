---
audience: sites
kind: breaking
---

`<paidia-playground>` keeps a form control's members, its content, `playground`, `ready` and five
actions (`run`, `activate`, `stop`, `reset`, `focus`); `ready` now resolves with the model, and the
25 other methods and getters are the model's or its features' (`(await el.ready).feature("marks")`).
Every event and state of the model and its features reaches the element, and every control is a
command (`command="--<name>"`; a site's control with `command: true`). `docs/migrating.md` maps each
member.
