---
paths:
  - "packages/view/**"
  - "packages/element/**"
  - "packages/core/{controls,editor,features}/**"
  - "packages/data/messages*.ts"
  - "locales/**"
  - "biome-plugins/**"
---

# Views and the words in them

- **Views are plain DOM** (`packages/view`, `docs/decisions/D118.md`). Build nodes with `h()` and `s()`
  of `dom.ts`, never markup; set an attribute or text only through `set()` and `setText()`
  (a value is written only when it differs); keep a list of nodes with `keyedList()` and a
  text that grows in blocks with `blocksIn()`; subscribe to the model's `select()` slices. A view that a
  site may replace takes the host-mount shape `view(host, x, ctx) -> { update, destroy }`. No
  `style` attribute (the CSP) and no framework import (Biome fails it).
- **No literal text in the view** (`packages/element`, `packages/view`): every word a reader or
  a screen reader meets is a key of `Messages` (`packages/data/messages.ts`, with a note for
  translators) said through the translator: `t("run")`. Biome plugins (`biome-plugins/`) fail a
  literal text where the view writes one (`setText`, `textContent`, a child of `h()`, `aria-label`,
  `title`, `placeholder`, `alt`) and a key built from strings. A new key goes in `Messages` and
  `english`, which is frozen; then print the files made from it (`.claude/rules/printed.md`;
  `docs/decisions/D81.md`, `D136.md`).
- **A new or changed key is translated in each `locales/<tag>.json`,** by one agent and then checked by another, from
  the English text and its note alone (`docs/decisions/D103.md`). `tests packages/core/locales-gen.test.ts` fails while a
  catalogue lacks one. Nobody edits `locales/en*`: they are printed.
