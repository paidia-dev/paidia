# AGENTS.md

Instructions for coding agents working in this repository. People start with `README.md`.

<!-- Maintainers: keep under 200 lines (Claude Code's guidance, code.claude.com/docs/en/memory,
checked 2026-11-30). Area conventions go in .claude/rules/, procedures in .claude/skills/.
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
- lazy files: a worker's file fetched when it is first read (D69);
- input during a run: the feature that draws the field. Its seams are built (D145):
  `playground/input` and the router's mapping of a worker's request during a run,
  `host.run.serve()`. Sessions are built (D98): the attribute `session`, the feature, the chip
  (a region), the controls `reset-session` and `rerun-session`, `serve()`'s `ctx.session`,
  `host.run.session()`; the wire (D145): `outputs[].session`, `produce.session` (`:foreign` for
  foreign code), the context role `document`, `reset { session? }`, `release { sessions? }`;
- the rare item views (table, tree, verdicts) behind one shared chunk (D140);
- for a remote: resume, warm pools, tickets in the page, gVisor, an OCI image,
  `verify --online` (D71); the jail's check of a native language server (D99);
- deferred on 2026-12-11 until after the release candidate, or until someone needs it (D108):
  stepping, following, progress, tags and proof goals (D95); notes on code (D96); the framed
  embed, `embed.html` (D78, D88, D101);
- deferred on 2026-12-11 until after 1.0.0 (D108): the engine's code loaded at the first admitted
  start (D141); the command line as a table, with its `--help` printed from it (D142); the
  catalogues in 19 languages (D103); the snapshot seam (D100).

Next, the rest of D133 to D143 (the decision's file comes with the work): every `import()` as the
value of a `load` property (`kernel/registry.ts` is still exempt until the engine loads at the first admitted start, D135, D141); every validator on `schema.ts`. Then, by
D108's table: input during a run (W21), behaviour lost to size
restored, the documents, the release candidate (W27). Before 1.0.0, a review of security and of the
public API.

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
     `LICENSE`, an SPDX header in each file; keep it out of the `paidia` npm package),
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

What one file holds is in its header comment. The licence is MIT OR Apache-2.0 where a row names
no other.

