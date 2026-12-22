---
audience: sites
kind: fix
---

`paidia verify` reads the two headers that isolate a page whole. It fails a page with a playground that is sent `Cross-Origin-Embedder-Policy` without being isolated, an isolated page in a directory with no frame for threads, and a framed embed's page sent that header: playgrounds do not run there ([docs/hosts.md](docs/hosts.md#threads)).
