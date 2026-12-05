# AGENTS.md

Instructions for coding agents working in this repository. People start with `README.md`.

<!-- Maintainers: keep under 200 lines (Claude Code's guidance, code.claude.com/docs/en/memory,
checked 2026-11-30). Area conventions go in .claude/rules/, procedures in .claude/skills/.
Block comments like this one are stripped before an agent sees the file. -->

## What this is

**Paidia** is in-browser code playgrounds as a framework. A **language package** (a
manifest, a TextMate grammar, and workers speaking LSP plus `playground/*` methods) runs in a
sandboxed frame on the reader's page. For any static site or app, with or without a framework;
Solid and Astro get integrations of their own.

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

- The protocol, the sandbox and its containment (D5, D6), the core, the frame, the build tools,
  headers, the Solid front end, the elements, the Astro integration, the npm package
  (`tests/consumer`, D35), `lib.*` and `flakeModules.default`; browser tests in Chromium,
  Firefox and WebKit.
- The two templates (`templates/typescript`, `templates/rust`, D32), the conformance kit and
  its echo fixture, `packages.test-harness`, and `paidia/conformance` for a language's
  own checks.
- Host features: Vim keys, narrow screens, touch (D33, D34); outputs linked to the document,
  panes a site places, outputs computed at build time (D38 to D41, D52 to D54, D56);
  a setup and a prelude (D49); a watchdog (D50); Solid 2 (D55); the keyboard, screen readers,
  localStorage (D61); scopes (D63); change outputs (D64); a chat's editor, items and tooltips
  (D65, D66); a time limit per step (D57); a harness for a site's cells and exercises (D60).
- The pure-data layer (D67), the built directory and serving (D68), the front end on one model
  and its three elements (D69), the flake's partition and one engine vocabulary (D70).
  Not done from D69: workers by role, lazy files, queries without a view.
- Engines on a remote the site operates (D71): the wire, `stdioEndpoint()`, `packages/remote`
  (AGPL-3.0-or-later), the jail, `nixosModules.default`, `checks.remote-vm`. Not built: the
  page's side (S2), native engines (S4).
- A language package depends on the protocol layer and nothing else of this repository
  (D77): `packages.npm-workers`, the builder's import closure, `lib.checkLanguageInputs`,
  `checks.language-inputs`.
- A native default look and every part restylable (D76): tokens for every value, a `part` per
  element, the default in the cascade layer `paidia`, `addStyleSheet()`,
  `setDefaultStyles()` and `unstyled`.
- Licences by part (D73): protocol layer MIT OR Apache-2.0, templates 0BSD, REUSE 3.3.
- The name and the split (D72): the languages, the demo site and their checks moved to
  `paidia-dev/languages`. What couples the two is listed there.
- The next API's first wave (D79 to D83): the model's snapshot, `select()` and the `Run` handle;
  the static view, `attach` and `upgrade()`; translation (message catalogues, the language of
  the page); the npm packages and the CDN layout (built, not published); theme presets and the
  builder.
- The next API's second wave (D84 to D88): negotiated features and the first protocol additions;
  the language-server session beside the old client (`lsp: "session"`); fences, `itemsToHtml`,
  `renderStatic` and the Markdown plugins; generated wrappers and types, React and Preact; the
  CDN embed, the hash-checked loader, the inline frame and language npm packages.
- Next: the rest of the next API (D89 to D102, `docs/plan.md`) in waves; the translation rework
  before the message catalogues; sandbox levels a site may choose; a review panel before 1.0.0.
  Each work package n records D(78 + n). The remote's page side (S2) is D93.

## Hard rules

1. **Jujutsu, never a git write.** Commit with `jj commit -m "area: Subject" PATHS…`, one
   theme per commit. Never `jj new -m`. A machine-wide hook signs commits.
2. **Never push, move a bookmark, publish or deploy** unless the author asks in this
   session. The remote is `git@github.com:paidia-dev/paidia.git`.
3. **This repository is public.** A tracked file or commit message may name the author's
   other projects only if they are public repositories meant for anyone to use (as a flake
   input, say); never their sites, private projects, people, a local path, or a particular
   conversation. Standing decisions are stated in their own terms. Notes for the projects
   that use this one go in `private/` (git-ignored). Change nothing outside this repository.
4. **Work through the plan without asking** (the author, 2026-11-30). Take its next step
   and any fix-up as soon as it is ready. Choose the best current, idiomatic solution;
   research when unsure; record each decision in `docs/plan.md` with its date and reason.
   Ask only before reversing a decision the author made, or an outward action they have
   not asked for in the session.
