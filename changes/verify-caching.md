---
audience: sites
kind: fix
---

`paidia verify` fails a playgrounds file whose `Cache-Control` says otherwise than the build's, in the header file and with `--online`: one kept for a year that must be asked for again, or one that is never kept though its name holds its hash. Two `Cache-Control` headers for one file are read as one list, so a second one from a proxy or from a rule for the whole site is found. Take off what adds it (`docs/hosts.md`, "What `verify` checks").
