---
audience: sites
kind: feature
---

A playground that fails tells its reader so in their language, and what they can do: check the connection, or try later.
The technical text is in the console and in `state.error`. A Run whose download failed keeps its size.
`worker-failed` is now only what a package's worker said: a limit is `timeout`, a remote that went away under a run
`remote-failed` or `remote-refused`, a restart `engine-restarted`, a closed engine `cancelled`, an answer that does
not fit its method and an error without a code `protocol`.
