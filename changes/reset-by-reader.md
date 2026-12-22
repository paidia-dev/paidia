---
audience: sites
kind: fix
---

A framework's bound value (`v-model`, `bind:value`, `[(value)]`) follows a press of Reset or Undo reset: `playground-change` has `by: "reader"` and `input` fires. `reset()` from a script and a form's reset are still told as the page's own.
