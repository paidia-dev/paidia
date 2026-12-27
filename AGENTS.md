# AGENTS.md

Instructions for coding agents working in this repository. People start with `README.md`;
how the code is built is in `docs/architecture.md`, how to contribute in `CONTRIBUTING.md`.

<!-- Maintainers: keep under 200 lines (Claude Code's guidance, code.claude.com/docs/en/memory,
checked 2026-12-27). Area conventions go in .claude/rules/, procedures in .claude/skills/.
Block comments like this one are stripped before an agent sees the file. -->

## What this is

**Paidia** is a framework for code playgrounds in the browser. A **language package** (a manifest, a
TextMate grammar, and workers that speak LSP plus `playground/*` methods) runs in a sandboxed frame on
the reader's page. It works on any static site or app. React, Preact, Vue, Svelte, Solid and Angular have a wrapper
each, Astro an integration.

This repository holds no real language. The ready-made ones (OCaml, Python, Rust, Rocq and some sixty
more) and the demo site are in `paidia-dev/languages`, built on this framework (D72). The tests here use the
echo fixture, the test packages and the templates.

A name such as D72 is a decision: `docs/decisions/D72.md`, with its reason. `docs/plan.md` lists them all.

## How to work here

1. **Read before you change:** the file's header, the decisions it cites, and the rule of its area
   ("Rules by area" below). Change the structure of a file only once you know why it is so. Look first whether what is
   asked for exists already (`rg` in `docs/`), and say so if it does, or if the request rests on something untrue.
2. **Prove the change as you go** with `tests <file>`, and with `e2e <spec>` where only a browser shows it.
3. **Fix every text the change makes wrong, in the same commit** (a printed one in the last, rule 1): README, `docs/`, comments, module headers,
   this file, rules, skills. Find them with `rg <name>`, not from memory; `.claude/rules/writing.md` lists the
   texts that repeat a list. A change that a user of the packages sees also gets `changes/<slug>.md`
   (`changes/README.md`).
4. **Print what is printed.** A command writes many files from the code: pages of `docs/`, `schemas/`,
   `locales/en*`, the themes, the wrappers' `generated/`, the golden lists. Never edit one by hand:
   `.claude/rules/printed.md` names each file, its source and its command.
5. **Before a commit** run `nix fmt`, `lint` and `tests` (about a minute together).
6. **Before the work is done** run `check` once, in the background: it takes about 20 minutes when much
   changed. Judge it by its own exit code, never through a pipe.
7. **Report** what changed, what you ran with its result, what you left, and whether `paidia-dev/languages` must move
   its lock (D72 lists what it depends on).

## Hard rules

1. **Jujutsu, never a git write.** Commit with `jj commit -m "area: subject" PATHS…`, never
   `jj new -m`. A machine-wide hook signs commits. The line `Signed-off-by` is for contributors from outside.
   - The subject is lower case after the colon and says what holds now: `kernel: roles are checked in full`.
   - One theme per commit. Fold a fix to an earlier commit of the same work into it (`jj squash --into
     <change>`, or `jj absorb --into '<your first change>::@-'`, never without `--into`), so that no commit only
     formats or repairs the one before.
   - Printed files go alone in the last commit, `gen: regenerate printed files`.
2. **Never push, move a bookmark, publish or deploy** unless the author asks in this
   session. The remote is `git@github.com:paidia-dev/paidia.git`.
3. **This repository is public.** In a tracked file or a commit message, name the author's other projects only
   if they are public repositories meant for anyone to use (a flake input, say). Never name their
   sites, private projects, people, a local path, or a particular conversation; state a standing decision in its
   own terms. Notes for the projects that use this one go in `private/` (git-ignored). Change nothing outside this repository.
4. **Work through the plan without asking** (the author, 2026-11-30). Take its next step
   and any fix-up as soon as it is ready. Choose the best current, idiomatic solution, also
   over a small detail of a request or brief, and say where you differ; research when unsure.
   - Record each decision as a new file, `docs/decisions/D<n>.md`, under the next free number, with its date and
     reason. A decision is a choice that a later reader could undo without knowing why: a public name, a default,
     a wall, a format. One it changes gets a paragraph that starts with **Amended** in its own file (D144). What
     follows an existing pattern, and a new dependency, get their reason in the commit.
   - Decisions are soft: one gives way to a design that is clearly better for modularity, usability or
     security (the author, 2026-12-15). Never so a sandbox row, a golden, a licence or an outward act.
   - Beyond what rules 5 and 7 and `.claude/rules/protocol.md` name, ask only before reversing the author's own
     decision, or taking an outward action not asked for.
