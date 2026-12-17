---
audience: sites
kind: feature
---

`isReaderPress(event)` of `@paidia/core/controls` says whether an event is the reader's press, by
the rule the kernel applies to a run without the use-once rule or the act a run needs: trusted, of
this page, seen as it was dispatched, younger than 5 s, and a click, Enter, Space on a control,
Mod+Enter or a `command` from a real click. A
site's control that acts on the page alone (copy a link, open a dialog) asks it, as Copy and
Download do; a script's `click()` or a forged object is never a press.
