# The plan's other parts, a record

The parts of the project's first plan that are no decision, as written from 2026-11-30 and not
maintained; where they say "this file", they mean that plan.

In-browser code playgrounds as a general framework. Ready-made languages are built on it, in
the repository `paidia-dev/languages` (D72). Any custom language plugs in through the same interface.
This file records the architecture, each decision with its date and reason, the research
behind it, and the open questions.

Written 2026-11-30 from the author's brief and two earlier playground implementations.
Decisions are numbered **D1, D2, …** and keep their numbers. A decision marked *(the author's, §9)* waits for their answer before anything is
built on it (§9).

## 1. Starting points

Two earlier implementations, built as parts of other sites, show what works:

| | A: four languages | B: OCaml cells |
|---|---|---|
| Containment | Workers on the page's own origin, under a path with its own CSP (`'unsafe-eval'`) | A worker in an `<iframe sandbox="allow-scripts">` (opaque origin, no `connect-src`). The page fetches the engine and hands it over as Blobs; `postMessage` shapes are checked on both sides. |
| Runtime | js_of_ocaml (OCaml, OxCaml); Effekt's Scala.js compiler; Koka's compiler on GHC's wasm backend | wasm_of_ocaml 6.5 toplevel, js_of_ocaml fallback chosen by feature probes |
| Editor | Full LSP: Merlin in js_of_ocaml; Effekt's own server; Koka's `koka-lsp-wasm` (needs SharedArrayBuffer, so the page is cross-origin isolated) | Types while typing from the toplevel's typechecker, plus a signature index |
| Highlighting | Hand-written tokenizers in the editor; Shiki with TextMate grammars on pages | Shiki on pages; a tokenizer in the editor |
| Other | Vi keys; one JSON-RPC message per `postMessage` | Fresh environment per run; a 5 s timeout restarts the worker; exercises with hidden checks; every cell tested in both runtimes under Node |

**Kept:** B's containment, whole (D5); B's wasm-first runtime with probes and fallback; A's
language servers and engine builds; CodeMirror in a shadow root; Node checks of every engine;
an escape test in the browser.

**Replaced:** hand-written tokenizers, by one TextMate grammar per language (D9); A's
same-origin engines, by the sandbox frame; Koka's SharedArrayBuffer stdin (D7).

## 2. Architecture at a glance

```
page (any site, its own CSP)                      sandboxed frame, one per language per page
┌──────────────────────────────────────────┐       <iframe sandbox="allow-scripts" src=".../frame/<policy>.<hash>.html">
│ <paidia-playground> or Solid <Playground>│       opaque origin, no network, its own CSP
│   editor: CodeMirror 6 in a shadow root  │       ┌──────────────────────────────────────────┐
│   output panes, driven by the manifest   │       │ frame script: checks every message,      │
│ core:                                    │ Port  │ starts the package's workers from Blobs, │
│   manifest loader, activation            │◀────▶│ answers their fetches from the handed-   │
│   engine registry: one per language      │       │ over files, relays JSON-RPC strings      │
│   JSON-RPC client: LSP + playground/*    │       │   worker "lsp"  (e.g. Merlin, wasm/js)   │
│   router across a package's workers      │       │   worker "run"  (e.g. toplevel, wasm/js) │
│   timeouts, restart, replay of documents │       └──────────────────────────────────────────┘
│   storage adapter                        │
└──────────────────────────────────────────┘
```

- A **language package** is a directory: `manifest.json`, a TextMate grammar, one or more
  workers, each with WebAssembly and/or JavaScript variants, plus the files they need (a
  standard library, `.cmi` files). Every file is named by its content hash (D2).
- Workers speak **JSON-RPC 2.0**: standard **LSP** for the editor, plus this repo's
  **`playground/*` methods** for running code and producing other outputs (D3, D4).
- The **page** never runs a package's code. It fetches the package (same origin, or an
  engine origin of its choice) and hands it to the frame.
- **Being built** (D108): a walled kernel that alone touches frames, ports, settings and
  markup; a model core with features; a module per declaration, each in
  `packages/element/modules.ts`. The default sandbox, protection by protection: D109.

## 3. Decisions

Each decision is a file beside this one, listed in [`docs/plan.md`](../plan.md).

## 4. Repository layout

