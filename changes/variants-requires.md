---
audience: languages
kind: feature
---

A variant can name what it needs of the page (`requires: ["threads"]`) and what it does without (`lacks: ["one core"]`), and a worker that runs only on a remote can declare its features (`remote.features`). The first variant whose requirements hold and whose probes pass runs, chosen once at the engine's start; with none, the remote takes the workers or the reader is told the language cannot run here. A host counts a requirement it does not know as unmet; `paidia package` and the conformance kit refuse one. In a browser `threads` holds only where the frame can be isolated (`docs/sandbox.md`, "Threads"), so list a variant without it after the one that needs it, and have the threaded build throw in its first lines where there is no `SharedArrayBuffer` (`docs/protocol.md` §3).
