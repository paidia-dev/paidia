# AGENTS.md

Instructions for coding agents working in this repository. People start with `README.md`.

<!-- Maintainers: keep under 200 lines (Claude Code's guidance, code.claude.com/docs/en/memory,
checked 2026-11-30). Area conventions go in .claude/rules/, procedures in .claude/skills/.
Block comments like this one are stripped before an agent sees the file. -->

## What this is

**Paidia** is in-browser code playgrounds as a framework. A **language package** (a
manifest, a TextMate grammar, and workers speaking LSP plus `playground/*` methods) runs in a
sandboxed frame on the reader's page. For any static site or app, with or without a framework;
The wrappers (React, Preact, Vue, Svelte, Solid, Angular) and Astro get integrations of their own.

The ready-made languages (OCaml, OxCaml, Koka, Effekt, Haskell, Python, Rust, Rocq, Agda and
more) and the demo site are not here: they are `paidia-dev/languages`, built on this
framework (D72). This repository holds no real language; its tests use the echo fixture, the
test packages and the two templates.

- `docs/plan.md`: the architecture and every decision (D1, D2, …; numbers are stable), the
  languages' too. Read it before changing anything structural.
- `docs/protocol.md`: the package protocol, for implementers.
- The security baseline binds: a strict CSP sent as a header, no `style` attributes,
  inline scripts only by hash, never `'unsafe-eval'` or `'wasm-unsafe-eval'` in a page's
  policy (only in the sandbox frame's own).

## Status

Done (decisions in `docs/plan.md`, by number):

- The protocol, the sandbox (D5, D6), the core, the frame, the build tools, headers, the
  elements, the Astro integration, the npm package (`tests/consumer`, D35), `lib.*`,
  `flakeModules.default`, the two templates (D32), the conformance kit and echo fixture,
  `packages.test-harness`; browser tests in Chromium, and in Firefox and WebKit where the
  browser decides (`@cross-browser`, `.claude/rules/tests.md`).
- Host features (D33 to D66, listed in `docs/plan.md`); the pure-data layer (D67), the built
  directory and serving (D68), one model and its elements (D69; not done: lazy files, queries
  without a view), the flake's partition and one engine vocabulary (D70).
- Engines on a remote the site operates (D71: the wire, `stdioEndpoint()`, `packages/remote`,
  AGPL-3.0-or-later, the jail, `nixosModules.default`, `checks.remote-vm`) and the page's side
  (D93: `configure({ remotes })`, consent, lowered limits, drain; one role, D125). Native engines (D99).
- A language package depends on the protocol layer only (D77); a native default look, every
  part restylable (D76); licences by part, MIT OR Apache-2.0 (D73); the name Paidia (D104);
  translator files and CLDR lookup (D103). The languages and the demo site live in
  `paidia-dev/languages` (D72); what couples the two is listed there.
- The next API's waves 1 and 2 (D79 to D88): the model's snapshot, `select()`, the `Run`
  handle; the static view, `attach`, `upgrade()`; npm packages and CDN layout (not published);
  theme presets; negotiated features; the language-server session; fences and Markdown plugins;
  generated wrappers; the CDN embed and loader. Vue, Svelte, Angular wrappers (D89); cells on
  earlier cells (D92); the status indicator, nothing shifting the code, parts and slots (D106).
- Sandbox (D105, amended by D108 and D109, approved): provenance, foreign `run()` refused,
  `configure({ sandbox })` frozen, the frame's policy checked, escape tables, `network`,
  `renderers`, `autorun`, `markup` (D122); containment fixes in built code (D51, D68, D88). Not
  built: `frameSite`. D108's W0 and W1 (`modules.ts`, `checks.configurations`, D110: load near
  the viewport, lean builds); W2 (D111): the kernel behind its wall, admission inside its
  connections, one HTML sink.
- Wave 1: the highlighter on tokenizer primitives, `paidia/highlight` (D112); workers by role
  (D113); the editor ladder, the session the only client, read-only in place (D114); D109's
  kernel rows (D115); headless controls, `paidia/controls` (D116).
