---
audience: sites
kind: breaking
---
The project is Paidia. The core npm package is `@paidia/core` (was `code-playgrounds`), the elements are `<paidia-playground>`, `<paidia-output>` and `<paidia-items>` (were `<code-playground>`, `<code-playground-output>`, `<code-playground-items>`), the command is `paidia` (was `playgrounds`), the cascade layer `paidia`, the default base `/paidia/` (was `/playgrounds/`), the flake `github:paidia-dev/paidia` and its module's options `perSystem.paidia` (were `playgroundkit/code-playgrounds` and `perSystem.playgrounds`). `element/code-playground.js` is gone: load `element/define.js`. Nothing keeps the old names working; the migration guide has the sed lines. Rebuild the built directory, and expect edits readers saved under the old store names to be gone.
