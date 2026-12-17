---
audience: languages
kind: feature
---

The subpaths that are tools for a package's own tests or that the framework's own packages import (`@paidia/core/conformance`, `/testing/node`, `/fences`, `@paidia/protocol/internal`, `@paidia/remote/testing`) are outside the semver guarantee: their names are held, their members may change in a minor release (`docs/building.md`).