- Wave 2: `createModel()` and features (D117); plain-DOM views, `<paidia-control>`, the form
  control (D118, D126); switch directories (D119); `editor="plain"` (D120); precompiled grammars
  (D121); `autorun` (D123); wrappers native to each framework, none inside the framework (D127).
- Wave 3: marks, `diff` fences, bands, compare (D90); input fields on request, Copy, Download
  (D91); format, rename and the other server requests, degradations (D94); Trusted Types and
  `markup` (D122); a site's views, features, editor extensions (D124); `upgrade()` anywhere (D128).
- The size trim (D130): controls, highlights and folding load by name or by capability.
- Next: W19 to W28, the checked catalogues (19 languages), a review panel before 1.0.0.

## Hard rules

1. **Jujutsu, never a git write.** Commit with `jj commit -m "area: Subject" PATHS…`, one
   theme per commit. Never `jj new -m`. A machine-wide hook signs commits.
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
   when unsure; record each decision in `docs/plan.md` with its date and reason.
   Ask only before reversing the author's decision or taking an outward action not asked for.
5. **The default sandbox is not negotiable.** With `sandbox` unset, the default is D109's
   table, decided protection by protection by the author's rule; a row takes effect when its
   work package lands, and until then the built behaviour is D105's. Among its rows: the frame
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
     `packages/protocol`, `packages/worker`, the wrappers, generated files and the templates
     copies the SPDX header of its neighbours; a GPL header outside the remote fails
     `checks.license-headers`.
   - Import boundaries (architecture, not licence): `packages/protocol` imports nothing else
     of this repository, `packages/worker` only `protocol` (D77); the wrappers import the
     elements by package name only (D87). Biome's `noRestrictedImports` enforces them.
   - Dependencies of the permissive code: permissive only (MIT, BSD, Apache-2.0, ISC, Zlib,
     0BSD, BSL-1.0, Unicode-3.0, CC0-1.0, Unlicense); fonts also OFL-1.1, data also the W3C
     Document licence; a dev tool's data also CC-BY-4.0 if it is never shipped (`caniuse-lite`,
     the author 2026-12-06), and a test tool also MPL-2.0 if it is never shipped (`axe-core`,
     the author 2026-12-06). A vendored file keeps its licence, noted in `REUSE.toml`. The
     remote may also take GPL-compatible dependencies. Anything else: ask first.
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

