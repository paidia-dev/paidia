---
name: new-language
description: Makes a programming language playable in the browser with the Paidia framework (an editor with diagnostics, hover and completion, a Run button, and other outputs, sandboxed). Use when asked to add a playground, a browser editor or an in-browser runner for a language, from the Paidia repository or from the language's own project.
---

# Make a language playable

Follow these steps in order. Two documents of the Paidia repository (`github.com/paidia-dev/paidia`) go with
them: the route, [`docs/guide.md`](https://github.com/paidia-dev/paidia/blob/main/docs/guide.md), and the
protocol, [`docs/protocol.md`](https://github.com/paidia-dev/paidia/blob/main/docs/protocol.md). They are long, so
read them in parts: the guide up to the end of its section 1 before step 1 below; its section 2 and the protocol's
sections 1 to 3 before step 2, once the route is chosen; any other section where a step names it. Working in another project? Copy this skill into its `.claude/skills/`.

## 1. Find the route

1. Find what runs the language in a browser, with no network, on one core (a build that
   needs threads runs in some places only, so it needs a second variant without them:
   `requires` in the protocol), and with no WebAssembly feature some browser lacks (JSPI, say) unless a variant
   without it falls back: a WebAssembly build (preferred) or a JavaScript build. Check the toolchain's current
   docs and releases; never rely on memory.
2. Find what can answer the editor: the language's own server built the same way, or its
   checker behind a small LSP layer.
3. Find the ready-made package on the nearest route in `paidia-dev/languages` (its
   `docs/guide.md` has the table of routes) and read it beside the template: its build, its
   workers, its decision among [Paidia's](https://github.com/paidia-dev/paidia/tree/main/docs/decisions).
4. List what the readers should see besides Run (an intermediate form, a desugaring, a
   tree, a graph, goals, the steps of a run). Each becomes an output with a trigger: `run`, `change` or `demand`. A `change` output
   answers `error` with its reason when the text cannot be produced from (protocol §5.2).
   Declare the optional additions the language needs (protocol §7.1): `takes` for an output
   that reads stdin or arguments, `options` for a choice, `follow: "cursor"`, `session: true` for
   an output that keeps its environment between runs, manifest `project` and `l10n`.
   `serve()` hands them to the handler as `ctx.stdin`, `ctx.argv`, `ctx.options` and
   `ctx.session` (and calls `reset` and `release`). A program that reads standard input while it
   runs asks the reader with `ctx.input()` (JSPI around the runtime's blocking read); a
   host without the feature `input` gets the lines of `stdin` instead.
5. Check every file's licence; the package's `license` in `source.json` names each. Say plainly if a part is missing or blocked, and ask before
   choosing a route that drops a promised feature.

## 2. Start from the template

1. Copy a template (the λ-calculus) into the project as `playground/`: the directory, or in an empty one
   `nix flake init -t github:paidia-dev/paidia#typescript` (`#rust`, `#native`). Each is a project of its own, and
   its `README.md` has the commands that build and check it. Run them before you change anything.
   - `templates/typescript/` for a server in TypeScript. Replace `src/lambda.ts` with calls
     into your compiler; keep `src/server.ts`'s shape:
     `serve({ diagnose, hover, completion, produce })`.
   - The templates are 0BSD: set the copy's `license` to its own. `@paidia/worker` and
     `@paidia/protocol` are MIT OR Apache-2.0.
   - `templates/rust/` for a server in Rust, and the pattern for any language that compiles
     to WebAssembly. Replace `src/lambda.rs`; keep `src/server.rs` (JSON-RPC by hand) and
     `glue.js`; `build.ts` and `flake.nix` are the build.
   - `templates/native/` for a toolchain that cannot run in a browser: its compiler or
     interpreter runs on a remote the site operates (`docs/guide.md` §7). Change the tool and the
     steps in its `flake.nix`; the step that `check` names must not run the reader's program. For
     what `exec` cannot show (the steps of a run, tables, an answer while typing) write a worker of
     your own (`command`, §7); for an existing language server use `lsp`.
   - `languages/logic/` in `paidia-dev/languages` is a larger example of the first: a
     server in TypeScript on an existing library built to WebAssembly (deduxit), with sessions
     behind `ref` and `actions`, and one build for five packages that differ by `config.json`.
2. For a server in another language, write `handle(message)` in that language and a few
   lines of JavaScript glue (`docs/guide.md` §2).
3. Bundle each worker into one classic script.

## 3. Grammar, examples, manifest

1. Write or adopt a TextMate grammar; conventional scope names.
2. Write three or more examples with `.expected` output, one an error with
   `"status": "error"`.
3. Fill in `source.json`: id, aliases (code-fence labels), extensions, workers and variants
   (`probes` for WebAssembly features, `policy` `wasm` unless the runtime evaluates
   JavaScript), outputs: here alone, with a function in `serve()` for each.
4. If an exercise's tests can run in the language, give them an output of its own with `tests: true` and an
   example with a `tests` file that passes them (`docs/guide.md` §2, "Tests"; the TypeScript template has one).
5. If the language's code can use a file beside it (an include, a module, data), read
   `document.files` where the code runs. Say `"readsFiles": true` in `source.json` once the language server marks no
   code as wrong for using one, and give an example `files`, and the kit the option `documentContext` if the
   server reads them (`docs/guide.md` §2).
6. If a program of the language can wait (a timer, an `await`), give the kit one as the option `waits`,
   unless an example does. Runs at the same time must not mix: give each its own state, or begin
   one when the one before has ended (`docs/guide.md` §2).
7. Mark a file of some MB that most programs do without `{ "path": …, "lazy": true }`: the page downloads it
   at the worker's first `fetch` of it (`docs/guide.md` §3).

## 4. Build and check

1. Build the package with the template's commands. In a build of your own: `paidia package <build-dir> <out-dir>`, or in a flake with `lib.mkLanguage` and
   `lib.checkLanguage` (`docs/guide.md` §5).
2. Run the check until it passes: `paidia check <out-dir>`, or `nix build .#checks.<system>.<name>`. It names
   each failure. `paidia` is the command of the
   npm package `@paidia/core`: in a project that has not installed it, run
   `npx @paidia/core check <dir>`, never `npx paidia`, which asks the registry
   for a name this project does not hold.
3. Fix what it reports; never weaken the check.

## 5. Try it in a page

1. Add the package to a site with `paidia.languages.<id>.package`. In `paidia-dev/languages`,
   wire it in as that repository's `docs/guide.md` ("In this repository") lists: the module,
   `packages.playgrounds`, the site, the e2e packages and a spec, the docs.
2. Open a page with `<paidia-playground language="<id>">`. Run, hover, and introduce an
   error. Try Chromium, Firefox and WebKit. A language's own project tests it in a browser with
   `@paidia/core/testing` (docs/guide.md, "Browser tests of your package").

## 6. Report

Say what works, what does not, the download size (brotli), and every decision with its reason.
