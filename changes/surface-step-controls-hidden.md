---
audience: everyone
kind: fix
---

Step back, Step and Step to cursor are not there once the package has loaded and declares no steps, as Format is without a language server; before, they stayed and did nothing. The manifest says whether the package steps (`LanguageInfo.steps`, `ControlSnapshot.steps`), so no control comes late.
