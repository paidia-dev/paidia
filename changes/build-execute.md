---
audience: sites
kind: feature
---

The build of a site runs the code of its pages on your machine, not in a reader's sandbox: build only pages whose authors you would let run a program there. For others, `execute: false` in the Astro integration and `buildPages()`, or `paidia pages --no-execute`, runs no playground's code ([docs/building.md](docs/building.md)). A language's workers no longer see the build's environment variables.
