---
audience: sites
kind: feature
---

Every word of the controls and messages comes from a message catalogue. A playground speaks its own `lang`, an ancestor's or the page's (never the browser's); `registerLocale()` from `@paidia/core/i18n` adds a language, `el.messages` overrides texts for one element, and `paidia site --messages <dir>` ships catalogues with a built directory. English is built in.
