---
audience: sites
kind: feature
---

A fenced block can carry marked lines and words (`{2} ins={3} "name"`), and `@paidia/core/remark`, `/rehype` and `/markdown-it` turn `playground` fences into playgrounds with one notation (`docs/fences.md`); `/vite` serves and copies the built directory, `@paidia/core/static` renders a playground and its outputs as HTML on any server, and `@paidia/astro/Playground.astro` does it in an Astro page. A fence's `label` is now trimmed. Only a closed list reaches the element, each value cleaned: `id`, `title`, `depends-on`, `argv`, `label`, `tabs`, `editor`, `inputs`, the marks, and the flags `readonly`, `autorun`, `diff`, `bands` and `precompute`; a plugin's `allow` adds `toolbar`, `keymap`, `live`, `start`, `disable` and `session`.