5. **The default sandbox is not negotiable.** With `sandbox` unset, the default is D109's
   table, as built, decided protection by protection by the author's rule. Among its rows: the frame is
   `sandbox="allow-scripts"`, never `allow-same-origin`; no network from a frame or worker; nothing runs
   without the reader's action.
   - Changing a row, adding or widening a switch, or editing or moving a default golden or escape table needs
     the author's approval.
   - A site lowers it only through `configure({ sandbox })` and the matching build flags (D105); never
     from Markdown, an attribute, a manifest, an index, a message or the URL. Foreign code always runs at the
     default.
   - Every switch keeps its escape tests in three browsers. Examples, templates, snippets of the docs and test pages use
     the default: a lowered sandbox appears only in its switch's own tests and in `docs/sandbox.md`.
   - A page's policy is strict and sent as a header: no `style` attributes, inline scripts only by hash, never
     `'unsafe-eval'` or `'wasm-unsafe-eval'` (these only in the sandbox frame's own).
6. **No language name in the core, frame or UI** (D1).
7. **Licences by part** (D73): MIT OR Apache-2.0 everywhere, AGPL-3.0-or-later for `packages/remote`, 0BSD for
   `templates/` and the echo fixture. Before you add a dependency or a vendored file, read
   `.claude/rules/licences.md`: it lists what is allowed where. Anything else: ask first.

## Rules by area

`.claude/rules/` holds each area's conventions. Claude Code loads a rule when you open a file it covers; with
another tool, read it before you change one.

| Rule | Covers |
|---|---|
| `typescript.md` | all TypeScript: designing a change, the layers, dependencies |
| `kernel.md`, `views.md`, `wrappers.md` | the walls of the kernel and the model; the views and the words in them; the frameworks' wrappers |
| `sandbox.md`, `switches.md`, `reader-press.md`, `embed.md` | containment: the default; its switches; what starts a program and what a server gets; the loader and the embeds |
| `protocol.md` | the protocol, the worker library, the conformance kit |
| `tests.md` | which tests to write, and in which browsers |
| `nix.md` | the flake's modules |
| `writing.md`, `printed.md` | every text a person reads; the files that a command prints |
| `licences.md` | new files, dependencies, vendored files |
| `claude-infra.md` | this file, the rules, the skills, the hooks |

To make a language playable, follow the skill `.claude/skills/new-language/SKILL.md`; to move dependencies and tools to
newer versions, `.claude/skills/update-framework/SKILL.md`.

## Layout

What one file holds is in its header comment, and the reason in the decision it cites. The layers, their
walls and the tables a feature adds rows to are in `docs/architecture.md`.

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
| `docs/` | the documents for people, a page per reader (README's table) |
| `docs/decisions/` | a file per decision, and `background.md`, the first plan's other parts (D144) |
| `changes/` | a fragment per visible change, for the release notes, and at times `changes/release.md`, the text that opens them (D82) |
| `.github/workflows/` | the release workflow, never run (D82) |
| `biome-plugins/` | the repository's own lint rules in GritQL, with their tests |
| `LICENSES/`, `REUSE.toml`, `CONTRIBUTING.md`, `SECURITY.md` | the licence texts, the licence of each path, a contributor's start (D73), how a hole is reported (D250) |

## Commands

Run them inside the dev shell (direnv loads it; otherwise `nix develop -c <cmd>`). `menu` lists its own.
`<command> [file]` runs that file alone.

| Command | Does |
|---|---|
| `tests [file]` | the unit tests (Vitest) |
| `lint` | Biome, then `tsc` twice: the second time for the Angular wrapper, the only code with decorators (D127) |
| `nix fmt` | format everything; a hook formats each file you edit |
| `e2e [file]` | Playwright: Chromium runs every test, Firefox and WebKit those tagged `@cross-browser`. `--project <browser>` narrows it. It builds the templates' packages and the consuming sites first; `PLAYGROUND_PACKAGES`, `E2E_CONSUMER` and `E2E_FRAMEWORKS` skip that. Runs in two workspaces do not meet; in one workspace run one at a time, since each writes `.cache/e2e` anew |
| `embed [file]` | Playwright on the two embeds, in three browsers |
| `configurations [file]` | which files each tested page loads, against the golden lists, in three browsers |
| `check` | every flake check, side by side: the gate. The browser tests are checks of their own (`e2e-<browser>-<i>`, `e2e-sites`, `e2e-docs`, `e2e-remote`, `embed`, `configurations-<browser>`). A check runs again only when a file it reads changed; to repeat one: `nix build .#checks.x86_64-linux.<name> -L` |
| `mutate [files]` | mutation testing (StrykerJS): run it on the package whose tests you changed; slow, never in `check` |
| `up` | update both locks and commit them with jj. Afterwards run `tests packages/build/release-workflow.test.ts` (Node.js or npm moved) and `check` (`playwright-version` fails when nixpkgs' Playwright moved, `brotli-decoder` when brotli or clang did); each says what to change |
| `paidia <command>` | the framework's own command; `paidia --help` lists all, `docs/cli.md` is the reference. A command is a row of `COMMANDS` in `packages/build/cli.ts` (D142) |
| `node packages/remote/cli.ts <engines-dir> --jail unsafe-process` | the remote's program (`paidia-remote`); `--site <dir>` serves a built site beside it |
| `python3 .claude/hooks/test_hooks.py` | test this repository's agent hooks |

## Status

What `check` builds and tests is built. Decided and not built: `frameSite`, the frames on another site
(D105, D109); for a remote: resume, warm pools, tickets in the page, gVisor, an OCI image (D71); the jail's
check of a native language server (D99). Next is 1.0.0: publishing is the author's (D102).
