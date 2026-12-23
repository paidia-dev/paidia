# AGENTS.md

Instructions for coding agents working in this repository. People start with `README.md`;
how the code is built is in `docs/architecture.md`, how to contribute in `CONTRIBUTING.md`.

<!-- Maintainers: keep under 200 lines (Claude Code's guidance, code.claude.com/docs/en/memory,
checked 2026-12-16). Area conventions go in .claude/rules/, procedures in .claude/skills/.
Block comments like this one are stripped before an agent sees the file. -->

## What this is

**Paidia** is in-browser code playgrounds as a framework. A **language package** (a
manifest, a TextMate grammar, and workers speaking LSP plus `playground/*` methods) runs in a
sandboxed frame on the reader's page. For any static site or app, with or without a framework.
The wrappers (React, Preact, Vue, Svelte, Solid, Angular) and Astro get integrations of their own.

The ready-made languages (OCaml, OxCaml, Koka, Effekt, Haskell, Python, Rust, Rocq, Agda and
more) and the demo site are not here: they are `paidia-dev/languages`, built on this
framework (D72). This repository holds no real language; its tests use the echo fixture, the
test packages and the templates.

- `docs/plan.md`: the list of every decision (D1, D2, …; numbers are stable), the languages'
  too. Each is a file, `docs/decisions/D<n>.md`. Before changing the structure of a file, read
  the decisions its header cites.
