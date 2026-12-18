---
audience: languages
kind: feature
---

A manifest's `license`, and the one an `index.json` entry copies from it, may be up to 1024 characters (`MAX_LICENSE_LENGTH` of `@paidia/protocol`), where it was 200 (and unbounded in the index): a package that bundles many libraries can state its full SPDX expression rather than a `LicenseRef-`.