```
flake.nix                 two inputs: nixpkgs and flake-parts (D70)
nix/inputs/               the partition's inputs and their lock (D70)
modules/                  dendritic: one concern per file; the library, the frame, the element, the
                          npm package and the test harness; templates/ the two templates'
                          packages; dev/ holds the dev shell, formatter and checks
packages/
  protocol/               types and validators (manifest, JSON-RPC, playground/* methods) and the
                          pure-data layer: items, snapshots, Markdown, ANSI, composeDocument (D67);
                          MIT OR Apache-2.0 (D73)
  kernel/                 behind its wall (D111): configure and settings, the catalogue,
                          registries, engines, frames, ports, admission, connections, the one
                          HTML sink; index.ts the browser entry, node.ts the Node entry
  core/                   the framework-free model on a kernel connection: editor,
                          highlighting, storage, graph layout, the language-server session
                          (`lsp-session.ts`, `queries/`, `editor/`; D85)
  frame/                  the frame documents, the worker's bootstrap and world
  sandbox/                the security switches, a directory each (D119): frame (the default's
                          policies), network, renderers; validators, page chunks, build and
                          verify rules, escape tables
  worker/                 serve() and stdioEndpoint(), for workers written in TypeScript;
                          MIT OR Apache-2.0 (D73)
  remote/                 the supervisor that runs a site's engines (D71); AGPL-3.0-or-later
  build/                  assemble (a manifest), site (a playgrounds directory), npm-language (a
                          language as an npm package, D88), verify (a built site), precompute,
                          engines (an engines directory), and cli (the `paidia` command)
  headers/                headers as data, rendered for _headers, nginx and Caddy (none: D75)
  serve/                  serveDirectory: a built directory served with its headers (D68)
  element/                <paidia-playground>, <paidia-output> and <paidia-items>: shells that
                          load their code near the viewport (D110); the API as data (D69); every
                          module a page can download, as data (modules.ts, D108); the loader and
                          the embed (D88; the loader MIT OR Apache-2.0)
  adapters/               the generators printed from the API, and the React, Preact, Vue,
                          Svelte, Solid and Angular wrappers (D87, D89, D127; the wrappers MIT OR Apache-2.0)
  markdown/               the remark, rehype, markdown-it and Vite plugins over one fence
                          transform (D86)
  static/                 renderStatic: a playground as HTML, no DOM (D86)
  themes/                 the theme presets, their CSS and the builder (D83)
  testing/                paidia/testing: a test server and a handle on a playground (D69);
                          under Node also the kernel's Node entry (D111)
  astro/                  the Astro integration, its Sätteri plugin and Playground.astro (D86)
  conformance/            the conformance kit and its echo fixture (0BSD, D73)
templates/typescript/     the λ-calculus on serve(): the template for a server in TypeScript
                          (package `lambda-template`); 0BSD (D73)
templates/rust/           the same in Rust: the template for a server built to WebAssembly
                          (package `lambda-template-rust`); 0BSD (D73)
templates/native/         the λ-calculus as a native command-line tool, run on a remote (package
                          `native-template`, D99); 0BSD (D73)
tests/consumer/           an Astro site that installs the npm package, as a consumer would
tests/consumers/vite/     React, Preact, Vue and Svelte pages rendered on a server and hydrated (D87, D89)
tests/consumers/angular/  an Angular page prerendered by Angular's build and hydrated (D89)
schemas/                  JSON Schemas generated from packages/protocol; MIT OR Apache-2.0 (D73)
LICENSES/, REUSE.toml     the licence texts and the licence of each path (D73)
tests/                    Playwright specs, their harness page and test packages; the tested
                          configurations and their golden lists (D108)
docs/                     plan.md, protocol.md, fences.md, guide.md (adding a language),
                          elements.md, styling.md and modules.md (generated), migrating.md, hosts.md,
                          remote.md, logo/
                          (the logos and make.py, which writes them)
private/                  notes about the projects that use this one (git-ignored)
```

Every ready-made language, and the repository's site, are in `paidia-dev/languages` (D72);
`languages/ocaml` and `languages/koka` there show OCaml's and Koka's glue. Templates in OCaml
or Haskell are not planned.

## 5. The Astro integration

`paidia/astro`:
- copies `packages.playgrounds` into the build under `base`;
- appends the header rules to the output's `_headers` (or writes nginx's or Caddy's file),
  rendered for the site's URL base; for `host: "none"` (D75) it writes none;
- adds Solid's hydration hash to a site with `security.csp`, serves the directory in the dev
  server, and verifies the built site (D68);
- exports the page additions (`frame-src`, `connect-src`) for the site's CSP.

**It must work after a site's own CSP-hash integration.**
- It adds no inline script or style.
- The frame documents' hashes are already in their own policies.
- It writes its rules after the site's `/*` rule, so that the hash placeholders stay the
  site's.

