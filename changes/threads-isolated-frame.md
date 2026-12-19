---
audience: sites
kind: feature
---

A package's build that needs threads now runs in Chromium, in a sandbox frame of its own that the rendered headers isolate; other browsers run the package's next build, unless your site isolates the whole page ([docs/hosts.md](docs/hosts.md#threads)). Render your host's header file again after adding such a package. `configure({ sandbox: { threads: "off" } })` with `paidia site --threads off` turns it off.
