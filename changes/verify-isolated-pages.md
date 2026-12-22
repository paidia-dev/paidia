---
audience: sites
kind: fix
---

`paidia verify` reads the two headers that isolate a page whole. It fails a page whose code cannot run: one sent `Cross-Origin-Embedder-Policy` without being isolated, an isolated page in a directory with no frame for threads, and a framed embed's page sent that header. It warns where a remote may run every language the page names or the page holds only items ([docs/hosts.md](docs/hosts.md#threads)). `Cross-Origin-Embedder-Policy: unsafe-none` on a frame no longer fails.
