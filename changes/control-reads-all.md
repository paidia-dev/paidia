---
audience: sites
kind: feature
---

A control's `state` and `press` get the playground's whole snapshot, with what the view knows over it: a site's control reads its own feature's keys (`snapshot.ext`) and what the page's tests came to (`snapshot.checks`), and the toolbar draws it again when it says something else. The type `ControlLanguage` is gone: `language` is the whole `LanguageInfo`.