| Path | What |
|---|---|
| `flake.nix`, `modules/` | the Nix flake, one concern per module; `modules/templates/` and `modules/dev/` are the partition `full` (D70, `.claude/rules/nix.md`) |
| `nix/inputs/` | the partition's inputs and their lock (D70) |
| `packages/protocol/` | the manifest, JSON-RPC, every method between the page and a worker as a frozen row (`methods.ts`: `METHOD`, `METHODS`), and the items: types and validators; `schema.ts`, the one validator library, and `schema-json.ts`, which prints its schemas as JSON Schema for `schemas/` (no page loads it); `kinds.ts`, the framework's namespace of item kinds and the pattern of a kind of one's own (a leaf: the elements' index reads it without `outputs.ts`); what a language package depends on (D77) |
| `packages/data/` | pure data over the protocol: the fence notation, the elements' attributes and what content may set (`attributes.ts`, D139), snapshots, items as Markdown and HTML, the composed document, the message catalogue (D67, D132); the export `paidia/data`, and an npm package of its own, `@paidia/data` (D135) |
| `packages/kernel/` | all that touches an engine, a frame, a setting or markup, behind a wall: outside code imports only its `index.ts`, which exports only what code outside the kernel uses (D111, D141); an engine is its public class (`engine.ts`) and one module for each job in `engine/`, functions over one record, `EngineParts`, that no other file imports (D133; a test holds it); one peer that sends and serves every method by its row and checks what a worker says (`peer.ts`, D133); a connection (`connection.ts`): `call`, `tell`, `on`, `initialize` by the rows, and the groups `package`, `admission` and `remote` (D133); `rpc.ts`, the raw JSON-RPC driver under Node, imported only by `node.ts` and tests (`biome.json`); the router (`router.ts`), which gives the workers integer request ids of its own (D133); the catalogue (`catalog.ts`), which freezes a package's manifest to its leaves when it loads it (D141); what it checks with is frozen as the protocol makes it (`make()` in `protocol/schema.ts`; `frozen.test.ts` holds it with no kernel loaded) |
| `packages/sandbox/` | the default sandbox (`frame/`), a directory per switch that changes it, and the lists that the kernel and the build loop over (`rules.ts`, `index.ts`, `node.ts`) (D119, D134) |
| `packages/frame/` | the sandbox frame and the worker's world (D5, D6) |
| `packages/core/` | the model without a framework (a module per concern, D137; `model/feature.ts`, the one host a feature gets, `FeatureHost`, by concern; `model/core-port.ts`, what a feature of the core's own also gets (known by identity, `coreFeature()`; only what the kernel reserves: `source`, `loadStored`, `fallback`, `remote`, `autorun`, `server`, and `hold`, `FeatureHost.hold` with who asks, D115); outside `core/model/` code imports only `model.ts`, `feature.ts`, `events.ts`, `types.ts`, a feature also `core-port.ts`, `features/cells.ts` also `since.ts` (`biome.json`); `model/events.ts`, `PlaygroundEvents` and the listeners of `onEvent`), its features (`features/table.ts`, a row per built-in feature with the condition that loads it, and a row per site feature; `features/marks.editor.ts` and `features/lsp.editor.ts`, the two features' editor parts (D138); `layoutOf(host)` in `code-range.ts`, the document's layout read through a host), the editor (`editor.ts`, CodeMirror, with `extend()`, the one way configuration comes in from outside: `editor/extend.ts`; its sheets `editor.css` and `editor-required.css`; `editor/keys.ts`, a control's key pressed in the editor, D138), the highlighter, the language-server session, the controls as data (`controls/builtin.ts`, `CONTROLS`, one row per built-in control with its key; `defineControl()` checked at the call, a key that types or moves refused; a press gets `PlaygroundCore`, what a model and a playground both are); `facade.ts`, `createPlayground()`: the core, the features' snapshot keys from the start, a feature's methods only through `feature()` (the model has no `hasFeature()`: `installed(name)` answers it), translation (D117, D114, D112, D85, D116, D103, D136, D138) |
| `packages/view/` | the views in plain DOM: parts that each watch their slice of the model (`playground.ts`, `slices.ts`, `watch.ts`); the regions that only some pages draw, a row each with its place and chunk (`regions.ts`); the item views, a row per kind the framework draws (`items/table.ts`), tried before the site's view (`defineItemView()`, checked at the call; `site-views.ts`, the one list of them, D124) and the renderer's frame; a sheet beside each part that loads later; the page's tokens where an item is shown (`tokens.ts`) (D118, D126, D140) |
| `packages/element/` | the custom elements, a small surface over the model (D139): shells with one list of methods (`specs.ts`, `shell.ts`; `ready` gives the model), the implementations in plain DOM on `packages/view` (`playground.ts` forwards the model's events and states and presses a control by its `command`; `control.ts`, `output.ts`, `items.ts` on one bound-view base, `bound.ts`); their API (`api.ts`, its attributes' prose keyed by the attribute tables, D139) and modules (`modules.ts`) as data; the build, which modules share a file (`groups.ts`), what a file that is entered names (`named.ts`), the plugin that pins the files by hash (`pinned.ts`), the loader and the embed for a CDN (D69, D108, D88, D135) |
| `packages/adapters/` | a wrapper per framework (D87, D89, D127), and `gen/`, which prints every generated file |
| `packages/astro/`, `packages/markdown/` | the Astro integration (its `inlineScripts`: the hashes of the site's inline scripts in its policy, D139); the Markdown and Vite plugins (D86) |
| `packages/static/` | a playground as HTML, with no DOM (D86) |
| `packages/themes/` | the theme presets and the builder page (D83) |
| `packages/testing/` | helpers for browser tests, for any project (D69) |
| `packages/worker/` | the library for a worker written in TypeScript: `serve()` handles each method by its row and answers parameters that do not fit with `InvalidParams` (D77, D133) |
| `packages/remote/` | the server that runs a site's engines in jails (D71), its limits read by a schema (`limits.ts`, D142). AGPL-3.0-or-later |
| `packages/build/` | the `paidia` command (`cli.ts`) and what it runs: packages, playgrounds directories, engines, npm packages (D67, D68, D82); the main npm package's exports as data (`npm-exports.ts`) and its tree for a bundler (`npm-dist.ts`, D135) |
| `packages/headers/`, `packages/serve/` | headers as data, rendered per host, and the one reading of a rule's pattern (`patternMatches`, `headersAt`); a built directory served with them (D68, D75, D142) |
| `packages/conformance/` | the conformance kit (D20); its echo fixture is 0BSD |
| `locales/` | the translators' files and the catalogues; a locale ships once an agent other than its translator checked it (D103) |
| `schemas/` | JSON Schemas printed from `packages/protocol` |
| `tests/` | the Playwright specs, their pages and packages, the golden files (`golden/content-sets/`: what each notation of content may set, printed by `packages/static/content-sets.test.ts`; a change is the author's call, D139), and the sites that install the npm package (`consumer/`, `consumers/`) |
| `templates/` | the λ-calculus as three complete packages to copy: `typescript/`, `rust/` and `native/` (D32, D99). 0BSD |
| `docs/` | the documents for people. Printed: `plan.md`, `elements.md`, `modules.md`, `sizes.md` |
| `docs/decisions/` | a file per decision, and `background.md`, the first plan's other parts (D144) |
| `changes/` | a fragment per visible change, for the release notes (D82) |
| `.github/workflows/` | the release workflow, never run (D82) |
| `biome-plugins/` | the repository's own lint rules, in GritQL, a test of every rule (`plugins.test.ts`) and the test of what a package may import (D111, D132, D133, D134, D135, D136, D137, D138, D139) |
| `LICENSES/`, `REUSE.toml`, `CONTRIBUTING.md` | the licence texts, the licence of each path, how to contribute (D73) |

## Commands

Run inside the dev shell (direnv loads it; otherwise `nix develop -c <cmd>`). `menu` lists
them.

| Command | Does |
|---|---|
| `tests [file]` | Vitest unit tests |
| `lint` | Biome lint, then `tsc --noEmit` and `tsc --noEmit -p tsconfig.angular.json` (decorators are only in the Angular wrapper, D127) |
| `check` | every flake check, side by side (half the cores' jobs, two cores each): the gate before a commit. The browser tests are checks of their own over one preparation (`modules/dev/e2e.nix`): `e2e-chromium-<i>` (shards), `e2e-firefox`, `e2e-webkit`, `e2e-sites`, `e2e-remote`, `embed`, `configurations-<browser>`; each reruns only when a file it reads changes |
| `up` | update `flake.lock` and `nix/inputs/flake.lock` (`nix flake update --flake ./nix/inputs` moves the second alone) and commit both with jj |
| `nix fmt` | format everything (a hook formats each edited file) |
| `node packages/core/locales-gen.ts --write` | regenerate `locales/en.json`, `en.notes.json`, `en.po` after a message key or note changes (a test holds them equal; `strings-gen.ts --write` does the table in `docs/styling.md`) |
| `node packages/themes/generate.ts --write` | regenerate `packages/themes/css/` after a token or preset change (a test holds them equal; `node packages/core/tokens-gen.ts --write` does the defaults in the view's and the editor's sheets, the token roles' colours in `core/editor.css`, and the table in `docs/styling.md`) |
| `node packages/protocol/write-schemas.ts` | regenerate `schemas/` after a protocol change (a method's schemas are its row's; `methods.v1.json` holds those with no file of their own) |
| `node packages/adapters/gen/write.ts --write` | regenerate what is printed from `packages/element/api.ts` and `modules.ts` (docs, manifests, wrappers, types), from the first lines of `docs/decisions/` (`docs/plan.md`) and from the rows of `packages/protocol/methods.ts` (the tables of methods in `docs/protocol.md`), after changing one |
| `node packages/element/sizes.ts <element-dir> [--write\|--check <graph>]` | the size report, with each change against `docs/sizes.md`; `<graph>` is what `build.ts <element-dir> <graph>` writes; the file's header has the rest (D131, D135) |
| `paidia check <dir>` | check a built language package; `--engines <dir>` or `--remote <url>` runs it through a remote. The command's other subcommands and options are in the header of `packages/build/cli.ts` |
| `paidia remote status\|drain\|resume [--socket <path>]` | talks to a running remote's control socket (D93): drain refuses new sessions with 4503 while running ones finish |
| `paidia serve [<dir>] --engines <dir> --sandbox bubblewrap\|unsafe-process` | the built directory with its headers and a remote's engines on one port, or the remote alone with no `<dir>` (`--origin`, `--listen`, `--seccomp`, `--limits-file`; it prints its ticket secret once; only `unsafe-process` is loopback-only). The engine server is AGPL and not in the npm package |
| `node packages/remote/cli.ts <engines-dir> --unsafe-process` | the same remote on its own, for harnesses |
| `e2e [file]` | Playwright: Chromium runs every test, Firefox and WebKit the ones tagged `@cross-browser`, in one go (`--project <browser>` or `--shard=<i>/<n>` narrows it, as the gate's checks do); builds the templates' packages, the consumer site and the wrappers' site first (`PLAYGROUND_PACKAGES`, `E2E_CONSUMER`, `E2E_FRAMEWORKS` skip that); serves on ten free ports unless `E2E_PORT` is set |
| `embed [file]` | Playwright on the one-script embed from two local origins (`tests/embed*.spec.ts`), in three browsers |
| `configurations [file]` | the tested configurations in three browsers (`tests/configurations.spec.ts`, `checks.configurations-<browser>`): files per phase against the golden lists; prints each page's bytes; `UPDATE_GOLDEN=1 configurations --project chromium` rewrites the lists |
| `node packages/build/npm-check.ts <tarballs> <node_modules> --update` | rewrite the npm packages' golden lists and size budgets after `nix build .#npm-tarballs` (D82) |
| `nix run .#logos` | rewrite `docs/logo/*.svg` from `docs/logo/make.py` |
| `node tests/sandbox-default.ts <dir> [--update]` | compare a built directory's frame documents and header files with the default's goldens (the `sandbox-default` check does it); `--update` rewrites them: only with the author's approval |
| `mutate [files]` | StrykerJS mutation testing of the unit tests over the files (default: all of `packages/`); slow, never in `check`: run it on the package whose tests you changed |
| `python3 .claude/hooks/test_hooks.py` | test this repo's agent hooks |

## Conventions

Each area's are in `.claude/rules/`: `typescript.md` (code, tests beside it, the age a new npm
package must have), `nix.md`, `protocol.md`, `sandbox.md`, `tests.md`.
