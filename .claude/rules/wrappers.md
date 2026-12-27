---
paths:
  - "packages/adapters/**"
  - "packages/astro/**"
  - "tests/consumers/**"
---

# The wrappers

- **Never add a prop, an event or a slot in a wrapper.** Each is a row of `packages/element/api.ts` or of the tables it
  reads, and is printed into all six (`.claude/rules/printed.md`). Of the events, those named `playground-…` become props.
- **No framework in the framework** (`packages/protocol`, `data`, `kernel`, `core`, `frame`, `worker`,
  `conformance`, `build`, `view`, `element`: all plain DOM and plain TypeScript). A site's framework
  (React, Preact, Vue, Svelte, Solid, Angular) lives only in `packages/adapters/<name>` (the Solid
  wrapper is `packages/adapters/solid`, `@paidia/solid`), and each adapter has a Biome
  `noRestrictedImports` rule: it may import its framework, `@paidia/core/element`, `@paidia/core/element/define`,
  `@paidia/core/loader` and the generated types, nothing else (`docs/decisions/D78.md`, `D127.md`). A build fails a chunk that holds Solid or
  `axe-core` (`packages/element/no-framework.ts`; `npm-check.ts` for the npm packages).
  What a wrapper runs is in ordinary files: `packages/adapters/shared/`, which `gen/` copies into each
  package's `generated/`, and `<framework>/host.ts`; `gen/` prints types, comments and tables, never a
  function's body (D219).
  **No HTML sink in a wrapper:** no `dangerouslySetInnerHTML`, `{@html}`, `innerHTML`, `v-html`
  or `createStaticVNode`; it builds nodes, and `StaticCode` takes tokens.
- **Solid 2, not 1** (`docs/decisions/D55.md`), in the Solid wrapper only. Check an API against
  `node_modules/solid-js/CHEATSHEET.md` before using it: effects take a compute and an apply
  function, writes never happen in a component body or a compute, async is a memo under
  `<Loading>`, and `solid-js/web` is `@solidjs/web`.
