---
paths:
  - "packages/**"
  - "tests/**"
  - "*.ts"
  - "package.json"
---

# TypeScript

## Designing a change

These rules bind each change from D131 on; the reasons are in `docs/decisions/D131.md`. Code older
than a rule may still break it, until the decision that builds the rule's check brings it there.
A change adds no new case.

- **Seams before features.** A feature uses the seams as they are. A hook, a member of a shared
  interface or a column of a table that is missing is a commit of its own, before the code that
  uses it: the types, a type-level test (`expectTypeOf`), and only the implementation the types
  need.
- **A shared table takes rows.** Add a row to the list the code loops over, never a branch to the
  code that reads it: `METHOD` (`protocol/methods.ts`), `KINDS` (`protocol/outputs.ts`),
  `ATTRIBUTES` and its siblings (`data/attributes.ts`), `FEATURES` (`core/features/table.ts`),
  `OPTIONS` (`core/options.ts`),
  `CONTROLS` (`core/controls/builtin.ts`), `REGIONS` (`view/regions.ts`), `ITEM_VIEWS`
  (`view/items/table.ts`), `RULES`, `SWITCHES` and `TOOLS` (`sandbox/{rules,index,node}.ts`),
  `MODULES` and `CONFIGURATIONS` (`element/modules.ts`), `generatedFiles()`
  (`adapters/gen/index.ts`).
- **A rule becomes a check that fails**, in the series that builds its seam. In order of
  preference: the type checker, Biome's `noRestrictedImports`, a GritQL rule in `biome-plugins/`
  with a test that lints a bad and a good sample, a unit test that reads the sources. It is an
  error from its first commit, never `warn`, with no list of known cases inside the rule. A file
  that cannot follow yet is exempt in the configuration, and the rule's decision names the one
  that ends the exemption. A new `.grit` rule gets its lines in `biome-plugins/plugins.test.ts`.
- **One validator library, at the boundary.** Untrusted data is checked with
  `packages/protocol/schema.ts` where it arrives: an index, an attribute and an argument of
  `configure()` too. The check is synchronous, never behind an `await`, and no validator is
  written by hand beside it. Where the code needs another shape than the data has, `map(schema, to)`
  reads it (D136).
- **A text a reader meets is a key of the one English catalogue**, in every package. Write the key
  out, never build it from strings.
- **Import what you use.** Nothing is handed in as a parameter to keep it out of a chunk. No
  constant or function is copied across a layer with a test that the copies are equal.
- **Import a chunk of the framework only as the value of a `load` property**, with a literal path
  (`biome-plugins/import-in-load.grit`). Add no file to its exemptions in `biome.json` (D135).
- **Types are true at run time:** no cast that makes a partial object look whole, no optional
  member that is always there, no member for one caller.
- **What the page's own code throws stops nothing** (D229): in `core` and `view` call listeners with `tell()`, and what a
  feature handed its host through the guard in `core/model/hosts.ts`.
- **Errors at the call:** a wrong argument to a public function throws a `TypeError` there that
  names the argument.
- **A public name is its own** (D159): no type named like one of the DOM library's, one type per name
  inside a package, and a number of time ends in `Ms` or `Seconds` (an attribute stays short, and so
  does a wrapper's prop that is the attribute's name; `packages/build/api-names.test.ts`).
- **Every attribute is live:** changing it after the element is built has its documented effect.
- **The toolchain does the tool's work:** the bundler makes the chunks, its minifier minifies,
  a style sheet is a `.css` file.
- **Until 1.0.0 a breaking change needs no shim, alias or fallback**, only its row in
  `docs/migrating.md` and its change fragment.
- **The elements' size is reported, never gated.** To save bytes, never defer or weaken a check
  of untrusted data, write an untrue type, copy code, reach across a layer, steer the chunks with
  a list of paths and no measurement, put a small module into eager code, or remove a text, an
  attribute or a behaviour. A feature's handlers, views, controls and sheets load on declared use;
  its rows, schemas and texts are complete in the first paint.

## Writing the code

- **Strict, erasable TypeScript.** `tsconfig.json` sets `strict`, `exactOptionalPropertyTypes`,
  `noUncheckedIndexedAccess` and `erasableSyntaxOnly`: no enums, namespaces or parameter
  properties. Node runs the files directly (type stripping), so imports name the `.ts` file.
  Decorators are only in `packages/adapters/angular`, which `tsconfig.angular.json` covers
  (`experimentalDecorators`; the root config leaves it out) and `ngc` compiles (D127).
- **A file in `packages/protocol`, `packages/data` or `packages/worker`** starts with the SPDX
  header of an MIT OR Apache-2.0 file (copy one).
- **The layers** (`docs/plan.md` D132). Biome fails an import that leaves its layer: `protocol`
  imports nothing of this repository; `data`, `worker` and `sandbox` only `protocol`; `frame` also the
  sandbox's two policies; `kernel` `protocol`, `data`, `frame` and `sandbox`; `core` `protocol`,
  `data` and the kernel's entry; `view` also `core`; `element` also `view`. A path is written one way:
  a string literal with `./` or `../` steps at its start, then a file with its extension. Code imports
  no test and no test's helper, and no comment turns these rules off.
  `biome-plugins/imports.test.ts` is the list of what passes and what fails; a new package goes into
  the list of names in `biome.json`.
- `data` takes no DOM node (D132, D140). Import a name from its module
  (`packages/data/chain.ts`), not from `packages/data/index.ts`, the entry of the npm package
  `@paidia/data`.
