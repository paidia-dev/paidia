---
audience: operators
kind: feature
---

`paidia verify <site-dir> --base <base> --remote <url>` asks a remote what it serves: it fails for each package that only a remote runs and whose build the remote lacks, warns where a browser variant takes over, and fails for a page whose policy does not let it reach the remote. `paidia site --connect <origin>` (`paidia.connect` in the flake module) lists the remote's address in `headers.json` for the pages' `connect-src`. See `docs/remote.md`, "Running it well".