**A remark plugin** turns fenced blocks labelled with a package alias, with a `playground`
meta, into `<paidia-playground>`, highlighted at build time with the same grammar.

Built 2026-11-30 as `packages/astro`, typed structurally so the repository needs no `astro`
package. It appends its rules to the output's `_headers` instead of `public/_headers`.

## 6. Build order

1. **Skeleton.** Flake, dev shell, treefmt (Biome, nixfmt), node-modules, Playwright and
   `CLAUDE.md`.
2. **Protocol.** Types and schemas, written as `docs/protocol.md`; then the conformance kit
   against a stub server.
3. **Core and frame.** The sandbox host, router, editor with `textmate()`, the text and code
   renderers, and the header model.
4. **OCaml**, ported: the wasm/jsoo toplevel with Check/QCheck, and Merlin.
   Then `mkOcamlEngine`, its Node checks, the custom element, and the e2e escape tests.
   Done 2026-11-30 (D22).
5. **A toy language in TypeScript**, the second instance: a small untyped λ-calculus.
   - Outputs: normal form (on Run); reduction steps (stream); de Bruijn form (code, on change);
     syntax tree (tree, on demand for the selection); the term graph.
   - Then the Rust template, by building the same toy in Rust.
   Done 2026-11-30 (`templates/typescript`); the Rust template 2026-12-01 (`templates/rust`).
