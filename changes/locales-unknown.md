---
audience: sites
kind: fix
---

A catalogue for a language the browser's `Intl` has no data for (Latin, say) chose its plural texts, formatted its numbers and was checked by the reader's system locale, so an Arabic system asked a Latin catalogue for six plural forms and refused it. Such a language is now formatted as English: English's plural rule and numbers, lists joined with commas, and the translator's `locale` is `en`.
