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
- for a remote: resume, warm pools, tickets in the page, gVisor, an OCI image
  (D71); the jail's check of a native language server (D99).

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

A row is one short line: what one file holds is in its header comment, and the reason in the
decision it cites. The layers, their walls and the tables a feature adds rows to are in
`docs/architecture.md` and `.claude/rules/typescript.md`. The licence is MIT OR Apache-2.0
where a row names no other.

| Path | What |
|---|---|
| `flake.nix`, `modules/` | the Nix flake, one concern per module; `modules/templates/` and `modules/dev/` are the partition `full` (D70, `.claude/rules/nix.md`) |
| `nix/inputs/` | the partition's inputs and their lock (D70) |
| `packages/protocol/` | the wire: the manifest, JSON-RPC, the methods, the items and the validator (D77, D133). The root `public.ts` lists its names by hand; `internal.ts` is outside semver (D150) |
| `packages/data/` | pure data over the protocol: fences, notes, attributes, snapshots, items as HTML, the message catalogue; also `@paidia/data` |
| `packages/kernel/` | all that touches an engine, a frame, a setting or markup, behind a wall: outside code imports only `index.ts` (D111, D141) |
| `packages/sandbox/` | the default sandbox (`frame/`) and a directory per switch that changes it (D119, D134) |
| `packages/frame/` | the sandbox frame and the worker's world (D5, D6) |
| `packages/core/` | the model without a framework, its features, the editor, the controls as data and the translations (D137, D117, D138, D116, D103) |
| `packages/view/` | the views in plain DOM and the default sheets (D118, D126) |
| `packages/element/` | the custom elements, the API and the modules as data, the build, the loader and the embeds (D139, D69, D101) |
| `packages/adapters/` | a wrapper per framework (D87, D127), `shared/`, what they all run (D219), and `gen/`, which prints every generated file |
| `packages/astro/`, `packages/markdown/` | the Astro integration; the Markdown and Vite plugins over one fence transform (D86) |
| `packages/static/` | a playground as HTML, with no DOM (D86) |
| `packages/themes/` | the theme presets and the builder page (D83) |
| `packages/testing/` | helpers for browser tests, for any project (D69); a test opens its pages with `openPage`, since WebKit loses a `page.goto` now and then |
| `packages/worker/` | the library for a worker written in TypeScript, `serve()` (D77) |
| `packages/remote/` | the server that runs a site's engines in jails (D71, D142, D156, D239). AGPL-3.0-or-later |
| `packages/build/` | the `paidia` command (`COMMANDS` in `cli.ts`) and what it runs, the npm packages and their checks, the API baseline `api-golden/` (D67, D148, D195) |
| `packages/headers/`, `packages/serve/` | headers as data, rendered per host; a built directory served with them (D68, D75) |
| `packages/conformance/` | the conformance kit and `startPackage`, under semver (D20, D155); its echo fixture is 0BSD |
| `locales/` | the translators' files and the 27 shipped catalogues; a locale ships once an agent other than its translator checked it (D103) |
| `schemas/` | JSON Schemas printed from `packages/protocol` |
| `tests/` | the Playwright specs, their pages and packages, the golden files (`golden/`), and the sites that install the npm packages (`consumer/`, `consumers/`) |
| `templates/` | the λ-calculus as three projects to copy, each with a flake of its own, which this repository builds too: `typescript/`, `rust/` and `native/` (D32, D99, D212). 0BSD |
| `docs/` | the documents for people, a page per reader (README's table). Printed: `plan.md`, `elements.md`, `modules.md`, `sizes.md`, `cli.md` |
| `docs/decisions/` | a file per decision, and `background.md`, the first plan's other parts (D144) |
| `changes/` | a fragment per visible change, for the release notes (D82) |
| `.github/workflows/` | the release workflow, never run (D82) |
| `biome-plugins/` | the repository's own lint rules in GritQL, with their tests |
| `LICENSES/`, `REUSE.toml`, `CONTRIBUTING.md`, `SECURITY.md` | the licence texts, the licence of each path, a contributor's start (D73), how a hole is reported (D250) |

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
| `node packages/themes/generate.ts --write` | regenerate `packages/themes/css/` after a token or preset change (a test holds them equal; `node packages/core/tokens-gen.ts --write` does the defaults in the view's, the editor's and the static view's sheets, the token roles' colours in `core/editor.css` and `element/static.css`, the view's rules for an output's items in `element/static.css`, after a change of one in `view/`, and the table in `docs/styling.md`) |
| `node packages/protocol/write-schemas.ts` | regenerate `schemas/` after a protocol change (a method's schemas are its row's; `methods.v1.json` holds those with no file of their own) |
| `node packages/build/template-locks.ts <tarballs>` | after `nix build .#npm-tarballs`: move the templates' `@paidia/*` to the repository's version, and write their npm locks (D212); after a new version or a changed dependency of a published package |
| `node packages/adapters/gen/write.ts --write` | regenerate what is printed from `packages/element/api.ts` and `modules.ts` (docs, manifests, wrappers, types), from the first lines of `docs/decisions/` (`docs/plan.md`), from the rows of `packages/protocol/methods.ts` (the tables of methods and the members of a run in `docs/protocol.md`), from `SWITCHES` in `packages/adapters/gen/switches.ts` (the table of what can be turned off in `docs/playgrounds.md`) and from `COMMANDS` in `packages/build/cli.ts` (`docs/cli.md`), after changing one |
| `node packages/element/sizes.ts <dir> [--write\|--check <graph>]` | the size report, with each change against `docs/sizes.md`; `<graph>` is what `build.ts <dir> <graph>` writes; the file's header has the rest (D131, D135) |
| `paidia <command>` | the framework's command: `check`, `exercises`, `site`, `pages`, `headers`, `verify`, `serve`, `engines`, `theme` and the rest. `paidia --help` lists them, `paidia worker --help` a group's, `paidia <command> --help` describes one, `paidia --version` prints the version, and `docs/cli.md` is the same reference, printed from `COMMANDS` in `packages/build/cli.ts` (a command or an option is a row there, D142) |
| `paidia-remote`, here `node packages/remote/cli.ts <engines-dir> --jail unsafe-process` | the remote's program, of `@paidia/remote` (AGPL); `--site <dir>` serves a built site beside it. A setting is a row of `SETTINGS`, a limit one of `LIMITS` or `JAIL_LIMITS` |
| `node packages/remote/docs-gen.ts --write` | regenerate the tables of `docs/remote.md` after a setting, a limit or a command of the remote changes (a test holds them equal) |
| `e2e [file]` | Playwright: Chromium runs every test, Firefox and WebKit the ones tagged `@cross-browser`, in one go (`--project <browser>` or `--shard=<i>/<n>` narrows it, as the gate's checks do); builds the templates' packages, the consumer site and the wrappers' site first (`PLAYGROUND_PACKAGES`, `E2E_CONSUMER`, `E2E_FRAMEWORKS` skip that); serves on ten free ports unless `E2E_PORT` is set |
| `embed [file]` | Playwright on the one-script embed and the framed embed from local origins (`tests/embed*.spec.ts`), in three browsers |
| `configurations [file]` | the tested configurations in three browsers (`tests/configurations.spec.ts`, `checks.configurations-<browser>`): files per phase against the golden lists; prints each page's bytes; `UPDATE_GOLDEN=1 configurations --project chromium` rewrites the lists |
| `node packages/build/npm-check.ts <tarballs> <node_modules> --update`, `node packages/build/api-surface.ts <tarballs> --update` | after `nix build .#npm-tarballs`: rewrite the npm packages' golden lists and size budgets (D82, D148); move the API baseline `packages/build/api-golden/` after a meant change, then read its diff (D102) |
| `node packages/build/npm-staged.ts <tarballs> <tag>` | compare what waits on npm for a release, and its draft on GitHub, with what is built at its tag, before approving and publishing them: the author's, logged in to npm and `gh` (D102) |
| `nix run .#logos` | rewrite `docs/logo/*.svg` from `docs/logo/make.py` |
| `node tests/sandbox-default.ts <dir> [--update]` | compare a built directory's frame documents and header files with the default's goldens (the `sandbox-default` check does it); `--update` rewrites them: only with the author's approval |
| `mutate [files]` | StrykerJS mutation testing of the unit tests over the files (default: all of `packages/`); slow, never in `check`: run it on the package whose tests you changed |
| `python3 .claude/hooks/test_hooks.py` | test this repo's agent hooks |

## Conventions

Each area's are in `.claude/rules/`: `typescript.md` (code, tests beside it, the age a new npm
package must have), `nix.md`, `protocol.md`, `sandbox.md`, `tests.md`.
