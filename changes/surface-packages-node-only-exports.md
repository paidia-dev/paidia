---
audience: sites
kind: breaking
---

Each export of `@paidia/core` whose script imports a module of Node's (`/serve`, `/build`, `/vite`, `/remark`, `/rehype`, `/markdown-it`, `/precompute`, `/exercises`, `/testing`) has the `node` condition and no `default`, as `/conformance` had, and so has `@paidia/astro`'s integration: a browser build fails to resolve it at the import, not at a `node:` module inside it.
