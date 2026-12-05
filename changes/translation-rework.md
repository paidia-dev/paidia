---
audience: sites
kind: breaking
---

A catalogue is found by CLDR's rules: `zh-TW` reads `zh-Hant`, `es-MX` reads `es-419`, `pt-AO` reads `pt-PT`, `no` reads `nb`. When the texts' language is not the page's (a `lang` prop, or English because no catalogue speaks the language), the view says its own `lang` and `dir`. Every `Intl` formatter takes the texts' tag. The editor's own phrases (CodeMirror's) and the words a renderer frame shows are translated, and a language switch reaches the editor. A catalogue may carry `@name` and `@dir`. The translator's files are generated: `locales/en.json`, `en.notes.json` (notes, limits, placeholders), `en.po`; `checkCatalogue()` checks more (markup, length, plural categories) and `catalogueWarnings()` reports what is missing or untranslated. See `docs/migrating.md` for the renamed or removed names. The catalogues in `locales/` are `MIT OR Apache-2.0` and may be reused. The editor data printed from the element description (`custom-elements.json`, `html-custom-data.json`, `web-types.json`) is `MIT OR Apache-2.0` as well.
