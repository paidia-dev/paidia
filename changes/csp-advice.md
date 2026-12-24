---
audience: sites
kind: feature
---

When your page's Content-Security-Policy refuses a sandbox frame, a file or a remote, the error says which
source to add to which directive (`add 'self' to its frame-src`), in every browser and at once. The console also
says which languages there are when one is not, and on localhost that a source without `integrity` will not work on
another host.
