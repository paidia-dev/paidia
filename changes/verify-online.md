---
audience: sites
kind: feature
---

`paidia verify <site-dir> --base <base> --online <origin>` (`verifySite({ online })`) runs its checks on what the live site answers instead of on the header file. It finds a header that a CDN or proxy dropped, doubled or added, and a frame document or `index.json` that is not the one you built ([the live site](docs/hosts.md#the-live-site)).