- `docs/protocol.md`: the package protocol, for implementers.
- The security baseline binds: a strict CSP sent as a header, no `style` attributes,
  inline scripts only by hash, never `'unsafe-eval'` or `'wasm-unsafe-eval'` in a page's
  policy (only in the sandbox frame's own).

## Status

What is built is what `check` builds and tests; a decision's file says what it built. Decided
and not built:

- `frameSite`, the frames on another site (D105, D109);
- for a remote: resume, warm pools, tickets in the page, gVisor, an OCI image, `paidia verify
  --online` asking it which builds it holds (D71); the jail's check of a native language server (D99).

The catalogues ship in 27 languages besides English (`locales/<tag>.json`, in every built
directory and the npm package's `locales/`; the module `@paidia/core/locales/<tag>`), each
translated and checked by two different agents; a language `Intl` lacks (Latin) is formatted as
English (D103).

The files beside the code show on every rung: on `editor="plain"` and `"none"` as a row of
buttons above the code (D164).

A language server with a worker of its own starts once the reader turns to the editor, not with
Run (D178).

A file the manifest marks `lazy` comes when the worker first fetches it, not at the start (D189).

Next: 1.0.0. The fix-ups of security (D149, D158) and of the public API (D150, D159) are built.
The release candidate is checked (D102: `checks.api-diff`, the publish dry run in `checks.npm`);
publishing is the author's. The npm packages are `@paidia/core`, one per framework and the four
scoped ones (D148).

## Hard rules

1. **Jujutsu, never a git write.** Commit with `jj commit -m "area: subject" PATHS…`. The
   subject is lower case after the colon and says what holds now, as in
   `kernel: roles are checked in full`. One theme per commit, and `nix fmt` before each. A fix
   to an earlier commit of the same work is folded into it (`jj squash --into <change>`, or
   `jj absorb --into '<your first change>::@-'`, never without `--into`): no commit only formats,
   or only repairs the one before. Printed files go alone in the last one, `gen: regenerate printed files` (`.claude/rules/writing.md`).
   Never `jj new -m`. A machine-wide hook signs commits.
2. **Never push, move a bookmark, publish or deploy** unless the author asks in this
   session. The remote is `git@github.com:paidia-dev/paidia.git`.
3. **This repository is public.** A tracked file or commit message may name the author's
   other projects only if they are public repositories meant for anyone to use (as a flake
   input, say); never their sites, private projects, people, a local path, or a particular
   conversation; standing decisions are stated in their own terms. Notes for the projects that
   use this one go in `private/` (git-ignored). Change nothing outside this repository.
4. **Work through the plan without asking** (the author, 2026-11-30). Take its next step
   and any fix-up as soon as it is ready. Choose the best current, idiomatic solution, also
   over a small detail of a request or brief (2026-12-06; say where you differ); research
   when unsure. Record each decision as a new file, `docs/decisions/D<n>.md`, under the next
   free number, with its date and reason; a decision it changes gets a paragraph that starts
   with **Amended** in its own file (D144). `docs/plan.md` is printed from them, never edited.
   Ask only before reversing the author's decision or taking an outward action not asked for.
   Decisions are soft: a recorded decision gives way to a design that is clearly better for
   modularity, usability or security (the author, 2026-12-15); never a sandbox row, a golden, a
   licence or an outward act.
5. **The default sandbox is not negotiable.** With `sandbox` unset, the default is D109's
   table (`docs/decisions/D109.md`), decided protection by protection by the author's rule; a
   row takes effect when its work package lands, and until then the built behaviour is D105's
   (`docs/decisions/D105.md`). Among its rows: the frame
   is `sandbox="allow-scripts"`, never `allow-same-origin`; no network from a frame or worker;
   nothing runs without the reader's action (`.claude/rules/sandbox.md`). A site lowers it
   only through `configure({ sandbox })` and the matching build flags (D105); never from
   Markdown, an attribute, a manifest, an index, a message or the URL. Changing a row, adding
   or widening a switch, or editing or moving a default golden or escape table needs the
   author's approval. Foreign code always runs at the default. Every switch keeps its escape
   tests in three browsers.
6. **No language name in the core, frame or UI** (D1).
7. **Licences by part** (D73; each file's SPDX header or `REUSE.toml` says which; `reuse lint`
   is a check):
   - **MIT OR Apache-2.0** everywhere, **AGPL-3.0-or-later** for `packages/remote` (its own
     `LICENSE`, an SPDX header in each file; keep it out of every other npm package),
     **0BSD** for `templates/` and `packages/conformance/fixtures/echo`. A new file in
     `packages/protocol`, `packages/data`, `packages/worker`, the wrappers, generated files and
     the templates copies the SPDX header of its neighbours; a GPL header outside the remote
     fails `checks.license-headers`.
   - Dependencies by where they go (the author, 2026-12-16):
     - **What ships** (a published npm package's dependencies and required peers, through
       others too): MIT, BSD-2-Clause, BSD-3-Clause, Apache-2.0, ISC, Zlib, 0BSD, BSL-1.0,
       Unicode-3.0, CC0-1.0, Unlicense, BlueOak-1.0.0, Python-2.0, PSF-2.0; fonts also OFL-1.1,
       data also the W3C Document licence. `checks.dependency-licences` holds the npm packages'
       code to it (fonts and data are judged by hand; optional peers are the site's choice).
     - **What only a build or test tool takes**, never shipped: also MPL-2.0, LGPL-3.0, and
       CC-BY-4.0 for data (`axe-core`, `caniuse-lite`).
     - **The remote** (`packages/remote`): also GPL-compatible licences.
   - A vendored file keeps its licence, noted in `REUSE.toml`. Anything else: ask first.
   - `LICENSES/` holds exactly the texts used; a contribution is under its directory's
     licence, with `Signed-off-by` (`CONTRIBUTING.md`).

## Writing

All text follows `.claude/rules/writing.md`: concise, plain, self-contained, no narration.
**Every doc stays current** (the author's standing instruction, 2026-12-04). A change fixes
each text it makes wrong in the same commit: README, `docs/`, comments, module headers, this
file, rules, skills. Search for what changed (`rg <name>`) rather than recalling where it is
listed; `.claude/rules/writing.md` lists the texts that repeat a list. After a feature, and
before a release, read the docs it touches against the code. A change to what `languages`
depends on (D72 lists it) needs that repository's lock moved.

## Layout

What one file holds is in its header comment; the layers, their walls and the tables a feature
adds rows to are in `docs/architecture.md` and `.claude/rules/typescript.md`. The licence is MIT OR Apache-2.0 where a row names no other.

| Path | What |
|---|---|
| `flake.nix`, `modules/` | the Nix flake, one concern per module; `modules/templates/` and `modules/dev/` are the partition `full` (D70, `.claude/rules/nix.md`) |
| `nix/inputs/` | the partition's inputs and their lock (D70) |
| `packages/protocol/` | the wire: the manifest, JSON-RPC, every method as a frozen row (`methods.ts`), the items, their kinds and tags (D95), the steps of a run as one of them, with their limits (`outputs.ts`, D198); `schema.ts`, the one validator library (`unknown-keys.ts`, the keys of a manifest it does not know, D190); what a language package depends on (D77, D133); a variant's `requires` and `lacks`, a worker's features wherever it runs (`declaredFeatures` in `roles.ts`, D160); what a page shows of a package's outputs, a name read the same way everywhere (`parts.ts`: parts and groups; `parts-check.ts`, what a package's author must write, D174); the titles that a package's `l10n` file or a site gives, one shape (`l10n.ts`, D205); the root `@paidia/protocol` is `public.ts`, its names listed by hand, and `internal.ts` the rest, `@paidia/protocol/internal`, outside semver (D150) |
| `packages/data/` | pure data over the protocol: the fence notation, the notes notation read in a language's line comment (`notes.ts`, D96; an author's own words on a line, `@note:`, D206, whose numbers and text without a renderer are in `note-text.ts`), the elements' attributes and what content may set (`attributes.ts`, D139; `TABS_ATTRIBUTES`, those of `<paidia-tabs>`, none of it content's, D196; also the twelve `disable` words and the session name's pattern, D150), the parts a page shows fixed (`SHOWN_PARTS`, D197), snapshots, which variants a site lets run (`variant.ts`, D160), the words of `preload` (`preload.ts`, `save-data.ts`, D175), items as Markdown and HTML, the static copies of outputs (`static-outputs.ts`, for `renderStatic` and `precompute`, D86, D174), the size in an image's header and which images of an output a page draws (`images.ts`, D168), the title an SVG gives itself (`svg-title.ts`, D185), a foreign text as one line of a name (`one-line.ts`), what a file is saved as (`file-name.ts`), a table as CSV (`csv.ts`) and its first rows (`long-table.ts`), a formula's MathML by a closed list (`formula.ts`, D194), the states of a proof that a build publishes (`states.ts`, D199), the composed document, the message catalogue and the order in which a text is looked up (`locale-chain.ts`, D204), what a manifest declares with its titles in a language (`titles.ts`, D205); also the npm package `@paidia/data` (D67, D132, D135) |
| `packages/kernel/` | all that touches an engine, a frame, a setting or markup, behind a wall: outside code imports only `index.ts` (D111, D141); engines (until the first admitted start an engine's handle, `engine/handle.ts`, whose code is one lazy chunk, `engine/start.ts`, named by `engine/load.ts`, which also gives `prepareEngine`, D141; what is done ahead of the reader, a chunk of its own behind the handle's `preload`: `engine/ahead.ts` fetches a package's files, `engine/early.ts` starts one engine, and both wait for the starts that go on, `engine/starts.ts`, D175), a worker's lazy files, fetched by the page once the worker asks (`engine/lazy.ts`, D189), a connection's manifest with its titles in the page's language (`titles.ts`; what reads them, a chunk, `titles-read.ts`, D205), the peer that sends and serves each method by its row, times each run from its turn and gives a stopped one a second (`STOP_MS`, D180) and says how long its worker had it (`took`, D191), the router, connections, the catalogue (D133); the variant chosen among those the site leaves in (`configure({ variants })`), by requirement from one table (`engine/requirements.ts`; under Node `NODE_REQUIREMENTS` in `node.ts`, D160); the page's side of a program's canvas, its frame and how sharp it is drawn (`canvas-host.ts`, D203) |
| `packages/sandbox/` | the default sandbox (`frame/`), a directory per switch that changes it (`network`, `renderers`, `autorun`, `markup`, `threads`, `canvas`), and the lists the kernel and the build loop over (D119, D134) |
| `packages/frame/` | the sandbox frame and the worker's world (D5, D6); the frame compiles its package's WebAssembly once for every worker it starts (D161), gathers and counts what a run's worker prints (D133), stops one that sends more of a run past the bound (D186), stops a worker that floods the page with other messages (D180), and writes a worker's interrupt word (D165); the built-in renderer of a web page, a text that the kernel hands the renderer frame, with a port of its own to the page (`html-renderer.ts`, D202), and the watch that settles the height of a drawn document (`settle.ts`, D149) |
| `packages/core/` | the model without a framework (`model/`, D137; `CodeChange.changes` is there for another person's edit too, D206; in `session.ts` when the language server starts, D178; in `outputs.ts` the output that runs again as the reader types, D193), the features and their table (`features/`, D117; stepping and what follows the cursor, D95, answered from the states a build published where there are some, D199; the page's marks on the static code too, `marks.lines.ts`, D188; an author's notes on lines as numbered buttons on every rung, a chunk of its own, `notes.button.ts`, D206; an exercise's hints and solution, D172, a running program's canvas, `canvas.ts`, D203, and what its tests came to, `checks.ts`, D193; `preload.ts` with its page-wide queue, D175), the editor, whose edits are the reader's only where it shows (`editor/own-edits.ts`, D192), the lines a page fixes before and after the reader's code, in the one document and kept by the guard (`editor/fixed.ts`, D197), and its one extension point (`extend()`, D138; a part's `lines` also on the `plain` and `none` rungs, D152), the controls as data (`controls/`, D116; the outputs Run produces, `runs.ts`, D56, and those Check does, `controls/check.ts`, D193; the names a control stands for, `names.ts`, D174; the link Share gives, `share-link.ts`, D191; what an output holds to save, `saved-items.ts`, D194), the highlighter (D112), the language-server session (D114), the editor's problems with their list and the search (`editor/problems.ts`, `problem-list.ts`, `search.ts`; the link of a diagnostic's code, `code-link.ts`; D169), going to a definition (`editor/definition.ts`; a library's file below the code, `library.ts`; D187), the foreign texts of the page (`foreign-texts.ts`, D115), the one door that saves a file (`save.ts`, D194), what the reader chose for the whole site (`preferences.ts`, D191), `createPlayground()`, translation (D103, D136; a site's own labels over a shipped translation, their keys checked in `message-keys.ts`, D204), the language of a playground's titles (`model/speech.ts`, D205), a playground bound to a Yjs document (`shared.ts`, `@paidia/core/shared`, D192) |
| `packages/view/` | the views in plain DOM: parts that each watch their slice of the model, the regions and the item views as tables (the rare ones, table, tree and verdicts, in one chunk, `items/rare.ts`; the pages and sorting of a long table, `items/long-table.ts`, D194; the files beside the code on `plain` and `none`, `files-region.ts`, D164; an exercise's Hint, Solution and what they open, `hints-region.ts`, D172), the parts a page fixes beside the code, as labelled blocks where the editor does not draw them (`fixed.ts`, D197), a playground that fills the window (`full-window.ts`, loaded by the first press of `expand`, D173), a growing text drawn by what is added to it, a part of it each frame (`textSink` in `item.ts`, D177), a long one in blocks of whole lines (`blocksIn` in `dom.ts`, D181), a press that counts on the button it began on (`press.ts`, D106), a pane of parts or of several outputs, a chunk of its own over the one pane (`arranged.ts`, D174), a drawn web page with its Pause button and the slider of its width (`items/drawn-page.ts`, D202), a program's canvas (`items/view-canvas.ts`, D203; a pane that holds one is hidden, not removed, behind another tab), the steps of a run under a slider (`items/view-trace.ts`, D198), the one row of tabs, of outputs and of a group of playgrounds (`tab-row.ts`, D196), items the page gives with no playground (`items-view.ts`, D191), the default sheets (D118, D126, D140, D157) |
| `packages/element/` | the custom elements, a small surface over the model (D139): shells, implementations on `packages/view`, `<paidia-tabs>`, a group of playgrounds of which one shows (`tabs.ts`, D196), where a page with `<paidia-output>` elements asks its reader (`asks.ts`, D174), the API (`api.ts`) and the modules (`modules.ts`) as data, the build (`cdn/element/` for a page's own origin; `pinned.ts`'s `writeMapped`, the same chunks as `cdn/mapped/`, importing each other through the page's import map), the loader and the embed for a CDN (D69, D108, D88, D135, D151), the framed embed's client, page script and message table (`embed-frame.ts`, `embed-page.ts`, `embed-messages.ts`, D101); the notices of the code it bundles, as Markdown and JSON beside `element/` (`notices.ts`, D150) |
| `packages/adapters/` | a wrapper per framework (D87, D89, D127, D154), and `gen/`, which prints every generated file and holds what checks all six together: the export lists against a table of reasons (`gen.test.ts`), every export that runs imported by a consumer page (`consumers.test.ts`), the model hooks' types (`model-hooks.check.ts`) |
| `packages/astro/`, `packages/markdown/` | the Astro integration (`inlineScripts`, D139); the Markdown and Vite plugins (D86) over one fence transform, `fences.ts` (neighbours with the word `tab` as one group, D196; a part fence with `shown`, D197), also `@paidia/core/fences`, outside semver (D150) |
| `packages/static/` | a playground as HTML, with no DOM (D86; an author's notes as numbers and a list, D206) |
| `packages/themes/` | the theme presets and the builder page (D83) |
| `packages/testing/` | helpers for browser tests, for any project (`@paidia/core/testing`, D69); `openPage`, which a test opens its pages with: WebKit loses a `page.goto` now and then; `startTestServer({ remote })` names a remote to the harness page (D162); the kernel's Node entry for a package's own tests (`@paidia/core/testing/node`, D148); `serve-cli.ts`, the bin `paidia-test-server` (D150) |
| `packages/worker/` | the library for a worker written in TypeScript, `serve()` and the `Serving` it gives back (D77, D95, D133; a document's `files`, `firstLine`, `codeStart` and `codeEnd`, which a function in `requests` gets too, D179; the outputs whose runs go one after the other, `inTurn`, D184; the kinds the host renders, `ctx.host.kinds`, D157; what a program prints, `print.ts`, D177; `print` and `emit` give `false` once the run is over, D186; a file for the reader, `ctx.file`, D194; a canvas to draw on while the program runs, `ctx.canvas`, `canvas.ts`, D203; the steps of a run as one item, `traceItem` in `trace.ts`, D198) |
| `packages/remote/` | the server that runs a site's engines in jails (D71, D142, D156): `server.ts` the remote, `session.ts` one connection, `bubblewrap.ts` the jail, `jail/` its seccomp filter's and Landlock launcher's C sources; `public.ts`, the root's names by hand, and `testing.ts`, `@paidia/remote/testing`, outside semver (D150). AGPL-3.0-or-later |
| `packages/build/` | the `paidia` command (`cli.ts`: `COMMANDS`, a row per command, read by `cli-table.ts`; `worker-commands.ts`, the `worker` rows the remote's jail programs share, D142) and what it runs: packages, playgrounds directories, engines, the pages of a built site finished by one command, `paidia pages` (`pages.ts` with its steps, D195: `fence-blocks.ts`, a generator's code blocks made playgrounds; `annotate.ts`, notes answered, D96; `precompute.ts`, outputs computed, D41, a `session` in one environment, D176; `runs.ts`, every playground run; `states.ts`, the states of a proof written, D199), one start of each package for all of them (`packages.ts`), a site's own titles laid over the packages' (`titles.ts`, `paidia site --titles`, D205), and the reader of a page's playgrounds they share (`page.ts`, D176); the twelve npm packages from one table (`PACKAGES` in `npm-common.ts`), their builders (`npm-mapped.ts` writes the core's `cdn/mapped/`, D151) and `npm-check.ts`; `header-readings.ts`, a site's `_headers` as each host runs it, D190; `api-surface.ts`, the public API against `api-golden/`; `release-notes.ts` (D67, D68, D82, D102, D135, D148, D176) |
| `packages/headers/`, `packages/serve/` | headers as data, rendered per host; a built directory served with them (D68, D75, D142) |
| `packages/conformance/` | the conformance kit (D20; stepping is its section 9, D95; every variant held to the first, D162; each example with its input, its status always compared, D177; an example's files, and code that uses a file, checked with it, D179; runs at the same time each held to what they give alone, D183, `checks/together.ts`; an output that answers a page's tests, D193, `checks/tests.ts`; a program with no end stopped, `endless`, D186) and `startPackage`, a language's own checks on its workers behind the page's engine, here or through a remote (`remote`), with the host's features (`features`): `@paidia/core/conformance`, under semver (D155, D162); the kit refuses options it does not know (`kitOptionsProblem`, D159); an address in an image item reported as a mistake (D168), as a file's name that a page would change and a formula it would refuse (D194); a canvas without words, or from an output that names no `image/png`, reported as a mistake (D203); a run with a file beside the code and text after it, for a worker that names `files` (`checks/files.ts`, D96); `engines.ts`, the one loader of the remote's code (`startEngines`: a loopback remote over an engines directory, for `paidia check --engines`); its echo fixture is 0BSD |
| `locales/` | the translators' files and the 27 shipped catalogues (`<tag>.json`); a locale ships once an agent other than its translator checked it (D103) |
| `schemas/` | JSON Schemas printed from `packages/protocol` |
| `tests/` | the Playwright specs, their pages and packages (`packages/remote-only`: a package with no browser variant, D162; `packages/lazy`: one whose workers have lazy files, D189; `packages/canvas`: one whose programs draw on a canvas, bundled by its spec, D203; the harness page's `playground(id, host, { remote: true })` runs one through the test server's remote), the golden files (`golden/`: the configurations, the sandbox's default, what content may set, D108, D109, D139), and the sites that install the npm packages (`consumer/`, `consumers/`); a spec serves its own page with `servePage` of `tests/sites.ts`, which keeps the server's headers; `isolated-server.ts` serves a built directory on a site that isolates its pages whole (D165); `pages/shared.ts` is the page of a text that several people edit (D192); `fixed.spec.ts`, fixed code on every rung (D197); `line-notes.spec.ts`, an author's notes on every rung, with a script and without (D206) |
| `templates/` | the λ-calculus as three complete packages to copy: `typescript/`, `rust/` and `native/` (D32, D99). 0BSD |
| `docs/` | the documents for people, a page per reader (README's table): a site's author starts at `sites.md`, a language's author at `guide.md`, an operator at `hosts.md` and `remote.md`, a contributor at `architecture.md` (the layers, walls and tables, D144). Printed: `plan.md`, `elements.md`, `modules.md`, `sizes.md`, `cli.md` (the `paidia` command) |
| `docs/decisions/` | a file per decision, and `background.md`, the first plan's other parts (D144) |
| `changes/` | a fragment per visible change, for the release notes (D82) |
| `.github/workflows/` | the release workflow, never run (D82) |
| `biome-plugins/` | the repository's own lint rules in GritQL, a test of every rule (`plugins.test.ts`) and of what a package may import (`imports.test.ts`); among them, a test awaits `fc.assert` of an async property (`no-floating-property.grit`) |
| `LICENSES/`, `REUSE.toml`, `CONTRIBUTING.md` | the licence texts, the licence of each path; a contributor's start: the dev shell, the commit form, the licences by part and the sign-off (D73) |

## Commands

Run inside the dev shell (direnv loads it; otherwise `nix develop -c <cmd>`). `menu` lists its
own commands: `tests`, `lint`, `check`, `e2e`, `embed`, `configurations`, `mutate`, `paidia`,
`up`.

| Command | Does |
|---|---|
| `tests [file]` | Vitest unit tests |
| `lint` | Biome lint, then `tsc --noEmit` and `tsc --noEmit -p tsconfig.angular.json` (decorators are only in the Angular wrapper, D127) |
| `check` | every flake check, side by side (half the cores' jobs, two cores each): the gate before a commit. The browser tests are checks of their own over one preparation (`modules/dev/e2e.nix`): `e2e-chromium-<i>` (shards), `e2e-firefox`, `e2e-webkit`, `e2e-sites`, `e2e-remote`, `embed`, `configurations-<browser>`; each reruns only when a file it reads changes |
| `up` | update `flake.lock` and `nix/inputs/flake.lock` (`nix flake update --flake ./nix/inputs` moves the second alone) and commit both with jj; when Node.js or npm moves, `packages/build/release-workflow.test.ts` fails until `NODE_STORE` and `NPM_STORE` in `.github/workflows/release.yml` name the dev shell's store paths (of `readlink -f "$(command -v node)"`, the same for `npm`) |
| `nix fmt` | format everything (a hook formats each edited file) |
| `node packages/core/locales-gen.ts --write` | regenerate `locales/en.json`, `en.notes.json`, `en.po` after a message key or note changes (a test holds them equal; `strings-gen.ts --write` does the table in `docs/styling.md`) |
| `node packages/themes/generate.ts --write` | regenerate `packages/themes/css/` after a token or preset change (a test holds them equal; `node packages/core/tokens-gen.ts --write` does the defaults in the view's, the editor's and the static view's sheets, the token roles' colours in `core/editor.css` and `element/static.css`, and the table in `docs/styling.md`) |
| `node packages/protocol/write-schemas.ts` | regenerate `schemas/` after a protocol change (a method's schemas are its row's; `methods.v1.json` holds those with no file of their own) |
| `node packages/adapters/gen/write.ts --write` | regenerate what is printed from `packages/element/api.ts` and `modules.ts` (docs, manifests, wrappers, types), from the first lines of `docs/decisions/` (`docs/plan.md`), from the rows of `packages/protocol/methods.ts` (the tables of methods in `docs/protocol.md`) and from `COMMANDS` in `packages/build/cli.ts` (`docs/cli.md`), after changing one |
| `node packages/element/sizes.ts <element-dir> [--write\|--check <graph>]` | the size report, with each change against `docs/sizes.md`; `<graph>` is what `build.ts <element-dir> <graph>` writes; the file's header has the rest (D131, D135) |
| `paidia <command>` | the framework's command: `check`, `exercises`, `site`, `pages`, `headers`, `verify`, `serve`, `engines`, `remote`, `theme` and the rest. `paidia --help` lists them, `paidia remote --help` and `paidia worker --help` a group's, `paidia <command> --help` describes one, `paidia --version` prints the version, and `docs/cli.md` is the same reference, printed from `COMMANDS` in `packages/build/cli.ts` (a command or an option is a row there, D142). The engine server of `serve --engines` is AGPL, `@paidia/remote`, and not in `@paidia/core` |
| `node packages/remote/cli.ts <engines-dir> --sandbox unsafe-process` | the same remote on its own, for harnesses |
| `e2e [file]` | Playwright: Chromium runs every test, Firefox and WebKit the ones tagged `@cross-browser`, in one go (`--project <browser>` or `--shard=<i>/<n>` narrows it, as the gate's checks do); builds the templates' packages, the consumer site and the wrappers' site first (`PLAYGROUND_PACKAGES`, `E2E_CONSUMER`, `E2E_FRAMEWORKS` skip that); serves on ten free ports unless `E2E_PORT` is set |
| `embed [file]` | Playwright on the one-script embed and the framed embed from local origins (`tests/embed*.spec.ts`), in three browsers |
| `configurations [file]` | the tested configurations in three browsers (`tests/configurations.spec.ts`, `checks.configurations-<browser>`): files per phase against the golden lists; prints each page's bytes; `UPDATE_GOLDEN=1 configurations --project chromium` rewrites the lists |
| `node packages/build/npm-check.ts <tarballs> <node_modules> --update`, `node packages/build/api-surface.ts <tarballs> --update` | after `nix build .#npm-tarballs`: rewrite the npm packages' golden lists and size budgets (D82, D148); move the API baseline `packages/build/api-golden/` after a meant change, then read its diff (D102) |
| `nix run .#logos` | rewrite `docs/logo/*.svg` from `docs/logo/make.py` |
| `node tests/sandbox-default.ts <dir> [--update]` | compare a built directory's frame documents and header files with the default's goldens (the `sandbox-default` check does it); `--update` rewrites them: only with the author's approval |
| `mutate [files]` | StrykerJS mutation testing of the unit tests over the files (default: all of `packages/`); slow, never in `check`: run it on the package whose tests you changed |
| `python3 .claude/hooks/test_hooks.py` | test this repo's agent hooks |

## Conventions

Each area's are in `.claude/rules/`: `typescript.md` (code, tests beside it, the age a new npm
package must have), `nix.md`, `protocol.md`, `sandbox.md`, `tests.md`.
