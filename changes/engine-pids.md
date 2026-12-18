---
audience: languages
kind: feature
---

An engine may state the processes and threads its worker needs: `limits.pids` of its `remote.json` entry (`remote.limits` of `lib.mkLanguage`), 8 to 2^22. A remote gives the jail that count, or refuses the session with 4507 `processes` when its operator's cap is lower (`docs/protocol.md` §8.2).
