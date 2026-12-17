---
audience: sites
kind: breaking
---

The page's sandbox settings live under `configure({ sandbox })`, validated at the call, frozen when the first engine starts, and read from nothing else. No setting is read from the URL (`?pg-lsp=session` is gone), and the language-server session is the only client.