- **No framework in the framework** (`packages/protocol`, `data`, `kernel`, `core`, `frame`, `worker`,
  `conformance`, `build`, `view`, `element`: all plain DOM and plain TypeScript). A site's framework
  (React, Preact, Vue, Svelte, Solid, Angular) lives only in `packages/adapters/<name>` (the Solid
  wrapper is `packages/adapters/solid`, `@paidia/solid`), and each adapter has a Biome
  `noRestrictedImports` rule: it may import its framework, `@paidia/core/element`, `@paidia/core/element/define`,
  `@paidia/core/loader` and the generated types, nothing else (`docs/plan.md` D78, D127). A build fails a chunk that holds Solid or
  `axe-core` (`packages/element/no-framework.ts`; `npm-check.ts` for the npm packages).
  What a wrapper runs is in ordinary files: `packages/adapters/shared/`, which `gen/` copies into each
  package's `generated/`, and `<framework>/host.ts`; `gen/` prints types, comments and tables, never a
  function's body (D219).
  **No HTML sink in a wrapper:** no `dangerouslySetInnerHTML`, `{@html}`, `innerHTML`, `v-html`
  or `createStaticVNode`; it builds nodes, and `StaticCode` takes tokens.
- **Solid 2, not 1** (`docs/plan.md` D55), in the Solid wrapper only. Check an API against
  `node_modules/solid-js/CHEATSHEET.md` before using it: effects take a compute and an apply
  function, writes never happen in a component body or a compute, async is a memo under
  `<Loading>`, and `solid-js/web` is `@solidjs/web`.
- **Views are plain DOM** (`packages/view`, `docs/plan.md` D118). Build nodes with `h()` and `s()`
  of `dom.ts`, never markup; set an attribute or text only through `set()` and `setText()`
  (a value is written only when it differs); keep a list of nodes with `keyedList()` and a
  text that grows in blocks with `blocksIn()`; subscribe to the model's `select()` slices. A view that a
  site may replace takes the host-mount shape `view(host, x, ctx) -> { update, destroy }`. No
  `style` attribute (the CSP) and no framework import (Biome fails it).
- **No literal text in the view** (`packages/element`, `packages/view`): every word a reader or
  a screen reader meets is a key of `Messages` (`packages/data/messages.ts`, with a note for
  translators) said through the translator: `t("run")`. Biome plugins (`biome-plugins/`) fail a
  literal text where the view writes one (`setText`, `textContent`, a child of `h()`, `aria-label`,
  `title`, `placeholder`, `alt`) and a key built from strings. A new key goes in `Messages` and
  `english`, which is frozen; `strings-gen.ts --write` updates the table in `docs/styling.md`
  (`docs/plan.md` D81, D136).
- **The kernel's wall** (`docs/plan.md` D111). Outside `packages/kernel`, import only
  `kernel/index.ts`; `packages/conformance` and `packages/testing` may also import
  `kernel/node.ts`, and no browser code may (the element build fails a chunk that holds it).
  A page reaches an engine only through a `Connection` from `open()`, whose paths admit what
  they send (`kernel/admit.ts`). Biome fails any other import of a kernel file. Two exceptions:
  `sandbox/switch.ts`, which takes three files' types (D132), and tests with the helpers
  `core/lsp-fake.ts`, `core/kernel-fake.ts` and `core/features/node-rig.ts`. Inside the kernel,
  only `node.ts` and tests import `rpc.ts`, the raw JSON-RPC driver for code under Node. A new export of
  `index.ts` changes the list in `kernel/index.test.ts`: never a port, a frame, a launcher, an
  engine or a writable setting. What goes with a document's text (`playground/documentContext`,
  D179) goes through `sync()` alone, as its third argument: the kernel admits the text and the
  files together, or sends neither. The reason of an abort says how a run ends (D180):
  `SUPERSEDED` gives it up, as an edit or a newer run came, and its worker has the rest of the
  limit; any other ends it on purpose, and the workers restart if it goes on for a second.
- **The model's wall** (D137). Outside `packages/core/model/`, import only its `model.ts`,
  `feature.ts`, `events.ts` and `types.ts`; a feature (`core/features/`) also `core-port.ts`, and
  `features/cells.ts` also `since.ts`. A `Why` or a `provenance:` is written only in
  `core/model/document.ts` (`no-why.grit`).
- **A method is a row** (`docs/plan.md` D133). Between the page and a worker, send and serve by
  the rows of `METHOD`, through `call`, `tell` and `on` of a connection. Its sender, admission,
  limits and schemas are read from the row. Two Biome plugins fail a comparison with a method's
  name (`no-method-compare.grit`) and a `JSON.parse` in the kernel (`no-message-parse.grit`).
- **One door saves a file** (`docs/plan.md` D194). `saveFile(event, make)` (`packages/core/save.ts`)
  asks for the reader's press, cleans the name and gives the browser bytes, never a type it would open.
- **One HTML sink** (`docs/plan.md` D111). Markup becomes nodes only through the kernel's
  `toNodes`, or `linkTo` for a text and its URL (`packages/kernel/html.ts`; outside the kernel,
  from `htmlSink()`, which loads it);
  text goes in with `textContent`. A Biome plugin
  (`biome-plugins/no-html-sink.grit`) fails `innerHTML`, `outerHTML`, `srcdoc`,
  `insertAdjacentHTML`, `DOMParser`, `createContextualFragment`, `setHTMLUnsafe`,
  `document.write`, `dangerouslySetInnerHTML`, `v-html`, `{@html}` and `[innerHTML]` elsewhere;
  the plugin's header lists the files `biome.json` exempts, each with a reason. Add an exemption
  only with a reason there.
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