5. **The default sandbox is not negotiable.** With `sandbox` unset: the frame is
   `sandbox="allow-scripts"`, never `allow-same-origin`; no network from a frame or worker;
   nothing runs without the reader's action (`.claude/rules/sandbox.md`). A site lowers it
   only through `configure({ sandbox })` and the matching build flags (D105); never from
   Markdown, an attribute, a manifest, an index, a message or the URL. Foreign code always
   runs at the default. Never change the default, add or widen a level, or edit
   `tests/packages/escape/expected/frame.json` without the author's approval. Every level
   keeps its escape tests in three browsers.
6. **No language name in the core, frame or UI** (D1).
7. **Licences by part** (D73; each file's SPDX header or `REUSE.toml` says which; `reuse lint`
   is a check):
   - `packages/protocol`, `packages/worker` and `schemas/`: **MIT OR Apache-2.0.** They import
     nothing from another package of this repository (`worker` imports `protocol` only;
     Biome's `noRestrictedImports` enforces it) and hold no vendored code. A new file there
     starts with the SPDX header of its neighbours.
   - `locales/` (the message catalogues, D103): **MIT OR Apache-2.0**, through `REUSE.toml`
     (the author, 2026-12-05); the generated `en.po` carries the SPDX header. They are data:
     the import rule above does not apply. A translation is contributed under it.
   - The documentation (`README.md`, `CONTRIBUTING.md`, `llms.txt`, `docs/*.md`): **MIT OR
     Apache-2.0**, through `REUSE.toml`, so its snippets can be copied anywhere.
   - `templates/` and `packages/conformance/fixtures/echo`: **0BSD**, same
     header rule (copy a neighbour's).
   - `packages/adapters/react`, `packages/adapters/preact`, `packages/element/generated` (D87),
     the editor data printed from the element description (`packages/element/custom-elements.json`,
     `html-custom-data.json`, `web-types.json`; the author, 2026-12-05) and
     `packages/element/loader.ts` (D88): **MIT OR Apache-2.0**, each file with the header of its
     neighbours (printed files get it from the generator; the JSON files through `REUSE.toml`). The wrappers import the elements by
     package name only (`paidia/element/define`, `paidia/loader`,
     `paidia/core` for types) and never a GPL file by a relative path; Biome's
     `noRestrictedImports` enforces it. The loader imports nothing of the framework: it declares
     its own types. The generators in `packages/adapters/gen` read the GPL element description and
     are GPL.
   - `packages/remote`: **AGPL-3.0-or-later** (its own `LICENSE`, an SPDX header in each file; a
     network service owes its source to its users). Keep it out of the `paidia` npm
     package.
   - Everything else: **GPL-3.0-or-later.** It may import the permissive layer.
   - `LICENSES/` holds exactly the five texts used; a new licence in the tree adds its text.
   - A new dependency or vendored file must be compatible with where it lands (a vendored file
     keeps its licence, noted in `REUSE.toml`; the permissive set takes none). For GPL code:
     MIT, BSD, Apache-2.0, LGPL, GPL-3.0, EUPL-1.2 (its appendix lists GPL-3.0), MPL-2.0, and
     permissive ones like them (ISC, Zlib, 0BSD, BSL-1.0, Unicode-3.0, CC0-1.0, Unlicense); for
     fonts also OFL-1.1, for data also the W3C Document licence (the author, 2026-12-02). EPL,
     GPL-2.0-only and any other: ask first.
   - A contribution is under its directory's licence, with `Signed-off-by` (`CONTRIBUTING.md`).

## Writing

All text, for people and for agents, follows `.claude/rules/writing.md`: concise, plain,
self-contained, no narration, ordered for the reader.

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
| `packages/protocol/` | the manifest, JSON-RPC and `playground/*`: types and validators; the pure-data layer (items, snapshots, Markdown, ANSI, `composeDocument`); `messages.ts`, the message catalogue type, English and `checkCatalogue`. MIT OR Apache-2.0 (D73) |
| `packages/core/` | the framework-free host: engine, frame host, client, router, editor, highlighting, registry, the model's snapshot store (`store.ts`, D79), `i18n.ts` (language, CLDR catalogue lookup, translator), `locales-gen.ts`, the language-server session (`lsp-session.ts`, `queries/`, `editor/`, D85) |
| `packages/frame/` | the sandbox frame and the worker's world |
| `packages/solid/` | the Solid front end: `createPlayground()`, `<Playground>` (its toolbar items one file each in `toolbar/`), item components, `messages.ts` (the translator), `playground.css` |
| `packages/element/` | the three custom elements as shells (`specs.ts`, `shell.ts`) and their implementations, `api.ts` (the documented API), `generated/` (the elements' interfaces and the Solid, Vue and Svelte types, printed), `upgrade.ts` and `static.css` (the static view, D80), the entries and their size budget; `loader.ts`, `chunks.ts`, `embed.ts`, `embed-build.ts`: the hash-checked load from a CDN and the one-script embed (D88) |
| `packages/testing/` | `paidia/testing`: a test server for a built directory and a handle on a playground, for browser tests from any project |
| `packages/markdown/` | the Markdown plugins (`remark`, `rehype`, `markdown-it`) and the Vite plugin over one fence transform (`fences.ts`); optional peers, typed structurally (D86) |
| `packages/static/` | `paidia/static`: `renderStatic`, `itemsToHtml`; pure strings, no DOM (D86) |
| `packages/adapters/` | `gen/` (the generators: `node packages/adapters/gen/write.ts --write` prints `docs/elements.md`, `custom-elements.json`, `html-custom-data.json`, `web-types.json`, the interfaces, the JSX and framework types and the wrappers' components), `react/` (`index.ts`, `server.ts` with `StaticCode`, `hooks.ts`), `preact/`; each `generated/` is printed and compared in tests. A wrapper imports only its framework, the generated types, `paidia/element/define` and the loader (D87). `react/`, `preact/`: MIT OR Apache-2.0; `gen/`: GPL-3.0-or-later |
| `locales/` | the translators' files and the shipped catalogues, `<tag>.json` (MIT OR Apache-2.0, D103); `en.json`, `en.notes.json` and `en.po` are generated from `messages.ts` (D103); a locale ships once a native reader approved it. The pseudo-locales `en-XA` and `ar-XB` are generated for tests, never files |
| `packages/worker/` | `serve()` and `stdioEndpoint()`, for workers written in TypeScript. MIT OR Apache-2.0 (D73) |
| `packages/themes/` | the twelve theme presets (`presets.ts`, `theme.ts`, `values.ts`), the generated `css/` and the builder page (`builder/`) |
| `packages/remote/` | the remote's supervisor: the wire on Node with `ws`, admission, limits, the jail (`bubblewrap.ts`, `cgroup.ts`, `jail/seccomp-gen.c`), `unsafeProcess`; `vm/` is the VM check's own tools. AGPL-3.0-or-later (D71) |
| `packages/build/` | `assemble` (a package's manifest; with `packages/protocol`, all a language package depends on, D77), `site` (a playgrounds directory, also from npm language packages), `npm-language` (a language as an npm package, D88), `verify` (a built site), `npm`, `npm-scoped`, `npm-workers` (the npm packages, D82: the full one, the scoped protocol, worker and remote, and the old workers' part), `npm-check` (golden lists in `npm-golden/`, `npm-budget.json`), `release-notes` (from `changes/`), `precompute`, `engines` (an engines directory), `cli` (the `paidia` command) |
| `packages/headers/` | headers as data (`headers.json`), rendered for `_headers`, nginx and Caddy (`none`: a host with no headers, D75); `cdnAdditions`, a page's policy for files from a CDN (D88) |
| `packages/serve/` | `serveDirectory`: a built directory served with its headers (D68) |
| `packages/conformance/` | the conformance kit and its echo fixture; `world-host` (`worker world`) and `remote-host` (a worker through a remote) |
| `tests/` | the Playwright specs on the echo fixture and test packages, their harness page (`pages/`, built as `packages.test-harness`), the sandbox's escape tables (`packages/escape/expected/<level>.json`, read by `escape-table.ts`), a hostile renderer (`packages/escape-renderer`) and the default's goldens (`golden/sandbox-default/`, held by `sandbox-default.ts`), `consumer/` (an Astro site that installs the npm package) and `consumers/vite/` (React and Preact pages, rendered on a server and hydrated) |
| `schemas/` | JSON Schemas generated from `packages/protocol`. MIT OR Apache-2.0 (D73) |
| `changes/`, `.github/workflows/release.yml` | change fragments for the release notes; the release workflow (written, never run, D82) |
| `biome-plugins/` | Biome GritQL rules: no literal text in the view (D81) |
| `docs/` | `plan.md`, `protocol.md`, `fences.md` (the fence notation), `guide.md` (adding a language), `elements.md` and `styling.md` (generated), `migrating.md`, `hosts.md` (serving a built directory), `remote.md` (engines on a server), `logo/` (the marks, and `make.py`, which writes them) |
| `templates/typescript/`, `templates/rust/` | the λ-calculus: complete packages (`lambda-template`, `lambda-template-rust`), the templates for new languages. 0BSD (D73) |
| `changes/` | one fragment per visible change, `changes/<slug>.md` (`changes/README.md`); the release folds them into the notes |
| `LICENSES/`, `REUSE.toml`, `CONTRIBUTING.md` | the licence texts, the licence of each path, how to contribute (D73) |

## Commands

Run inside the dev shell (direnv loads it; otherwise `nix develop -c <cmd>`). `menu` lists
them.

| Command | Does |
|---|---|
| `tests [file]` | Vitest unit tests |
| `lint` | Biome lint, then `tsc --noEmit` |
| `check` | every flake check: the gate before a commit |
| `up` | update `flake.lock` and `nix/inputs/flake.lock` (`nix flake update --flake ./nix/inputs` moves the second alone) and commit both with jj |
| `nix fmt` | format everything (a hook formats each edited file) |
| `node packages/core/locales-gen.ts --write` | regenerate `locales/en.json`, `en.notes.json`, `en.po` after a message key or note changes (a test holds them equal; `strings-gen.ts --write` does the table in `docs/styling.md`) |
| `node packages/themes/generate.ts --write` | regenerate `packages/themes/css/` after a token or preset change (a test holds them equal) |
| `node packages/protocol/write-schemas.ts` | regenerate `schemas/` after a protocol change |
| `node packages/adapters/gen/write.ts --write` | regenerate everything printed from `packages/element/api.ts` after changing it (docs, manifests, wrappers, types) |
| `paidia check <dir>` | check a built language package (also `exercises`, `precompute`, `compose`, `engines`, `worker world`, `headers`, `frames`, `site`, `verify`, `serve`, `theme`: `packages/build/cli.ts`); `--engines <dir>` or `--remote <url>` runs it through a remote |
| `paidia serve [<dir>] --engines <dir> --sandbox bubblewrap\|unsafe-process` | the built directory with its headers and a remote's engines on one port, or the remote alone with no `<dir>` (`--origin`, `--listen`, `--seccomp`, `--limits-file`; it prints its ticket secret once; only `unsafe-process` is loopback-only). The engine server is AGPL and not in the npm package |
| `node packages/remote/cli.ts <engines-dir> --unsafe-process` | the same remote on its own, for harnesses |
| `e2e [file]` | Playwright in three browsers; builds the templates' packages, the consumer site and the wrappers' site first (`PLAYGROUND_PACKAGES`, `E2E_CONSUMER`, `E2E_FRAMEWORKS` skip that); serves on four free ports unless `E2E_PORT` is set |
| `embed [file]` | Playwright on the one-script embed from two local origins (`tests/embed.spec.ts`), in three browsers |
| `node packages/build/npm-check.ts <tarballs> <node_modules> --update` | rewrite the npm packages' golden lists and size budgets after `nix build .#npm-tarballs` (D82) |
| `nix run .#logos` | rewrite `docs/logo/*.svg` from `docs/logo/make.py` |
| `node tests/sandbox-default.ts <dir> [--update]` | compare a built directory's frame documents and header files with the default's goldens (the `sandbox-default` check does it); `--update` rewrites them: only with the author's approval |
| `python3 .claude/hooks/test_hooks.py` | test this repo's agent hooks |

## Conventions

- TypeScript is strict and erasable; tests sit beside the code (`.claude/rules/typescript.md`).
- Validate untrusted data with `packages/protocol/schema.ts`, never zod.
- npm only updates `package-lock.json`; Nix installs `node_modules`. New packages must be
  at least 14 days old (`.npmrc`). Temporary exception, the author's of 2026-12-03: until
  2027-01-15, any version released before 2027 may be taken whatever its age (`before=` in
  the `.npmrc` files); versions released in 2027 keep the gate. On or after 2027-01-15, the
  `before=` lines, the dev shell's reminder and these notes go.
- Every Nix module opens with a header comment (`.claude/rules/nix.md`).
