---
paths:
  - "packages/**"
  - "tests/**"
  - "*.ts"
---

# TypeScript

- **Strict, erasable TypeScript.** `tsconfig.json` sets `strict`, `exactOptionalPropertyTypes`,
  `noUncheckedIndexedAccess` and `erasableSyntaxOnly`: no enums, namespaces or parameter
  properties. Node runs the files directly (type stripping), so imports name the `.ts` file.
  Decorators are only in `packages/adapters/angular`, which `tsconfig.angular.json` covers
  (`experimentalDecorators`; the root config leaves it out) and `ngc` compiles (D127).
- **A file in `packages/protocol` or `packages/worker` starts with the
  SPDX header of an MIT OR Apache-2.0 file (copy one) and imports nothing from another package
  of the repository (`worker` may import `protocol`): Biome's `noRestrictedImports` fails on
  it (`docs/plan.md` D77).
- **No framework in the framework** (`packages/protocol`, `kernel`, `core`, `frame`, `worker`,
  `conformance`, `build`, `view`, `element`: all plain DOM and plain TypeScript). A site's framework
  (React, Preact, Vue, Svelte, Solid, Angular) lives only in `packages/adapters/<name>` (the Solid
  wrapper is `packages/adapters/solid`, `paidia/solid`), and each adapter has a Biome
  `noRestrictedImports` rule: it may import its framework, `paidia/loader` and the generated
  types, nothing else (`docs/plan.md` D78, D127). A build fails a chunk that holds Solid or
  `axe-core` (`packages/element/no-framework.ts`; `npm-check.ts` for the npm package).
  **No HTML sink in a wrapper:** no `dangerouslySetInnerHTML`, `{@html}`, `innerHTML`, `v-html`
  or `createStaticVNode`; it builds nodes, and `StaticCode` takes tokens.
- **Solid 2, not 1** (`docs/plan.md` D55), in the Solid wrapper only. Check an API against
  `node_modules/solid-js/CHEATSHEET.md` before using it: effects take a compute and an apply
  function, writes never happen in a component body or a compute, async is a memo under
  `<Loading>`, and `solid-js/web` is `@solidjs/web`.
- **Views are plain DOM** (`packages/view`, `docs/plan.md` D118). Build nodes with `h()` and `s()`
  of `dom.ts`, never markup; set an attribute or text only through `set()` and `setText()`
  (a value is written only when it differs); keep a list of nodes with `keyedList()` and
  streamed text with `outputSink()`; subscribe to the model's `select()` slices. A view that a
  site may replace takes the host-mount shape `view(host, x, ctx) -> { update, destroy }`. No
  `style` attribute (the CSP) and no framework import (Biome fails it).
- **No literal text in the view** (`packages/element`, `packages/view`): every word a reader or
  a screen reader meets is a key of `Messages` (`packages/protocol/messages.ts`, with a note for
  translators) said through the translator: `t("run")`. A Biome plugin
  (`biome-plugins/`) fails literal JSX text and literal `aria-label`, `title`, `placeholder` and
  `alt` (in a wrapper's JSX). A new key goes in `Messages` and `english`; `strings-gen.ts --write`
  updates the table in `docs/styling.md` (`docs/plan.md` D81).
- **The kernel's wall** (`docs/plan.md` D111). Outside `packages/kernel`, import only
  `kernel/index.ts`; `packages/conformance` and `packages/testing` may also import
  `kernel/node.ts`, and no browser code may (the element build fails a chunk that holds it).
  A page reaches an engine only through a `Connection` from `open()`, whose paths admit what
  they send (`kernel/admit.ts`). Biome's `noRestrictedImports` fails any other kernel import;
  tests and the fakes `core/lsp-fake.ts` and `core/kernel-fake.ts` are exempt. A new export of
  `index.ts` changes the list in `kernel/index.test.ts`: never a port, a frame, a launcher, an
  engine or a writable setting.
- **One HTML sink** (`docs/plan.md` D111). Markup becomes nodes only through the kernel's
  `toNodes` (`packages/kernel/html.ts`); text goes in with `textContent`. A Biome plugin
  (`biome-plugins/no-html-sink.grit`) fails `innerHTML`, `outerHTML`, `srcdoc`,
  `insertAdjacentHTML`, `DOMParser`, `createContextualFragment`, `setHTMLUnsafe`,
  `document.write`, `dangerouslySetInnerHTML`, `v-html`, `{@html}` and `[innerHTML]` elsewhere;
  the plugin lists the files it exempts, each with a reason. Add an exemption only with a reason
  there.
- **Untrusted data is validated before use** with `packages/protocol/schema.ts`: every
  message from a frame or worker, every output item, every manifest. Never zod (it probes
  `new Function`, which the CSP reports).
- **No language name in the core, frame or UI** (`docs/plan.md` D1). Languages are packages.
- **Tests sit beside the code** as `*.test.ts` (Vitest, fast-check for properties). A
  protocol change gets a test of what it accepts and what it refuses. How many, and in
  which browsers: `.claude/rules/tests.md`.
- **Few dependencies.** Each new npm package is a decision: say why in the commit, and keep
  `.npmrc`'s 14-day age gate. Nix installs `node_modules`; `npm install`
  only updates the lock. Until 2027-01-15 a version released before 2027 is exempt
  from the gate (`before=` in `.npmrc`, the author's temporary exception); a 2027
  release still needs its two weeks or the author's agreement. The exception and
  this note end on 2027-01-15.
- **Before committing:** `tests`, `lint` (Biome, then `tsc`), and `check` for the full gate.
