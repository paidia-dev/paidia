---
audience: sites
kind: breaking
---

The npm packages need Node.js 22.18 or later (was 22.12): the `paidia` and `paidia-test-server`
commands check `import.meta.main`, which Node.js has from 22.18. `@paidia/remote` still needs 24.
A package of the framework that imports a sibling's subpath outside the semver guarantee
(`@paidia/protocol/internal`, `@paidia/core/fences`) depends on that sibling's exact version:
install the packages of one release together.
