---
audience: operators
kind: breaking
---
The remote is `services.paidia-remote` (its units `paidia-remote.service` and `paidia-remote-<name>.service`), the program `paidia-remote` from `@paidia/remote`, and it reads `PAIDIA_SECCOMP` and `PAIDIA_BWRAP`. The wire's subprotocol is `paidia-remote.1` (and `.2`): update the remote and the site's pages together. The migration guide has the sed lines from the former names.
