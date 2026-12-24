---
audience: sites
kind: breaking
---

An editor of your own (`attach(host, { editor })`) needs fewer members: `setKeymap` and `setPrefix` are optional, `setTranslator` is gone. `onLocalChange` and `onChange` take one object each. [docs/model.md](docs/model.md#an-editor-of-your-own) shows a whole editor, and [docs/migrating.md](docs/migrating.md) the changes.
