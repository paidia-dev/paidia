---
audience: sites
kind: feature
---

`paidia site --compact` (Nix: `compact = true`) stores the languages' files compressed, and the page unpacks them. Sixty languages take 350 MB in place of 940 MB. Use it where a host limits the size of a site, such as GitHub Pages with 1 GB, or compresses nothing, such as an object store ([docs/hosts.md](docs/hosts.md#the-size-of-a-site)).