| Path | What |
|---|---|
| `flake.nix`, `modules/` | the Nix flake, one concern per module (dendritic). The files directly in `modules/` need only nixpkgs and flake-parts (`lib`, `flakeModules.default`, the frame, the element, the npm package, the test harness); `modules/templates/` (the templates' packages) and `modules/dev/` (dev shell, formatter, checks) are the partition `full` |
| `nix/inputs/` | the partition's inputs (`flake.nix`) and their lock; everything but nixpkgs and flake-parts: the formatter, the dev shell, the Rust toolchain (D70) |
| `packages/protocol/` | the manifest, JSON-RPC and `playground/*`: types and validators; the pure-data layer (items, snapshots, Markdown, ANSI, `composeDocument`, `composeChain`; `roles.ts`, the workers a role needs and what each role downloads, D113); `compiled-grammar.ts`, a grammar's compiled form, D121; `messages.ts`, the message catalogue type and `checkCatalogue`; `messages-base.ts`, the English texts and `isMetaKey` (D130). MIT OR Apache-2.0 (D73) |
| `packages/kernel/` | the kernel behind its wall (D111): `configure` and `settings()`, the catalogue (`catalog.ts`, `grammar.ts`), registries, engines (started by role, D113), frames, ports, admission (`admit.ts`) and the reader's event (`reader.ts`, D115), connections (`connection.ts`), the one HTML sink and its Trusted Types policy `paidia` (`html.ts`, D122), what a site registers (`item-kinds.ts`: item views checked and frozen by their schema; `seams.ts`: features, editor extensions; D124), the remote's socket per worker (`launch-remote.ts`, D93); `grammar.ts` also holds the registry the highlighter's module uses to resolve a grammar's patterns (`useResolver`, D121). Outside code imports only `index.ts`; the conformance kit and `paidia/testing` also `node.ts` (an engine with an injected launcher, the reader token) |
| `packages/core/` | the framework-free model on a kernel connection (`model/`, with `createModel`; `features/`: `lsp`, `stored` (storage), `share`, `examples`, `marks`, `diff` (the line diff and the pinned result, D90), `remote`, `cells`, `degradations`, `input` (the fields' values, only for a playground with `inputs`, D91) and `argv` (the page's own, D91), loaded by name, D117; `facade.ts`, `createPlayground` and the documented `Playground`; the reader's consent to a remote, D93), editor, highlighting (`highlight.ts`; `grammar-engine.ts`, its regex engine over compiled or translated patterns; `highlight-translate.ts`, the translator, a chunk of its own; D121), the model's snapshot store (`store.ts`, D79), the cells that build on earlier cells (`cells.ts`, the feature `features/cells.ts`, D92), the controls as data (`controls/`: `Control`, `defineControl`, `control(pg, name)`, the built-in definitions, the lazy ones in a chunk each (`server.ts`: Format, Rename, Code actions; `pin.ts`; `copy.ts`; D130), `copy.ts` and `download.ts` loaded on demand (D91), the store-only ZIP in `core/zip.ts`, the indicator's words `status.ts` and hold `hold.ts`; the entry `paidia/controls`, D116), `i18n.ts` (language, CLDR catalogue lookup, translator), `locales-gen.ts`, the site's CodeMirror extensions (`editor-extensions.ts`, D124), the language-server session, the editor's only client (`lsp-session.ts`, `queries/`, `editor/`: `markers.ts`, the page's marks drawn (D90), `actions.ts` keys, `highlights.ts`, `folding.ts`, `panel.ts`, and `refactor.ts`, the lazy rename, references and code-actions panels, D94; D85, D114), and the editor's rungs (`editor/capable.ts`, highlights and folding by the server's capabilities, a chunk of its own, D130; `editor/plain.ts`, the browser's own text field, D120; `editor.ts`, CodeMirror alone; `editor-lsp.ts`, what the session draws, a chunk of its own) |
| `packages/frame/` | the sandbox frame and the worker's world |
| `packages/sandbox/` | the security switches as directories (D119): `frame/` (the default's policies and table), `network/`, `renderers/`, `autorun/`, `markup/`, each with `validate.ts` (in `define.js`), `page.ts` (a guarded chunk, loaded only for a non-default value), Node-side `build.ts` and `verify.ts`, and its escape table `expected.json`; `index.ts` is the registry, imported only by the kernel; `switch.ts` the `Switch<S>` types |
| `packages/view/` | the plain-DOM views (D118, D126; no framework): `dom.ts` (`h`, `s`, `set`, `setText`, `keyedList`, `outputSink`), `playground.ts` (`mountPlayground`: toolbar, tabs, the live region), `controls.ts` (a control of `paidia/controls` drawn), `indicator.ts`, `pane.ts` (one output: status, placeholder, items, the consent question), `item.ts` (one item's frame: text and ANSI, hover and focus on the source, actions; any other kind is a view), `items/` (`view-<kind>.ts`, one chunk each, to the contract `view(host, item, ctx) -> { update, destroy }` of `types.ts`; `host.ts` gives a view its context), `items/site.ts` and `define-item-view.ts` (a view the site wrote, in the light DOM, D124), `items-view.ts` (`<paidia-items>`), `pane-toolbar.ts`, `remote-notice.ts`, `input-fields.ts` (an output's input fields and their layout, only with `inputs`, D91), `messages.ts` (the translator), `linker.ts`, and `playground.css`, the default sheet |
| `packages/element/` | the four custom elements as shells (`specs.ts`, `shell.ts`; `<paidia-playground>` is form-associated) and their implementations (`playground.ts`, `control.ts` in plain DOM on `packages/view`), `api.ts` (the documented API), `generated/` (the elements' interfaces and the Solid, Vue and Svelte types, printed), `upgrade.ts` and `static.css` (the static view, D80), the entries (`highlight.ts` for a page, `highlight-build.ts` for `paidia/highlight`, whose `Highlighter` translates by itself, D121); `modules.ts` (every module a page can download, as data: what declares it, when it loads, what it needs; and the tested configurations, D108), read by `sizes.ts` (the size report, recorded in `docs/sizes.md`, D131); `no-node-entry.ts` and `no-framework.ts` (build plugins: no chunk holds the kernel's Node entry, Solid or `axe-core`); `minify-css.ts` (the build's CSS minifier, D130), `loader.ts` (with the `paidia-loader` Trusted Types policy, D122), `chunks.ts`, `embed.ts`, `embed-build.ts`: the hash-checked load from a CDN and the one-script embed (D88) |
| `packages/testing/` | `paidia/testing`: a test server for a built directory and a handle on a playground, for browser tests from any project; under Node also the kernel's Node entry (`node.ts`) |
| `packages/markdown/` | the Markdown plugins (`remark`, `rehype`, `markdown-it`) and the Vite plugin over one fence transform (`fences.ts`); optional peers, typed structurally (D86) |
| `packages/static/` | `paidia/static`: `renderStatic`, `itemsToHtml`; pure strings, no DOM (D86) |
| `packages/adapters/` | `gen/` (the generators: `node packages/adapters/gen/write.ts --write` prints `docs/elements.md`, `docs/modules.md` (from `modules.ts`), `custom-elements.json`, `html-custom-data.json`, `web-types.json`, the interfaces, the JSX and framework types and the wrappers' components), `react/` (`index.ts`, `server.ts` with `StaticCode`, `hooks.ts`), `preact/` (with `signals.ts`), `vue/` (`index.ts`, `hooks.ts`), `svelte/` (`index.ts`, `state.ts`; `generated/` holds `.svelte` sources, their `.svelte.d.ts` and `props.ts`), `solid/` (`index.ts`, `state.ts`; `generated/`: no JSX), `angular/` (`index.ts`; `generated/`: standalone components with signal inputs, outputs and `FormValueControl`, compiled by `ngc` in partial mode); each `generated/` is printed and compared in tests. Each wrapper also has `portals.ts` and `views.ts` (`itemView`, `controlView`: the framework's component drawn through the owner's portal, D124). A wrapper imports only its framework (React's views also `react-dom`), the generated types, `paidia/element/define` and the loader (D87, D89) |
| `locales/` | the translators' files and the shipped catalogues, `<tag>.json` (MIT OR Apache-2.0, D103); `en.json`, `en.notes.json` and `en.po` are generated from `messages.ts` (D103); a locale ships once an agent other than its translator checked it (D103). The pseudo-locales `en-XA` and `ar-XB` are generated for tests, never files |
| `packages/worker/` | `serve()` and `stdioEndpoint()`, for workers written in TypeScript. MIT OR Apache-2.0 (D73) |
| `packages/themes/` | the twelve theme presets (`presets.ts`, `theme.ts`, `values.ts`), the generated `css/` and the builder page (`builder/`) |
| `packages/remote/` | the remote's supervisor: the wire on Node with `ws`, admission, limits, the jail (`bubblewrap.ts`, `cgroup.ts`, `jail/seccomp-gen.c`), `unsafeProcess`; `vm/` is the VM check's own tools. AGPL-3.0-or-later (D71) |
| `packages/build/` | `sandbox-record` (the sandbox a directory was built for, read by the integrations), `assemble` (a package's manifest; with `packages/protocol`, all a language package depends on, D77), `site` (a playgrounds directory, also from npm language packages), `npm-language` (a language as an npm package, D88), `verify` (a built site), `grammar-compile` (a grammar's compiled form, written by `assemble`; imports Shiki, D121), `native-exec`, `native-lsp`, `native-cli` (`worker exec` and `worker lsp`: native workers that run in a remote's jail, D99; imports only `protocol` and `worker`), `npm`, `npm-scoped` (the npm packages, D82: the full one and the scoped protocol, worker and remote), `npm-check` (golden lists in `npm-golden/`, `npm-budget.json`), `release-notes` (from `changes/`), `precompute`, `engines` (an engines directory), `module-report` (the modules a playground loads and their sizes: `--modules` of `paidia site` and `paidia check`, D124), `cli` (the `paidia` command) |
| `packages/headers/` | headers as data (`headers.json`), rendered for `_headers`, nginx and Caddy (`none`: a host with no headers, D75); `cdnAdditions`, a page's policy for files from a CDN (D88) |
| `packages/serve/` | `serveDirectory`: a built directory served with its headers (D68) |
| `packages/conformance/` | the conformance kit and its echo fixture; `token-equality.ts`, the highlighter against the full Shiki one (D112), and which grammars compile (D121); `world-host` (`worker world`) and `remote-host` (a worker through a remote) |
| `tests/` | the Playwright specs on the echo fixture and test packages, their harness page (`pages/`, built as `packages.test-harness`), the sandbox's escape tables (beside their switches, `packages/sandbox/<switch>/expected.json`, read by `escape-table.ts`), a hostile renderer (`packages/escape-renderer`) and the default's goldens (`golden/sandbox-default/`, held by `sandbox-default.ts`), the tested configurations (`configurations.spec.ts`, its pages built by `configurations-prepare.ts`, the files each fetches per phase in `golden/configurations/`, D108), `consumer/` (an Astro site that installs the npm package) and `consumers/vite/` (React, Preact, Vue, Svelte and Solid pages, rendered on a server and hydrated, each with an item view of its framework; `src/ext/`: a third party's control, feature and item view, `tests/ext.spec.ts`) and `consumers/angular/` (an Angular page, prerendered by Angular's build and hydrated) |
| `schemas/` | JSON Schemas generated from `packages/protocol`. MIT OR Apache-2.0 (D73) |
| `changes/`, `.github/workflows/release.yml` | change fragments for the release notes; the release workflow (written, never run, D82) |
| `biome-plugins/` | Biome GritQL rules: no literal text in the view (D81) |
| `docs/` | `plan.md`, `protocol.md`, `fences.md` (the fence notation), `guide.md` (adding a language), `elements.md`, `styling.md`, `modules.md` and `sizes.md` (generated), `migrating.md`, `hosts.md` (serving a built directory), `sites.md` (any site that produces HTML), `remote.md` (engines on a server), `logo/` (the marks, and `make.py`, which writes them) |
| `templates/typescript/`, `templates/rust/`, `templates/native/` | the λ-calculus: complete packages (`lambda-template`, `lambda-template-rust`), and the same language as a native command-line tool that runs on a remote (`native-template`, D99); the templates for new languages. 0BSD (D73) |
| `changes/` | one fragment per visible change, `changes/<slug>.md` (`changes/README.md`); the release folds them into the notes |
| `LICENSES/`, `REUSE.toml`, `CONTRIBUTING.md` | the licence texts, the licence of each path, how to contribute (D73) |

## Commands

Run inside the dev shell (direnv loads it; otherwise `nix develop -c <cmd>`). `menu` lists
them.

| Command | Does |
|---|---|
| `tests [file]` | Vitest unit tests |
| `lint` | Biome lint, then `tsc --noEmit` and `tsc --noEmit -p tsconfig.angular.json` (decorators are only in the Angular wrapper, D127) |
| `check` | every flake check: the gate before a commit |
| `up` | update `flake.lock` and `nix/inputs/flake.lock` (`nix flake update --flake ./nix/inputs` moves the second alone) and commit both with jj |
| `nix fmt` | format everything (a hook formats each edited file) |
| `node packages/core/locales-gen.ts --write` | regenerate `locales/en.json`, `en.notes.json`, `en.po` after a message key or note changes (a test holds them equal; `strings-gen.ts --write` does the table in `docs/styling.md`) |
| `node packages/themes/generate.ts --write` | regenerate `packages/themes/css/` after a token or preset change (a test holds them equal) |
| `node packages/protocol/write-schemas.ts` | regenerate `schemas/` after a protocol change |
| `node packages/adapters/gen/write.ts --write` | regenerate everything printed from `packages/element/api.ts` and `modules.ts` after changing them (docs, manifests, wrappers, types) |
| `node packages/element/sizes.ts <element-dir> [--write\|--check]` | the size report (brotli): each module, and each tested configuration by phase, with the change against `docs/sizes.md`; `--write` records it there, when a change lands on main; `--check` fails for a built file no row of `modules.ts` claims and for a row with no built file, never for a size (D131) |
| `paidia check <dir>` | check a built language package (`--modules`: the modules a playground of it loads, with sizes) (also `exercises`, `precompute`, `compose`, `engines`, `worker world`, `worker exec`, `worker lsp`, `headers`, `frames`, `site`, `verify`, `serve`, `theme`: `packages/build/cli.ts`); `--engines <dir>` or `--remote <url>` runs it through a remote |
| `paidia remote status\|drain\|resume [--socket <path>]` | talks to a running remote's control socket (D93): drain refuses new sessions with 4503 while running ones finish |
| `paidia serve [<dir>] --engines <dir> --sandbox bubblewrap\|unsafe-process` | the built directory with its headers and a remote's engines on one port, or the remote alone with no `<dir>` (`--origin`, `--listen`, `--seccomp`, `--limits-file`; it prints its ticket secret once; only `unsafe-process` is loopback-only). The engine server is AGPL and not in the npm package |
| `node packages/remote/cli.ts <engines-dir> --unsafe-process` | the same remote on its own, for harnesses |
| `e2e [file]` | Playwright: Chromium runs every test, Firefox and WebKit the ones tagged `@cross-browser`; builds the templates' packages, the consumer site and the wrappers' site first (`PLAYGROUND_PACKAGES`, `E2E_CONSUMER`, `E2E_FRAMEWORKS` skip that); serves on ten free ports unless `E2E_PORT` is set |
| `embed [file]` | Playwright on the one-script embed from two local origins (`tests/embed.spec.ts`), in three browsers |
| `configurations [file]` | the tested configurations in three browsers (`tests/configurations.spec.ts`): files per phase against the golden lists; prints each page's bytes; `UPDATE_GOLDEN=1 configurations --project chromium` rewrites the lists |
| `node packages/build/npm-check.ts <tarballs> <node_modules> --update` | rewrite the npm packages' golden lists and size budgets after `nix build .#npm-tarballs` (D82) |
| `nix run .#logos` | rewrite `docs/logo/*.svg` from `docs/logo/make.py` |
| `node tests/sandbox-default.ts <dir> [--update]` | compare a built directory's frame documents and header files with the default's goldens (the `sandbox-default` check does it); `--update` rewrites them: only with the author's approval |
| `mutate [files]` | StrykerJS mutation testing of the unit tests over the files (default: all of `packages/`); slow, never in `check`: run it on the package whose tests you changed |
| `python3 .claude/hooks/test_hooks.py` | test this repo's agent hooks |

## Conventions

- TypeScript is strict and erasable; tests sit beside the code (`.claude/rules/typescript.md`).
- Validate untrusted data with `packages/protocol/schema.ts`, never zod.
- npm only updates `package-lock.json`; Nix installs `node_modules`. New packages must be at
  least 14 days old (`.npmrc`). Exception (the author, 2026-12-03): until 2027-01-15 any version
  released before 2027 may be taken whatever its age (`before=` in the `.npmrc` files); on or
  after 2027-01-15, the `before=` lines, the dev shell's reminder and these notes go.
- Every Nix module opens with a header comment (`.claude/rules/nix.md`).
