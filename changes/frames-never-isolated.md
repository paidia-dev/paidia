---
audience: sites
kind: breaking
---

The rendered headers take your site's `Cross-Origin-Embedder-Policy` and `Document-Isolation-Policy` off the sandbox frames, so no program shares memory but in a build that needs threads. If your site sends `Cross-Origin-Opener-Policy` and `Cross-Origin-Embedder-Policy` on every path, its ordinary playgrounds stop running: send them only on the pages that need threads ([docs/hosts.md](docs/hosts.md#threads)), and render your host's header file again.
