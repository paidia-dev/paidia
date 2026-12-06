---
audience: sites
kind: breaking
---

The page's sandbox settings live under `configure({ sandbox })`, validated at the call, frozen when the first engine starts, and read from nothing else. This wave accepts the default and `consent`; `?pg-lsp=session` chose a language-server client for a visit and is gone: no setting is read from the URL, and the language-server session is the only client.
