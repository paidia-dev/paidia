---
audience: sites
kind: feature
---

The texts of the elements ship in 27 languages besides English: Afrikaans, Arabic, Chinese (`zh-Hans` and `zh-Hant`), Dutch, French, German, Greek, Hindi, Icelandic, Indonesian, Italian, Japanese, Korean, Latin, Mongolian, Persian, Polish, Portuguese (`pt-BR` and `pt-PT`), Russian, Spanish, Swedish, Thai, Turkish, Ukrainian and Vietnamese, as the module `@paidia/core/locales/<tag>` and the file `locales/<tag>.json` of the package. Each was translated and checked, message by message, by two different agents. A directory `paidia site` (or `lib.mkPlaygrounds`) builds holds them all, so a page whose `lang` is one of them speaks it; a page that bundles the elements registers one with `registerLocale()`. `paidia site --messages <dir>` adds a site's own catalogues, and one of a shipped tag replaces it.