6. **Koka** (with D7's reactor), **Effekt**, **OxCaml**, **Haskell** (GHC, per D15); then
   D21's: JavaScript and TypeScript, Python, Rocq, Agda, Rust (check only). Done 2026-11-30
   (D23–D31). SQL, Prolog, Gleam, Lua, Standard ML, Typst and Scheme followed (D42–D48). Lean is not built (D21: every browser build needs threads).
7. **Solid front end, Astro integration, the site.** Done 2026-11-30; the site 2026-12-01 (D36).
8. **Storage.** Done 2026-11-30 (D16): adapters, share links, kept edits.
9. **Templates, the guide and the `new-language` skill.** Done 2026-12-01.
10. **The migration notes** (§7), kept current from step 4 on.
11. **The logic packages, from deduxit:** ordinary, linear and modal logic, λ-terms and calculi
    given as rule files. Done 2026-12-02 (D37).
12. **Engines on a remote** (D71): the wire and hosted workers (S1) done 2026-12-04; the jail (S3)
    2026-12-04; the page 2026-12-05; native engines 2026-12-07 (D99).
13. **The API overhaul:** the pure-data layer (D67), the built directory and serving (D68), the
    front end on one model (D69), the flake's partition (D70). Done 2026-12-04; D69's workers by
    role, lazy files and queries without a view are not built.
14. **The split** into `paidia` and `languages` (D72). Done 2026-12-04.

## 7. Notes for the projects that use this one

Kept outside this public repository (`private/`, git-ignored). Nothing in other repositories
is changed from here.

## 8. Does the interface fit a custom language? A prover as the test

A sequent prover (Rust → wasm, wasm-bindgen, crane) reads sequents (`A, A -o B |- B`) and JSON rule
files. It produces verdicts, proof trees, countermodels, λ-terms, truth tables, tableaux, proof
nets and exports.

| The prover | Interface | Fit |
|---|---|---|
| `describe()`, a self-describing list of calls | the manifest's `outputs`, written once from it | good |
| `read` errors `{code, kind, message, …}` | `publishDiagnostics` from a thin LSP layer (didOpen/didChange → `read`) | good; hover and completion optional |
| `prove`, `term`, `ordinary_model`, `ordinary_table` | outputs on `change` or `run`: tree, code (`language: "lambda"`), table, graph | good |
| proof trees as a stateful session (`start`, `apply`, `undo`) | items with `ref` and `actions`; `playground/action` | fits only because of `ref`/`actions`, which were added for it |
| `draw` returning SVG | `image/svg+xml` | good |
| `export_as` text, LaTeX, Typst, Rocq | code items | good; a "download" action is a host feature (O7) |
| no grammar, no editor today | a small TextMate grammar for sequents | new work for the prover, small |
| calls cannot be interrupted | host timeout → terminate and restart | good |

The JSON-RPC loop around wasm-bindgen exports is what the Rust template provides. The
interface needs nothing prover-specific. Built: D37.

## 9. The author's answers (2026-11-30)

1. **The package interface and output protocol (D2–D4): approved as written.**
2. **Haskell (D15): GHC only** (first "both"; changed the same day: "just go with GHC
   already, it doesn't really matter anyway").
   - `haskell` is GHC 9.14 on its WebAssembly backend, driven through the GHC API, with a
     small server of our own: diagnostics and hover types.
   - No MicroHs package. The first build still measures size, start, memory and Template
     Haskell, and records them here.
3. **The sandbox model (D5–D7): approved.**
   - One opaque frame per language per page.
   - No cross-origin isolation anywhere.
   - Koka's server is rebuilt as a reactor; if that fails, Koka gets compiler diagnostics
     only.
4. **Hosts with `X-Frame-Options: DENY` (D18): (a), `frame-ancestors 'self'` in the frame's
   CSP, with no host change.**
   - The author adds that the host is flexible if another solution makes a better whole.
   - Revisit if O4 fails in WebKit, or once the shared playground subdomain exists. Serving
     every site's frames from there (c) may then be the better whole, with one cache across
     sites.

## 10. Open questions (to settle while building)

- **O1. Answered 2026-11-30: yes,** by a prototype on GHC 9.12.4 (D7).
- **O2. Answered 2026-12-01: yes, but it is no better, so Merlin stays js_of_ocaml's** (D22).
  The unchanged language server compiles with wasm_of_ocaml 6.5.0 (`--effects=disabled`, the
  embedded interfaces through `--file`) and passes the kit, with a small entry script that waits
  for `playgroundReady`. Brotli: 2.29 MB (loader and interfaces 1.76 MB, module 0.53 MB) against
  js_of_ocaml's 2.23 MB; the interfaces are most of both. Under Node, to a first answer:
  WebAssembly 430 ms to start, then 18 ms to the first diagnostics; JavaScript 130 ms, then
  36 ms (about 450 against 165 ms). A warm hover or completion takes 0.19 ms against 0.28 ms.
  The 300 ms the module costs to start outweighs that, and the build links dummies for the unix
  primitives Merlin declares. Revisit if the interfaces shrink or a run of Merlin gets heavy.
- **O3. Answered 2026-11-30: yes.** With no headers, a `blob:` worker under the frame's
  meta policy can reach no network in Chromium, Firefox and WebKit (`tests/sandbox.spec.ts`).
  WebKit lets it open Cache Storage of the frame's own opaque origin, never the site's.
- **O4. Answered 2026-11-30: yes** (D18).
- **O5. Answered 2026-11-30: yes** for OCaml's, Koka's and the echo grammar. The
  conformance kit now translates every grammar strictly with Shiki's JavaScript engine and
  tokenizes each example; a rule it cannot translate fails the package. The editor's
  line-by-line adapter keeps up with typing in the e2e tests.
- **O6. Answered 2026-12-01** (D35): with `install-links=true` and `packageSourceOverrides`,
  tried on an Astro site with Solid (`tests/consumer`).
- **O7. Answered 2026-12-01** (D33): Vim's key bindings are in the editor, as an option;
  copy, download and full screen are left to sites.
- **O8. Host side done 2026-11-30.** The editor asks for `textDocument/semanticTokens/full`
  when the server offers it (`core/semantic-tokens.ts`) and marks tokens with the grammar's
  classes, plus `pg-t-type` and `pg-t-variable`. Which built-in servers offer them is per
  package (their D sections).
- **O9. Answered 2026-12-01: dagre stays; no d3-force.** dagre is 17.5 kB gzipped
  (15.8 kB brotli), loaded on a page's first graph only. Its layered layout draws the
  graphs packages give, trees and DAGs (syntax trees, desugarings, proof trees, term graphs),
  top-down and readable; a force layout adds nothing for them. A wide graph shrinks to at
  most three quarters of its size, then scrolls in its own box (D34).
- **O10. Answered 2026-11-30: yes,** on `6.3.2+ox`, once its runtime reads OxCaml's rigid-variable ids (D25).
- **O11. Done 2026-11-30.** The element loads `@codemirror/lsp-client` (and `marked`) on
  activation and dagre on the first graph: 215 kB gzipped before activation, down from 237 kB.
- **O12. Answered 2026-11-30:** a module worker started from a `blob:` URL in the opaque
  frame does not start in Chromium; Firefox and WebKit start it. Packages use classic
  workers (D23). Decided 2026-12-01 (D33): the frame does not bridge it.

## Sources

All seen 2026-11-30 unless dated otherwise. Local files are cited in the text.

**Output protocol**
- [P1] Jupyter messaging, spec 5.5: https://jupyter-client.readthedocs.io/en/stable/messaging.html
- [P2] rust-analyzer, LSP extensions: https://github.com/rust-lang/rust-analyzer/blob/master/docs/book/src/contributing/lsp-extensions.md
- [P3] LSP 3.17 specification (`$/` methods, `$/cancelRequest`, partial results): https://microsoft.github.io/language-server-protocol/specifications/lsp/3.17/specification/
- [P4] Compiler Explorer API (not re-read): https://github.com/compiler-explorer/compiler-explorer/blob/main/docs/API.md
- [P5] VS Code, notebook API and renderers: https://code.visualstudio.com/api/extension-guides/notebook
- [P6] dagre: https://github.com/dagrejs/dagre; d3-force: https://github.com/d3/d3-force

**Grammars and editor**
- [G1] `@codemirror/lsp-client` 6.3.1 (2026-11-16), from the npm tarball; repository: https://github.com/codemirror/lsp-client
- [G2] Shiki, regex engines and JS-engine compatibility: https://shiki.style/guide/regex-engines, https://shiki.style/references/engine-js-compat; `codemirror-shiki` 0.3.0 (2025-07-19) on npm
- [G3] web-tree-sitter 0.27.2 (2026-11-07) on npm; CSP for wasm: https://sqlite.org/wasm/doc/tip/csp.md
- [G4] Marijn Haverbeke on TextMate → Lezer (2025-01-05): https://discuss.codemirror.net/t/textmate-lezer-converter/8943
- CodeMirror view changelog (`cspNonce` 6.17.0, `setRoot` 6.2.0): https://github.com/codemirror/view/blob/main/CHANGELOG.md

**WebAssembly toolchains and isolation**
- [W1a] js_of_ocaml CHANGES (6.5.0, 2026-10-22; 6.4.0 OxCaml support and wasm toplevel): https://github.com/ocsigen/js_of_ocaml/blob/master/CHANGES.md
- [W1b] Announcement, js_of_ocaml/wasm_of_ocaml 6.4 (2026-06-23): https://discuss.ocaml.org/t/ann-js-of-ocaml-wasm-of-ocaml-6-4/18282
- [W1c] wasm_of_ocaml README (browser versions, effects): https://ocaml.org/p/js_of_ocaml/6.4.1/README_wasm_of_ocaml.html; ocaml.org, *wasm_of_ocaml: what changed since 6.1* (2026-04-16): https://ocaml.org/backstage/2026-04-16-wasm-of-ocaml-what-changed-since-6-1
- [W3c] GHC User's Guide 9.14.1, WebAssembly backend (JSFFI, `foreign export javascript`): https://downloads.haskell.org/~ghc/latest/docs/html/users_guide/wasm.html
- [W4] Scala.js, WebAssembly backend (stable since 1.22): https://www.scala-js.org/doc/project/webassembly.html
- [W5a] Chromium extensions group, sandboxed frame not cross-origin isolated (2021-09-30): https://groups.google.com/a/chromium.org/g/chromium-extensions/c/lR1th8cacSk
- [W5b] web.dev, *Making your website cross-origin isolated*: https://web.dev/articles/coop-coep
- [W5c] Chrome, Document-Isolation-Policy (2025-05-01): https://developer.chrome.com/blog/document-isolation-policy
- [W5d] Mozilla standards position #1074 (2026-08-05); WebKit standards position #399 (2026-09-26): https://github.com/mozilla/standards-positions/issues/1074, https://github.com/WebKit/standards-positions/issues/399

**Haskell**
- [H1] Haskell Discourse, *GHC now runs in your browser* (2025-10-25, with replies to May 2026): https://discourse.haskell.org/t/ghc-now-runs-in-your-browser/13169
- [H2] ghc-in-browser: https://haskell-wasm.github.io/ghc-in-browser/, https://github.com/haskell-wasm/ghc-in-browser
- [H3] MicroHs in the browser: https://microhs.org/web-mhs/
- [H4] MicroHs, docs: https://github.com/augustss/MicroHs/blob/master/doc/MicroHs.md

**Integrated with W8, W10 and W15 (2026-12-06).** Measured on the merged tree: `run` 66.4 kB
(target 48), `parts` 68.1, `upgrade` before any block is near 18.8 (main's ceiling 19.0), `define`
8.0 (main 8.2). The catalogue is handed the renderers check by the registry, so the `upgrade` row
is 10.8 kB. Consent tightens along `site`, `notice`, `ask` after the freeze; `configure({
defaults })` stays changeable after it (it only chooses how much a page draws).
