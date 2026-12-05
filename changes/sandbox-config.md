---
audience: sites
kind: breaking
---

The page's sandbox settings live under `configure({ sandbox })`, validated at the call, frozen when the first engine starts, and read from nothing else. This wave accepts the default and `consent`; `?pg-lsp=session` no longer chooses the language-server client, so call `configure({ lsp: "session" })`.
