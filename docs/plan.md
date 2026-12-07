# Paidia: the plan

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

### D1. One interface; the five languages are instances (2026-11-30)
The UI knows only the manifest and the protocol. No language name appears in the core, the
UI or the frame. Reason: the author's first requirement. A test enforces it: a grep check over
`packages/` for the built-in language ids.

### D2. The manifest (2026-11-30) *(the author's, §9)*
A JSON document with a published JSON Schema (`schemas/manifest.v1.json`). `mkLanguage`
writes it, computing the sizes and hashes; the author of a package writes only the source
parts. Sketch:

```ts
interface Manifest {
  manifest: 1;                       // schema version; additive changes keep 1
  id: string;                        // "ocaml", "sequents"; [a-z][a-z0-9-]*
  name: string;                      // "OCaml"
  version: string;                   // the package's own version
  aliases: string[];                 // code-fence labels: ["ml", "ocaml"]
  extensions: string[];              // [".ml", ".mli"]
  grammar: { scopeName: string; path: string; embedded?: string[] };  // TextMate (D9)
  editor?: {
    comments?: { line?: string; block?: [string, string] };
    brackets?: [string, string][];
    indentUnit?: string;
    module?: string;                 // optional CodeMirror LanguageSupport module (D9)
  };
  workers: WorkerDecl[];             // usually one or two
  outputs: OutputDecl[];             // what the UI can show before activation
  examples: { name: string; path: string; expected?: string }[];
  license: string;                   // SPDX; the frame credits it
}

interface WorkerDecl {
  id: string;                        // "lsp", "run", or one id for a single-worker package
  serves: ("lsp" | "outputs")[];     // the router (D4) sends each method to its worker
  variants: Variant[];               // tried in order; the first whose probes pass is used
}

interface Variant {
  runtime: "wasm" | "js";
  entry: string;                     // the worker script, by content hash
  files: { path: string; hash: string; bytes: number; compressed: number }[];
  probes?: ("gc" | "exceptions" | "exnref" | "tail-calls" | "jspi" | "simd" | "memory64" | "threads")[];
  policy: "wasm" | "eval";           // which frame it needs (D6)
  module?: boolean;                  // module worker vs classic
}
```

- **Sizes** are the compressed bytes of the variant the reader's browser would take. The
  activation button says "Activate OCaml (2.8 MB)" from them before anything downloads (D12).
- **Isolation** is not a manifest field. The sandbox frame cannot be cross-origin isolated
  (D7), so no package may require SharedArrayBuffer.

### D3. Editor intelligence: standard LSP over JSON-RPC (2026-11-30)
One JSON-RPC message per `postMessage`, as a string. the earlier convention, and the shape
of `vscode-jsonrpc/browser`'s `BrowserMessageReader`/`Writer`.
- The client is `@codemirror/lsp-client` 6.3.1 (2026-11-16). It covers diagnostics, hover,
  completion, signature help, definition, references, rename and formatting [G1].
- It has **no semantic tokens** [G1]. The core adds a small CodeMirror extension for
  `textDocument/semanticTokens/full`, mapping token types onto the same classes as the TextMate
  scopes (D9).
- Its GitHub repository was archived 2026-04-15 and moved to code.haverbeke.berlin. npm
  releases continue [G1]. Watch this; the transport interface is three functions, so swapping
  clients is cheap.

### D4. Outputs: `playground/*` methods on the same connection (2026-11-30) *(the author's, §9)*
rust-analyzer's model [P2]: tool-specific methods under a prefix, negotiated through
`experimental` capabilities.
- Not `$/…`: LSP lets a receiver ignore `$/` methods [P3].
- One server per language serves both the editor and the outputs. A package may still split
  them over several workers, and the router hides that.

**Negotiation.** `initialize` carries `capabilities.experimental.playground = { version: 1,
kinds: [...] }`, the item kinds the host renders. The server answers with
`experimental.playground = { version: 1, outputs: OutputDecl[] }`. The conformance kit checks
that this matches the manifest.

```ts
interface OutputDecl {
  id: string;                         // "run", "check", "desugar", "ir", "graph"
  title: string;                      // the tab's label
  triggers: ("run" | "change" | "demand")[];  // Run button / debounced edits / on request
  needs?: "selection" | "position";   // for "demand" outputs: run on the selection
  timeoutMs?: number;                 // default 5000 for "run", 2000 for "change"
  kinds: string[];                    // item kinds it may produce
}
```

**Methods.**

| Method | Direction | Meaning |
|---|---|---|
| `playground/produce` | request | Params: `{ output, textDocument, trigger, range?, context? }`. The response comes when the output is complete: `{ status: "ok" \| "error", items? }`. |
| `playground/items` | notification, server → host | `{ request: <id of the produce request>, items: Item[] }`, streamed while the request runs |
| `$/cancelRequest` | notification | LSP's own. The server answers the request with `RequestCancelled` (-32800). |
| `playground/action` | request | `{ output, item, action, args? }` from a button an item offers (below). Answered like `produce`. |
| `playground/release` | notification | `{ refs }`: the host dropped items that held server-side state |
| `playground/reset` | request | Forget sessions and environments; the next run starts fresh |

- **`context`** carries the page author's hidden files:
  `[{ name, text, role: "prelude" | "setup" | "tests" }]`.
  - This makes exercises (a visible prelude, a hidden setup, hidden tests)
    a generic feature.
  - A language that offers a `check` output runs the tests and answers with a verdict table.
  - Solutions never go to the page.
- **Streaming** uses a notification of our own, not LSP's partial results. Those require an
  empty final response and append-only data [P3]; a run also wants `replace` (a progress line)
  and a final status.
- **Timeouts** are the host's, from `timeoutMs`. On expiry the host:
  1. sends `$/cancelRequest`;
  2. waits 250 ms;
  3. terminates that worker and starts it again;
  4. replays `initialize` and every open document.

  Reason: single-threaded WebAssembly cannot see a cancel while it computes. the earlier 5 s
  restart, generalised.
- **Superseding.** A new `change`-triggered request for the same output and document cancels
  the old one.

**Items.** Kinds are MIME-like strings, as Jupyter's `display_data` and VS Code's notebook
output items are [P1][P5]. The host falls back to `text/plain`.

```ts
interface Item {
  id?: string;                    // a later item with the same id replaces it ("op")
  op?: "append" | "replace" | "clear";
  kind: string;                   // see the table
  data: unknown;                  // shape fixed by the kind, validated by the host
  ref?: string;                   // server-side state the item stands for (a prover's proof session)
  actions?: { id: string; title: string; args?: unknown }[];  // buttons -> playground/action
  source?: Range;                 // the part of the document it came from
}
```

| Kind | Data | Rendered by the host as |
|---|---|---|
| `text/plain` | string | text |
| `text/x-ansi` | `{ stream: "stdout" \| "stderr", text }` | text with SGR colours as classes, never inline styles |
| `application/vnd.playground.code+json` | `{ language, text, mappings?: { from: Range, to: Range }[] }` | highlighted with that language's grammar; a mapping links output to source, as Compiler Explorer does [P4] |
| `…tree+json` | `{ label, kind?, range?, children }` | a collapsible tree; `range` highlights the source |
| `…graph+json` | `{ nodes: { id, label, kind? }[], edges: { from, to, label? }[], layout?: "layered" \| "tree" \| "force" }` | laid out by the host (D14), drawn as SVG with classes |
| `…table+json` | `{ columns, rows }` | a table |
| `…diagnostics+json` | LSP `Diagnostic[]` | a list linked to the editor. Live diagnostics still use `publishDiagnostics`. |
| `…verdicts+json` | `{ name, ok, message? }[]` | exercise check results |
| `image/svg+xml` | string | an `<img>` from a `blob:` URL: scripts in it never run |
| `text/html` and `application/vnd.<package>.<name>+json` | anything | a **custom renderer**: a module from the package, run in a sandboxed render frame of its own (D13) |

**The prover test** (§8) is why items carry `ref` and `actions`. A proof under construction
is server-side state, and "apply this rule here" is a button on a node of the tree.

### D5. Containment: the sandboxed frame, generalised (2026-11-30) *(the author's, §9)*
- **The frame.** Each language on a page gets one `<iframe sandbox="allow-scripts">`. It is
  hidden, and its origin is opaque.
  - The frame document comes from the site's own path (default) or from a dedicated engine
    origin (an option for apps and for a shared playground subdomain).
  - **Never `allow-same-origin`.** A check fails on the word in any bundled script.
- **Its contents.** The frame is one static HTML file whose one inline script is allowed by
  hash.
  - It starts the package's workers from `blob:` URLs. Such a worker takes the frame's policy.
  - It answers their `fetch` of their own files with the handed-over Blobs (generalised
    to a file map). Unmodified loaders, such as wasm_of_ocaml's,
    therefore work, and the frame needs no `connect-src`.
- **Messages.** Page and frame talk over a `MessageChannel` port, handed over with the first
  message, after checking `event.source`.
  - Each side validates every message's shape.
  - The page also validates every item against its kind's schema, and treats all text as text.
- **When code runs.** Nothing runs on load. Code in a URL (a shared link) is shown and never
  run by itself (D16).
- **Opened directly.** The frame refuses to start unless `self.origin === "null"`, so a frame
  opened on its own, or served without the sandbox, runs nothing.
- **Sharing and isolation.** All playgrounds of one language on a page share one engine (one
  frame and its workers). Each playground is its own document, `playground:///<id>/main.ml`.
  - One frame per *language*, not per page, so that each policy is minimal and a runaway
    language restarts alone.
  - A chat page with many code blocks shares engines this way.

### D6. Two frame policies, chosen by the variant (2026-11-30)
- `frame/wasm.<hash>.html`: `default-src 'none'; script-src '<hash>' 'wasm-unsafe-eval';
  worker-src blob:; base-uri 'none'; form-action 'none'; frame-ancestors <ancestors>;
  sandbox allow-scripts`.
- `frame/eval.<hash>.html`: the same with `'unsafe-eval'` as well. It is for variants that
  evaluate JavaScript at run time: the jsoo toplevels.
  Koka's and Effekt's generated JavaScript runs under `wasm` (D23, D24).
- These are the sandbox's own, minimal policies, on separate paths so that no rule of one
  reaches the other.
- The same policy is also in the document as a `<meta http-equiv>`, minus what a meta tag
  cannot carry (`frame-ancestors`, `sandbox`). So on a host that sets no headers, the frame is
  still opaque (the attribute), has no network (meta `default-src 'none'`), and evaluates
  nothing it should not. Headers add `frame-ancestors` and `sandbox` on top. Whether a `blob:`
  worker inherits a meta-delivered policy in all three engines is to be tested (O3).
- Generated JavaScript can run as `import(blobURL)` under `script-src blob:` instead of
  `new Function`. That is no safer inside this frame, but it needs no `'unsafe-eval'`, so the
  smaller policy suffices. Koka (D23) and Effekt (D24) do it.

### D7. No cross-origin isolation; Koka's server loses its SharedArrayBuffer (2026-11-30) *(the author's, §9)*
- **Isolation in the frame.** An opaque-origin sandboxed frame is, by the available evidence,
  never `crossOriginIsolated`. A Chromium report with COOP, COEP and
  `allow="cross-origin-isolated"` still had `false` until the sandbox was removed [W5a].
  Isolation needs the whole chain of documents isolated [W5b]. So SharedArrayBuffer and the
  sandbox exclude each other, and "isolation as a capability" cannot be offered without
  giving up D5.
- **The alternative, and why not now.** Chromium's Document-Isolation-Policy (Chrome 137,
  2025-05) isolates one document [W5c]. Mozilla is positive but has not implemented it, and
  WebKit has raised concerns (2026-09-26) [W5d]. Not usable across browsers.
- **Why Koka's server needs it.** Only to block on stdin: GHC's RTS polls `fd_read`, so another
  thread must fill a shared buffer (`lsp-server.mjs`).
- **The fix.** Build `koka-lsp-wasm` as a **reactor**:
  - a `foreign export javascript` function `handle :: JSString -> IO ()` puts each message
    into an `MVar`;
  - replies leave through a JSFFI import that calls `postMessage`;
  - GHC's wasm backend runs its scheduler between JavaScript events, so no thread blocks
    [W3c].

  It is a patch to Koka's server entry point (`koka-lsp-wasm`'s `main`), not to the server.
- **The fallback**, if that fails: Koka without its language server, with diagnostics from the
  compiler on `change` (a `playground/produce` of kind diagnostics). 

**Confirmed 2026-11-30 by a prototype.** GHC 9.12.4, the version Koka's workflow pins, from
ghc-wasm-meta:
- A reactor module (`-no-hs-main -optl-mexec-model=reactor`) with a JSFFI export
  `handleMessage :: JSString -> IO ()` feeds a channel.
- A forked thread runs the server on it, through the lsp fork's `runServerWithConfig`
  (`inwards`/`outwards`), and replies through a `postMessage` import.
- Threads blocked on the channel resume on each call, and `threadDelay` becomes a
  `setTimeout`.

What it takes:
- **The patch** replaces the `KOKA_WASM` block of
  `src/Main/langserver/LanguageServer/Run.hs`, plus link flags in `koka.cabal`.
- **The worker** loads `post-link.mjs`'s JSFFI glue, and needs a `setImmediate` polyfill,
  since the glue calls it and workers lack it.
- **No preemption.** A long compile still blocks until it yields, as it does today; the
  host's timeout restarts it.

**Built 2026-11-30** (D23): the server answers initialize, diagnostics, hover and completion
in Chromium, Firefox and WebKit, in the frame, with no SharedArrayBuffer. The patch is
`modules/languages/_koka/reactor.patch`.

### D8. WebAssembly first, JavaScript by feature detection (2026-11-30)
The earlier probes, generalised: each variant names its probes, each a WebAssembly module of
a few dozen bytes that must validate. The first variant whose probes pass is fetched. A frame
that reports a variant `unavailable` before it was ready (it did not compile or instantiate)
moves the engine to the next variant for the page's life, and the UI says "JavaScript
fallback" with the reason.

| Language | WebAssembly | JavaScript | Notes |
|---|---|---|---|
| OCaml | wasm_of_ocaml 6.5.0 toplevel, `--effects=cps` [W1a][W1b] | js_of_ocaml toplevel | Merlin: js_of_ocaml in the earlier build. Try it on wasm_of_ocaml; it needs no eval. Chrome 119, Firefox 122, Safari 18.2 [W1c]. |
| OxCaml | wasm_of_ocaml 6.3.2+ox from OxCaml's opam repository, `--effects=cps`, with a patch for rigid ids | jsoo 6.3.2+ox with a patch for rigid ids | Both pass the same checks. Built: D25. |
| Koka | the compiler (GHC wasm) and the server (GHC wasm, D7) | none needed (the compiler emits JavaScript, which runs from blob: URLs under the `wasm` policy) | Pinned to a `dev` commit. Built: D23. |
| Effekt | Scala.js's WebAssembly backend is stable since 1.22, but needs Wasm 3.0 (GC, exnref), Safari 26, and drops `@JSExport` [W4] | the Scala.js build effekt-lang.org runs | JS now. Built: D24. A wasm build from source is a later experiment: it could speed up overload resolution. |
| Haskell | see D15 | | |

### D9. One grammar per language: TextMate (2026-11-30)
- **Each consumer.**
  - Shiki (Astro's highlighter) reads only TextMate.
  - VS Code and GitHub Linguist read TextMate.
  - Shiki's JavaScript regex engine (`@shikijs/engine-javascript` 4.6, 12 kB) runs it in the
    browser with no WebAssembly. It matches Oniguruma on 237 of 238 bundled grammars,
    including OCaml and Haskell [G2].
  - That gives static code at build time, client-side colouring in apps, and the editor before
    activation, all from one file.
- **Not tree-sitter.** It needs WebAssembly per grammar and `'wasm-unsafe-eval'` on the page
  (or a frame), and has no CodeMirror or Shiki bridge [G3].
- **Not Lezer** as the canonical format. Nothing outside CodeMirror reads it, and a TextMate
  converter is not planned [G4].
- **In the editor.** The core's `textmate()` extension is a CodeMirror `StreamLanguage` whose
  per-line state is the TextMate rule stack (immutable, so copyable). Each line is tokenised
  with Shiki's JavaScript engine and re-tokenised only from the first changed line.
  `codemirror-shiki` exists, but re-tokenises without per-line state [G2].
- **More than colour.** A package that wants folding or indentation by structure may add a
  CodeMirror `LanguageSupport` module (`editor.module`). The grammar still serves everything
  else.
- **Colours.** One scope-to-class table in the core (`keyword`, `type`, `string`,
  `comment`, …, prefixed `pg-t-`). It is used by the editor, by a Shiki transformer for build
  time, and by the semantic-tokens extension. Classes are themed by custom properties (D11).
  No inline styles anywhere.
- **Sources.**

  | Language | Grammar |
  |---|---|
  | OCaml, Haskell | Shiki's bundled grammars |
  | Koka | Koka's own grammar (MIT) |
  | Effekt | Effekt's grammar (MIT) |
  | OxCaml | OCaml's, plus modes, unboxed types and their keywords |

### D10. The core and its front ends (2026-11-30)
- **`@paidia/core`**: framework-free TypeScript.
  - Manifests, probes and activation; the engine registry; the frame host.
  - The JSON-RPC client, router and restarts; the editor; the output renderers; storage;
    headers as data.
  - State is exposed as small observable stores, so it stays framework-free.
  - Built by Nix into one ES module, plus the frame documents.
- **`@paidia/solid`**: Solid 2 components (D55) (`<Playground>`, `<Editor>`, `<Outputs>`,
  one per item kind) and a headless `createPlayground()` returning signals.
  - Shipped as **source** with `solid-js` and `@solidjs/web` peer dependencies, so a Solid
    site uses its own Solid and builds its own panes.
  - Written to Solid's rules: read props, never destructure; components
    run once; `<Show>`/`<For>`.
  - Renders a static shell on the server; workers and the editor start in `onSettled`.
- **`<paidia-playground>`**: the Solid UI with Solid bundled inside, as a custom element with a
  shadow root, for any page, apps included.
  - Attributes: `language`, `src` (a package base URL), `output`, `readonly`, `storage-key`.
  - The code is the element's text content, so it is readable and indexable before upgrade.
  - Element name per the brief. The spec calls this "a custom element" (§3.4 Small scripts),
    so no framework is needed on the page.
- **Bundling.** Vite library mode, since Vite is already in every consumer's tree through
  Astro.
- **Packages in this repo.** One `package.json` at the root, no npm workspaces: it keeps
  `importNpmLock` simple. The JS packages are directories under `packages/`. The flake
  exposes each built one as an npm package directory. Consumers depend on it as `file:` and
  point `importNpmLock`'s `packageSourceOverrides` at the store path. To verify on a consumer's
  layout (O6).

- **Solid 1.9 for now (2026-11-30).** `solid-js` 2.0.4 is published, but under the 14-day age
  gate, and Astro's Solid integration does not accept 2.x yet. The UI is written to 1.9's
  rules and ports once both 2.x and the integration have aged. Superseded by D55.
- **The element's size (2026-11-30):** 845 kB, 237 kB gzipped, for CodeMirror, the LSP client,
  Shiki's core and regex engine, Solid and the core. Loading the LSP client and its Markdown
  renderer only on activation would cut it (O11).

### D11. Styling (2026-11-30)
- **Tokens.** CSS custom properties are the tokens: colours, as roles such as `--pg-bg`,
  `--pg-fg`, `--pg-accent`, `--pg-error` and `--pg-t-keyword`, plus fonts, spacing and radii.
  Light and dark both work by `prefers-color-scheme`, and by a `data-theme` on any ancestor
  (for the element: on the element itself, since a shadow root's rules see no further).
  Since 2026-12-01 the stylesheets never set `--pg-*`: each rule reads
  `var(--pg-x, var(--pgd-x))`, with light and dark defaults in `--pgd-*` (token colours and
  ANSI colours too). So a site's `--pg-*` on `.pg`, on any ancestor or on the element wins in
  both modes, at any specificity. The editor's rules start with `:host .cm-editor` to outrank
  CodeMirror's base theme (its active line once showed its light colour in dark mode).
- **The element.** Its parts are exposed with `::part()` (`toolbar`, `run`, `editor`,
  `output`, `tab`, …). Its stylesheet is a constructed one, so CSP is never involved.
- **The Solid version.** The UI is in the page's own DOM with `class` props, so Tailwind
  works. CodeMirror still sits in a shadow root of its own (both sites' technique), themed from
  the same tokens.
- **No `@codemirror/lint`.** Its wave is a `data:` image that `img-src 'self'` refuses
  (found in earlier work). The core draws diagnostics itself.
- **Custom renderers** get the resolved tokens by message (as a theme message).

### D12. Activation (2026-11-30)
- **Before activation.** A playground is highlighted code, plus an editor once visible: core,
  CodeMirror and the grammar are a few hundred kB, shared by every playground on the page.
- **The button.** It names the language and the download, "Run (OCaml, 2.8 MB)", taken from
  the manifest for the variant the probes pick.
- **One click per language.** Activating one playground activates its language for the whole
  page. The others show plain "Run" from then on.
- **Optional.** A per-reader "activate OCaml on this site from now on" in `localStorage`
  (a convenience, wrapped in try/catch).

### D13. Custom renderers run sandboxed (2026-11-30)
A kind the host does not know, and `text/html`, are rendered by a module the package declares.
It runs in a second sandboxed frame of the package (its "render" policy: no eval, no
`'wasm-unsafe-eval'`, `style-src 'unsafe-inline'` allowed inside). It gets the item data and
the tokens by message, and reports its height. This is VS Code's notebook-renderer model [P5]
and a chat app's widget frames, and it keeps the page's policy strict.
- **Built 2026-11-30.** The renderer frame is a third frame document (`frame/render.<hash>.html`),
  with the policy `default-src 'none'; script-src <hash> blob:; style-src 'unsafe-inline';
  img-src data: blob:; font-src data:` plus `sandbox` and `frame-ancestors` as headers. It
  imports the renderer from a `blob:` URL and may say only its height and an item's action.
  `text/html` has a built-in renderer that sets the HTML inside that frame, so its scripts
  never run. The page gives each such item a frame of its own (`core/render-host.ts`).

### D14. Graph layout by the host (2026-11-30)
- Graph items are node/edge JSON, so a language never ships a layout engine.
- The host lays them out on the first graph, lazily: `@dagrejs/dagre` (MIT) for `layered`
  and `tree`, `d3-force` (ISC) for `force`.
- Not elkjs (changed 2026-11-30): it is EPL-2.0, which GPL-3.0 code cannot include.
- Positions become SVG attributes, never inline styles.
- Not Graphviz-in-wasm: it would need `'wasm-unsafe-eval'` on the page.
- Not Mermaid: too heavy.

### D15. Haskell: which route (2026-11-30) *(the author's, §9)*
An assessment of 2026-10-21 said only a 220 MB container2wasm GHCi existed. **That is
out of date.** GHC itself has run in the browser since 2025-10-25 [H1].

| | GHC 9.14 (wasm backend), GHC API in the browser | MicroHs 0.17 (emscripten) |
|---|---|---|
| Runs in a browser today | yes, a demo (one commit, 2025-11-01) [H2] | yes, `microhs.org/web-mhs/` [H3] |
| Download | 49 MB (rootfs, zstd; measured 2026-11-30) | 1.8 MB wasm + 98 kB JS (uncompressed; measured) |
| Start | seconds; one Chromebook over 2 minutes; Safari unreported [H1] | fast; near native per its docs [H4] |
| Language | all of GHC's type system; code runs in the bytecode interpreter. No cabal, CPP or plugins. Libraries beyond `ghc`'s closure must be precompiled with `wasm32-wasi-cabal`; no recipe yet. | Haskell 2010 plus common extensions (MPTC, FunDeps, GADTs, record dot); no LinearTypes; misses some errors GHC reports [H4] |
| Language server | none exists. Diagnostics and hover types are feasible as a small server around the GHC API. | none. Errors and types feasible from its typechecker, with changes to its source. |
| Upkeep | tech preview, outside official bindists | very active (push 2026-11-30, v0.17 2026-11-17) |

- **Not HLS.** It needs cabal or hie-bios, processes and a C compiler.
- **Options for the author:**
  - (a) MicroHs only;
  - (b) GHC only, after a one-day spike measuring size, start, memory and Template Haskell;
  - (c) **recommended:** MicroHs as `haskell` now, with a small server (diagnostics, hover),
    and the GHC spike as a separate package `ghc` for pages that need GHC's verdicts
    (linearity, for example);
  - (d) no Haskell yet.
- **Decided (2026-11-30): GHC only (§9).** MicroHs stays in the table as the record of what
  was weighed.
- **The route (2026-11-30, from a spike).** The published ghc-in-browser build:
  - **What it is:** GHC 9.14 (snapshot 2025-10-31) as the GHC API in WebAssembly, with a
    41 kB driver module. It is linked by `dyld.mjs` into one memory, and runs code in the
    bytecode interpreter.
  - **Its fit:** it uses no SharedArrayBuffer, threads, JSPI or COOP/COEP, so it fits the
    frame.
  - **Size:** the rootfs is 49 MB compressed and 255 MB unpacked; `libHSghc` is 135 MB of
    that.
  - **Pinned by sha256 (author's choice)** from gh-pages commit `c57d8b6`. The repository
    has no licence file; its parts are GHC's (BSD-3) and the boot libraries' and LLVM's
    runtimes (BSD, MIT, Apache-2.0 with exceptions), all GPL-3.0-compatible.
  - **Changes:**
    - replace the three runtime fetches (the WASI shim from esm.sh, bsdtar, Monaco);
    - unpack the rootfs at build time into package files, instead of bsdtar in the browser;
    - rebuild the driver with ghc-wasm-meta against the pinned libdir: structured
      diagnostics through a log hook, a typecheck-only entry, and type at a position (from
      the typechecked AST, as GHCi's `:type-at`, or from `.hie` files).
  - **Unmeasured:** startup time and memory. Safari worked after a WebKit workaround (GHC's
    testsuite README).

### D16. Storage and sharing (2026-11-30)
- **The interface is open.** The core defines it and ships three adapters, and a consumer
  may pass any object that implements it. So a site can store and share programs between
  its users on a backend of its own, with its own accounts and permissions, and nothing here
  changes. Asked by the author the same day; written so that nothing impedes it.

  ```ts
  interface Storage {
    list(query?: { prefix?: string; cursor?: string }): Promise<{ entries: Entry[]; cursor?: string }>;
    load(key: string): Promise<Program | undefined>;
    save(key: string | undefined, program: Program, expected?: string): Promise<Entry>; // a new key when undefined
    delete(key: string): Promise<void>;
    share?(key: string): Promise<URL>;   // optional: a link another reader can open
  }
  interface Program {
    language: string;                    // a package id
    files: { name: string; text: string }[];
    meta?: Record<string, unknown>;      // the backend's own: title, author, visibility, …; passed through untouched
  }
  interface Entry { key: string; updated: string; version?: string; meta?: Record<string, unknown> }
  ```

  - **Keys are the backend's.** Whether a key names a private draft, a program shared with a
    group, or a public one is the backend's policy, never the core's.
  - **`meta` goes through untouched,** so a site's own UI can show titles, authors or
    visibility. The Solid front end takes the list and the dialogs as slots, so such a UI is
    the site's.
  - **`expected`** is the version last loaded, for optimistic concurrency (`If-Match`).
- **Adapters:**
  - `none`;
  - `browser`, IndexedDB on the page's origin, never the frame's;
  - `http`, a documented JSON API: `GET /programs?prefix=&cursor=`, `POST /programs`,
    `GET`/`PUT`/`DELETE /programs/{key}`, `POST /programs/{key}/share`, with
    `ETag`/`If-Match`. Authentication is left to the backend: cookies on the same origin, or
    headers the host supplies per request. An existing reader-sync backend is
    the reference.
- **A reference Cloudflare Worker** only if it stays under ~100 lines (D1 or KV); decided when
  storage is built.
- **Shared links** carry either a key (`#program=<key>`, resolved by the site's adapter) or
  the program itself in the fragment: deflate-raw through `CompressionStream`, then
  base64url. The fragment never reaches a server.
- **Another user's code is untrusted input.** A program loaded from a link or from someone
  else's key pre-fills the editor and never runs by itself (D5), whatever the adapter.
  It would still run only inside the sandbox once the reader presses Run.

### D17. Headers as data (2026-11-30)
- **The model.** One TypeScript model of path groups: `{ pattern, set: Record<string,
  string>, detach: string[] }`. The groups are:
  - the frame policies (D6);
  - package files (immutable cache, CORP, `application/wasm`);
  - the pages' additions: `frame-src` for the frame's origin, and `connect-src` for the
    engine's, to merge into the site's own CSP.
- **Renderers** write Cloudflare/Netlify `_headers` (with `!` detach), nginx `location`
  blocks and a Caddy `header` block. They run at build time in Node, from Nix and from the
  Astro integration alike, so there is one implementation. A check renders all four for a
  fixture and compares them with golden files.
- **Paths without `.html`** (2026-12-01): Cloudflare's static assets (`html_handling`) and
  Netlify's pretty URLs serve `x.html` at `x` and redirect the `.html` request there, and
  match `_headers` against the path served. So `_headers` writes each exact `.html` rule for
  its path without `.html` too. Without it the frame documents got the site's policy
  (`frame-ancestors 'none'`) and no playground loaded on such a host; the test server does not
  redirect, so only a deployment showed it. 3 more rules (10 in all).
- **Joined rules** (2026-12-01): a host that joins a site's `/*` rule with these sends a
  header set in both twice. Every rule detaches `Cross-Origin-Resource-Policy` before setting
  it, since Fetch reads `same-origin, same-origin` as no valid policy, so none. It does not
  detach `X-Content-Type-Options`: Fetch reads only the first value, so `nosniff, nosniff`
  still holds, and a host may reserve the header and refuse a rule that detaches it (one
  does).
- **Caddy sets deferred** (2026-12-02): a `-Name` and a `Name value` in one `header` block
  leave no header, since Caddy runs deletions after sets (tried with Caddy 2.11), so the
  frame documents had no policy at all. The Caddy renderer writes `>Name value`, which sets
  after every other handler: one value, whatever order the site's own `header` comes in.
- **Hosts without headers.** The engines still work there (D6's meta policy). What is lost is
  `frame-ancestors`, `sandbox`-as-a-header and the cache rules. D75 makes this a mode.

### D18. Hosts that add `X-Frame-Options: DENY` (2026-11-30) *(the author's, §9)*
- **The conflict.** Some hosts add `X-Frame-Options: DENY` to every path and refuse a site's
  `_headers` that changes or detaches it. The frame must be framed by its own site's pages.
- **(a) No host change.** The frame's CSP carries `frame-ancestors 'self'`. CSP Level 3 says a
  browser that enforces `frame-ancestors` ignores `X-Frame-Options`. **Confirmed 2026-11-30**
  in Chromium, Firefox and WebKit by the e2e tests (`tests/sandbox.spec.ts`, full headers).
- **(b) A host change.** The host lets a site set `X-Frame-Options: SAMEORIGIN` on named paths.
- **(c) Serve the frames from a separate engine origin.** For example the "every playground"
  subdomain. The host's headers then do not reach them, but every site depends on that origin.
- **Recommendation:** (a), with (b) as the fallback if WebKit fails the test.

### D19. Nix (2026-11-30)
- **Dendritic.** `flake.nix` holds only inputs:
  - nixpkgs from the channel tarball, flake-parts, import-tree, devshell and treefmt-nix;
  - for the languages: opam-nix, opam-repository and oxcaml-opam-repository (OxCaml),
    koka-dev and ghc-wasm-meta (Koka and Haskell, pinned commits).
  - Effekt's compiler is a fixed-output fetch; no effekt-nix needed.
- **Every file under `modules/` is one concern.** `nix flake check` is the gate, and the dev
  shell's `menu` lists the commands.
- **For implementers:**
  - `lib.mkLanguage { id, name, grammar, workers, outputs, examples, … }` builds a package
    directory from any worker derivation. It hashes and names the files, computes compressed
    sizes, writes and validates `manifest.json`, and copies the grammar.
  - **No file over 25 MiB** (2026-12-01). Cloudflare Workers static assets
    refuse a larger file (wrangler's limit), so a site served from there could not deploy the
    package. `assemble` stores a larger file as parts `<path>.part<N>` of at most 24 MiB and
    removes the original; exactly 25 MiB stays whole. The file's manifest entry keeps the
    whole's `hash` and `bytes` and gains `parts: [{ path, hash, bytes, compressed }]`, whose
    sizes add up (the schema checks it); its `compressed` is the parts' sum, so
    `downloadSize` counts each byte once. The engine fetches each part, checks its sha256, and
    makes one Blob of them, with no joined copy (Haskell's file is 128 MiB, and a phone has
    little memory); the frame, the world and the workers see one file as before. The whole's
    sha256 is the conformance kit's to check, at build time, with each part; the parts' hashes
    come from the same manifest. The kit's Node host joins them.
    A worker's entry script may not be in parts. `parts` is an additive optional field, so
    manifest version 1 stays: a host that does not know it asks for the removed path and fails
    with `HTTP 404`, never loading part of a file. There is no waiver: Agda's `agda.wasm` (30
    MiB) and `stdlib.bin` (25.2 MiB), Rocq's `core-fs.zip` (67 MiB) and Haskell's GHC library
    (128 MiB) are stored in parts. Alternative rejected: HTTP range requests, which a static
    host may not honour.
  - **Files hosts do not compress are stored as gzip** (2026-12-02). A static host
    compresses only some content types (Cloudflare Workers static assets: JavaScript,
    WebAssembly, JSON, HTML, CSS, SVG, text). Any other file is sent as it is stored.
    Measured in production: OCaml's Merlin pack `cmis-0.bin` went out as 8.6 MB with no
    compression, and Haskell's `.so` libraries (264 MB to 337 MB) and Rocq's `core-fs.zip` would
    have downloaded at full size, while the `.wasm` and `.js` files beside them were
    zstd-compressed. `assemble` now gzips (level 9) every file whose extension is not `.js`,
    `.mjs`, `.json`, `.wasm`, `.html`, `.css`, `.svg`, `.txt` or `.map`, when that saves 10 %,
    before it splits. The entry gains `encoding: "gzip"` and `decoded`; its `hash`, `bytes`
    and parts are the stored stream's, and `compressed` is `bytes`. The engine checks the
    stored bytes, then pipes the joined Blob through `DecompressionStream("gzip")` into a
    new Blob (no extra whole-file buffer) and hands the worker that under the original path,
    so the frame, the world and the workers are unchanged. The conformance kit and its
    Node host decode the same way (`packages/core/encoding.ts`) and check `decoded`.
    Why gzip: `DecompressionStream("gzip")` is in every browser the tests cover; other formats
    are not everywhere. The manifest stays at version 1
    (docs/protocol.md §7): `encoding` is an additive optional field, host and packages come
    from one release, and an older host would hand a worker gzip bytes. Reader's download
    (host compression, brotli estimate for scripts): OCaml 9.6 to 4.9 MB, OxCaml 14.3 to
    6.7 MB, Haskell 263 to 53 MB (337 to 64 MB with lens and optics), Rocq 81.5 to 38.9 MB,
    Agda 33.3 to 28.8 MB. The manifest's `downloadSize` (the button's label) is now the
    real download, so it rose where it had been a brotli estimate of what a host would not
    compress.
  - **A Rust-built module carries its crates' notices** (2026-12-03). MIT, BSD and the like ask
    that copies carry the licence and copyright texts. The Rust, Gleam and Typst packages and
    the Rust template write `<name>.THIRD-PARTY-NOTICES.txt` at build time
    (`modules/languages/_crates/notices.sh`): from `cargo metadata`, each linked crate's own
    `LICENSE*`, `COPYING*`, `NOTICE*` and `COPYRIGHT*` files, or the SPDX texts of its declared
    licences if it has none; identical texts once, with the crates that carry them. The build
    fails for a crate with no text at all.
  - `lib.checkLanguage package` is a derivation that runs the conformance kit (D20) under
    Node.
  - Built-in engines are functions of what to build in: `lib.mkOcamlEngine { libraries =
    [ … ]; }`, `mkOxcamlEngine`, `mkKokaEngine { modules = … }`, `mkEffektEngine { modules =
    … }`. `packages.<lang>` is the default with nothing added.
- **`flakeModules.default`**, for dendritic consumers:

  ```nix
  paidia = {
    languages.ocaml = { enable = true; libraries = [ config.packages.optics ]; };
    languages.koka.enable = true;
    custom.my-prover = inputs.my-prover.packages.${system}.playground;
    base = "/paidia/";        # where the site serves them
  };
  ```

  This gives `packages.playgrounds`, one directory with the core, the frames, the chosen
  packages, and the header files rendered for that base (`headers/_headers`, `nginx.conf`,
  `Caddyfile`). Non-dendritic consumers call the same `lib` functions.
- **OxCaml's opam solve** is import-from-derivation. It is evaluated only when OxCaml is
  enabled, so a consumer of OCaml alone never pays for it.
- **npm under Nix:** `importNpmLock`, `.npmrc` with the age gate (until 2027-01-15, a
  temporary exception of the author's from 2026-12-03: a version released before 2027 may be
  taken whatever its age, `before=` beside `min-release-age`; it, the dev shell's reminder and
  this note go on 2027-01-15), and
  `@playwright/test` equal to nixpkgs' `playwright-driver` (a check).

### D20. Tests (2026-11-30)
- **Every package under Node,** in every variant: examples against `expected`; for OCaml
  also errors, a handler, reset, the timeout, and Check/QCheck. Each is a Nix check.
- **The conformance kit** (`checkLanguage`, a Node program in `packages/conformance`). It
  checks, in order:
  1. the manifest against its schema;
  2. files and hashes;
  3. `initialize` and the `experimental.playground` capability against the manifest;
  4. `didOpen` with an error, which must give a diagnostic at a range;
  5. hover;
  6. completion;
  7. each output on each example, its items valid for their kinds;
  8. cancellation: the server answers `RequestCancelled` or the host restarts it;
  9. that the worker makes no request (fetch and XHR are trapped).

  It runs on every built-in package and on the toy language.
- **Playwright** in Chromium, Firefox and WebKit (from nixpkgs):
  - activation, run, timeout, fallback, LSP features and every output kind;
  - escape attempts, from the eval variant: origin, cookies, storage, `/api/`,
    `parent` and `top`;
  - a page served with no headers (D6);
  - a host's `X-Frame-Options: DENY` (D18).
- **Vitest** for the protocol validators, router, storage adapters, header renderers (golden
  files) and the TextMate adapter.

### D21. More languages: Python, JavaScript, TypeScript, Rust, Rocq, Agda, Lean (2026-11-30)
The author asked for these on 2026-11-30: size within reason does not matter (readers opt
in, for quick experiments), and security stays first. So no route weakens the sandbox (D5,
D7). Routes from research the same day:

| Language | Run | Editor | Verdict |
|---|---|---|---|
| Python | Pyodide 314.0.8 (CPython 3.14; core ~13.5 MB, release tarball pinned by hash) | `ty` (Astral) built to wasm from a pinned ruff tag: diagnostics, hover, completion, semantic tokens | build. No KeyboardInterrupt (it needs SharedArrayBuffer): the host's timeout restarts the worker, as for every language. |
| JavaScript, TypeScript | the TypeScript 6.0.3 compiler's `transpileModule`, then `import()` of a blob: module (the `wasm` policy suffices: no `'unsafe-eval'`) | TypeScript 6.0.3's language service over `@typescript/vfs`, with the `lib.*.d.ts` files it needs | build: two packages from one worker. TypeScript 7 has no browser build or API yet (7.0, 2026-07-08); revisit at 7.1. |
| Rust | none reasonable: rustc in wasm needs SharedArrayBuffer (rubrc) or is an unreproducible Miri demo (rubri) | rust-analyzer's `ra_ap_*` crates built to wasm with a fixed crate graph for std, core, alloc (ink! playground's pattern) | check only: diagnostics, hover, completion, no Run. Revisit when a single-threaded rustc.wasm exists. |
| Rocq | coq-lsp's WebAssembly worker (Rocq 9.1, waCoq's OCaml-to-wasm port), Stdlib | coq-lsp itself (LSP plus `proof/goals`, shown as an output) | build, pinned from a coq-lsp release; measure size and check it needs no SharedArrayBuffer. LGPL-2.1. |
| Agda | Agda 2.8.0 built by GHC's wasm backend (agda-wasm-dist, MIT) | the Agda Language Server's wasm build | build, pinned; the standard library bundled. Pre-release upstream. |
| Lean 4 | every browser build found needs threads, so SharedArrayBuffer (Qedium, QED64; Init alone ~100 MB) | — | not now. Revisit when a single-threaded `lean --server` build exists. |

Build order after the five (§6): JavaScript and TypeScript, Python, Rocq, Agda, Rust.

### D22. The OCaml package (2026-11-30)

*The package and its checks now live in the repository `paidia-dev/languages` (D72); this decision stays here, and that repository's `docs/plan.md` points back.*

Built as `languages/ocaml` and `modules/languages/ocaml.nix`; `lib.mkOcamlEngine pkgs {
libraries; }` and `packages.ocaml` follow D19.

- **Two workers.** `lsp`: nixpkgs' merlin-lib 5.9.1 compiled by js_of_ocaml, a plain JavaScript
  worker, for any number of documents, with the `.cmi`, `.cmti` and `.cmt` files of the
  standard library, QCheck, Check and the extra libraries (and what they need) in packs
  (`cmis/*.bin`, below).
  `toplevel`: OCaml 5.5.2's toplevel, in the variants of D8. Both come from one `toplevel.ml`:
  - `wasm`: wasm_of_ocaml 6.5.0, `--effects=cps`, probes `gc`, `exceptions`, `tail-calls`,
    policy `wasm`;
  - `js`: js_of_ocaml 6.5.0, policy `eval`.
- **Interfaces in packs, not in the script** (2026-12-01). js_of_ocaml's `--file` put them into
  `lsp.js`, where a file takes 1.3 to 2.5 times its size: with extra libraries `lsp.js` came
  near Cloudflare Workers' 25 MiB limit per file (D19). Now `embed.sh` gives the files to
  `lsp/pack.ts`, which writes `cmis/cmis-N.bin` (each at most 16 MiB; entries `u16 name length,
  u32 data length, name, data`), and the worker is `lsp.js` (`languages/ocaml/lsp.ts`, bundled
  with the toplevel's glue) plus `merlin.js` (js_of_ocaml's output). The loader reads each pack
  through `fetch`, sets `globalThis.jsoo_fs_tmp` (js_of_ocaml 6.x's way to add files before its
  runtime starts: `{ name, content }`, content a string of bytes) and imports `merlin.js`;
  `playground.starting` holds readiness. Merlin sees the same files at `/static/cmis`. All files
  are in the variant's `files`, so the engine fetches and hash-checks them. The toplevels'
  `--toplevel --export` interfaces stay in `ocaml-js.js`: 5.3 MiB (OxCaml 11.2 MiB), far from
  the limit.
- **Sizes** (what a reader downloads: brotli, and gzip for `cmis-0.bin`, D19): WebAssembly
  variant 4.9 MB (Merlin 3.0 MB, of which the pack 2.5 MB; toplevel 1.9 MB), JavaScript variant
  4.0 MB (Merlin 3.0 MB, toplevel 1.0 MB).
  Merlin is js_of_ocaml's in both: it needs no eval and no WebAssembly. The packs compress
  better than the script did (2.2 MB before). O2: Merlin builds with
  wasm_of_ocaml 6.5.0 and passes the kit, but is no better, so it stays js_of_ocaml's.
- **Classic workers, and `playground.starting`.** Chromium starts no module worker from the
  frame's `blob:` URL (opaque origin; Firefox and WebKit do). wasm_of_ocaml's loader returns
  before its module is compiled, so the frame called the worker ready too early and a module
  that does not compile could not fall back. `self.playground.starting(promise)` holds readiness
  (`docs/protocol.md` §3.1); `packages/frame/world.ts` returns the function that awaits them.
- **The loader's fetch needs no change to the world.** The loader fetches
  `ocaml-wasm.assets/code-<hash>.wasm`, a path relative to the package, which `fetch(path)`
  answers. The conformance kit's Node world has no `process` now, as a browser worker has none:
  the loader otherwise reads the file through Node's file system. `assemble` takes a `*` in the
  last segment of a variant's file name, for that hashed name.
- **Outputs.** `run` (trigger `run`): per phrase, stdout and stderr as `text/x-ansi`, then the
  toplevel's answer as a `code` item (`language: "ocaml"`, with the phrase's `source`), and at the
  end a `diagnostics` item (errors, warnings, an exception at its phrase) with positions in
  UTF-16 units. An error or an exception makes the status `error`. `check` (trigger `demand`):
  the `tests` files run after the document; a `verdicts` item (`Check.equal`, `Check.holds`,
  `Check.property` over QCheck from a fixed seed), and the document's diagnostics. `prelude` and
  `setup` files run before the document and print nothing; one that fails is an error.
  A document's own error does not stop its phrases: each runs, as in a toplevel. (The OxCaml
  package runs structures instead, through `Session.run ~structure`: D25.)
- **Each run starts from a fresh environment** (`Session.reset`), so
  `playground/reset` has nothing to do. A runaway phrase is the host's timeout and restart.
- **The manifest's `examples` gain `status`** (additive, version 1): the type-error example
  expects `error`. The kit counts `code` items as printed text, each ending its line.
- **Merlin sees a page's setup and prelude through the document** (D49): the host puts them at
  the start of the document, so what they define is bound there. `context` files of role
  `prelude` or `setup` still reach runs only; a name they define is unbound in Merlin.
- **`mkOcamlEngine`'s `libraries`** are derivations that install findlib packages;
  their names are `passthru.libraries`, else `pname`. They are linked into the toplevel,
  exported to it, and embedded for Merlin. The compiler's store path is blanked from the output
  so that the package carries no OCaml closure.
- **Tested** (`checks.ocaml-conformance`, `ocaml-examples`, `ocaml-behaviour`, `tests/ocaml.spec.ts`):
  the kit in both variants under Node; fresh environments, context files, errors with places,
  Check and QCheck, hover and completion; and Chromium, Firefox and WebKit, each with the full
  headers and with none: the editor underlines a type error, a program runs, a module that
  does not compile and failing probes each fall back to the JavaScript toplevel.

### D23. The Koka package (2026-11-30)

*The package and its checks now live in the repository `paidia-dev/languages` (D72); this decision stays here, and that repository's `docs/plan.md` points back.*

`languages/koka` and `modules/languages/koka.nix` (`packages.koka`, `lib.mkKokaEngine`).
Built from a pinned commit of Koka's `dev` branch and GHC 9.12.4's WebAssembly backend
(ghc-wasm-meta at the commit Koka's workflow pins).

- **Two workers.**
  - `compiler` serves `run`: Koka's `koka-playground` executable compiles the document to
    JavaScript, which the worker imports and runs. Items: `text/x-ansi` for the program's
    text, streamed; a diagnostics item for compile errors, with status `error`.
  - `lsp` serves the language features: `koka-lsp-wasm` as a reactor (D7).
- **Policy `wasm`, not `eval`.** The compiled modules are imported as `blob:` URLs, each
  module's imports rewritten to the URLs of the modules before it. The frame's `script-src`
  has `blob:`, so no `'unsafe-eval'`. Each run imports afresh, so runs share no state. Why:
  the smaller policy, and Koka's runtime keeps state in its modules.
- **The reactor.** `reactor.patch` makes `LanguageServer/Run.hs` run the server on a thread
  that reads a channel, fed by an exported `handleMessage :: JSString -> IO ()`, and write
  through a `foreign import javascript` call. `Main.hs` exports `start` and `handleMessage`.
  - Link flags: `-no-hs-main -optl-mexec-model=reactor "-optl-Wl,--export=start,--export=handleMessage"`.
  - `post-link.mjs` writes the JSFFI glue from the unoptimised module; the worker defines
    `setImmediate` (a `MessageChannel`) for it. The link step itself needs Node.js.
  - Messages in are framed like stdio (`Content-Length`), out are bare JSON.
  - Documents are `playground:///…` for the host and `file:///…` for the server; the worker
    rewrites URIs both ways.
- **Classic workers, not module workers.** A module worker started from a blob: URL inside
  the opaque frame fails in Chromium (no message; Firefox and WebKit start it). So both
  entries are bundled as classic scripts and load in the background; the world queues early
  messages (docs/protocol.md §3.1).
- **Files.** `stdlib.json` holds the standard library's sources and every module
  precompiled by the compiler at build time (a run compiles only the program, about a
  second); both workers read it. Download, brotli: compiler 2.7 MB (koka.wasm 2.2 MB),
  language server 3.4 MB (koka-lsp.wasm 2.9 MB), 5.6 MB for both (stdlib 0.4 MB shared);
  20 MB and 25 MB unpacked.
- **Grammar.** Koka's own `koka.json` from its source, with its licence (Apache-2.0).
- **Examples.** `hello`, `handler`, `exceptions` are in the manifest. `type-error` is not:
  the kit requires status `ok` of an example with `expected`. `languages/koka/check.ts`
  (`checks.koka-examples`) runs all four, the error one against its diagnostics.
- **Known limits.** Koka's JavaScript backend on this commit gets some programs wrong
  (the lens library's `compose`; an exception of a `trees` program escapes its handler);
  the examples avoid them. D59 found a cause (a self tail call that reads a parameter after
  assigning it) and makes Run refuse such programs. A compile cannot be interrupted: the
  host's timeout restarts the worker. The server completes from the last module that compiled.
- **`mkKokaEngine pkgs { modules = { "my/lib" = ./lib.kk; }; }`** adds modules to import,
  precompiled with the standard library.
- **`flake.lib`** is now an option (`modules/language-lib.nix`) so each language adds its
  engine builder.

### D24. The Effekt package (2026-11-30)

*The package and its checks now live in the repository `paidia-dev/languages` (D72); this decision stays here, and that repository's `docs/plan.md` points back.*

`languages/effekt` and `modules/languages/effekt.nix` (`packages.effekt`, `lib.mkEffektEngine`).
Effekt 0.82.0.

- **The compiler** is the Scala.js build of Effekt's compiler that effekt-lang.org's online
  editor runs, with the standard library compiled into an in-memory file system. Effekt
  publishes no such artifact (a release is a JVM jar). effekt-lang/effekt-website's weekly
  workflow builds it from the newest release tag and commits it as `src/effekt.js`; the module
  maps a release to that commit and fetches the file, pinned by hash. The build is not
  reproducible, so each release has its own commit, the first after the release. The module's
  header says how to move to a newer release. Licences: Effekt (MIT), Kiama (MPL-2.0, compatible
  with GPL-3.0-or-later), Scala and Scala.js (Apache-2.0).
- **Two workers**, both classic scripts that load the same `effekt-compiler.js` with
  `importScripts`, so a browser fetches it once. Each is bundled with the workers' shared code.
  - `compiler` serves `run`: type-check, compile for the `js-web` backend, run. Items:
    `text/x-ansi` for the program's text, streamed; a diagnostics item (compile errors,
    warnings, a runtime error at the origin, after what was printed), status `error` if any
    error.
  - `lsp` serves the language features from the compiler's `typecheck` (diagnostics, checked
    300 ms after the last change) and `infoAt` (hover: kind, declaration with its type, doc
    comment). While the program has type errors the compiler knows no types, so hover shows the
    declaration as written in the document or an imported module, and says so.
  - Completion is lexical: the compiler's JavaScript build exports none and keeps no scopes.
    It offers keywords, the document's own names, the declarations (with signatures and doc
    comments) of the modules it imports and of the prelude, and module paths after `import`.
    After a dot it offers every function.
- **Policy `wasm`, not `eval`.** The program becomes an ES module exporting a function of
  `(module, exports, console, load)`, imported from a `blob:` URL (D6). The function's
  `console` is where `println` writes.
- **Files.** Download, brotli: both workers 0.51 MB (the compiler, 0.50 MB, is shared); 5.4 MB
  unpacked. No WebAssembly, no SharedArrayBuffer.
- **Grammar.** Effekt's own, from its VS Code extension (MIT), with its licence.
- **Examples.** `hello`, `handler`, `exceptions` are in the manifest; `type-error` is checked
  by `languages/effekt/check.ts` (`checks.effekt-examples`), with a warning, a runtime error, a
  program without `main` and a missing import.
- **Known limits.** The compiler is many times slower in JavaScript than on the JVM where
  overloads abound (a type error that tries 80 of them lists each; programs of the size of a
  lens library take minutes). The first run checks the standard library (~1 s) and keeps it.
  The run's timeout is 120 s. A compile cannot be interrupted: the host's timeout restarts the
  worker. A program that waits on the event loop (a timer, a promise) loses what it prints
  after `main` returns. Scala.js's WebAssembly backend would be faster but needs Wasm 3.0 and
  drops `@JSExport`, which the compiler's entry point is.
- **`mkEffektEngine pkgs { modules = { "my/lib" = ./lib.effekt; }; }`** adds modules to
  import (`import my/lib`).

### D25. The OxCaml package (2026-11-30)

*The package and its checks now live in the repository `paidia-dev/languages` (D72); this decision stays here, and that repository's `docs/plan.md` points back.*

`languages/oxcaml` and `modules/languages/oxcaml.nix`; `lib.mkOxcamlEngine pkgs { libraries; sources; }` and
`packages.oxcaml` follow D19. It is the OCaml package (D22) built by OxCaml's compiler and tools.

- **One set of sources.** The build takes `languages/ocaml`'s dune project and replaces one
  file, `lsp/lsp_toolchain.ml` (the server's name, Merlin's version, which OxCaml's build leaves
  unsubstituted, and the modes hover shows: `Mode_enclosing`, on a line below the type). What
  the two toolchains disagree on became code that works with both:
  - `Init` is `init.common.ml` (`Direct.initialize`, js_of_ocaml 6.5.0 and later) or
    `init.jsoo.ml` (`JsooTop.initialize`, 6.3.x), chosen by a dune rule that looks at the
    installed library;
  - `Char.Ascii` (OCaml 5.4) is a local function; the channel flushers are eta-expanded
    (OxCaml reads a partial application as `local`);
  - the JavaScript toplevel is compiled with `--enable use-js-string`: OxCaml's build turns it
    off and its toplevel then fails as it starts;
  - the worker glue is `languages/ocaml/glue.ts`, `start(language)`; each package has a
    `toplevel.ts` that calls it, and `build.ts` takes the entry as an argument. The code items
    and diagnostics carry the package's language id.
- **The toolchain** is opam's: `opam-nix` solves over `oxcaml-opam-repository` and
  `opam-repository` (three flake inputs, each at a commit; D17's rule that moving one is a
  decision), and every package of the solution is a derivation (`_oxcaml/toolchain.nix`).
  - Exact versions: compiler `5.2.0minus39` (5.2.0+ox), js_of_ocaml and wasm_of_ocaml
    `6.3.2+ox`, Merlin `5.2.1-502+ox2`, QCheck. The solver takes minutes over these
    repositories if left to choose, and OxCaml builds each tool for one compiler release.
    OxCaml's 5.4 release has no Merlin yet.
  - Import-from-derivation, evaluated only for OxCaml's outputs and for a consumer that
    enables the language. Nothing comes from a cache (OxCaml's serves its CI only): the first
    build compiles the compiler and the tools, about half an hour.
  - `libraries` maps an opam package to a version; it is solved with the toolchain, linked
    into the toplevel and packed for Merlin like the OCaml package's (D22).
  - `sources` (2026-12-01) maps a dune library's name to its directory, for a library with no
    opam package: it must be built by the scope's own compiler, so it is vendored into the
    engine's dune project (`vendor/<name>`). Its units join the toplevel's export list and its
    interfaces Merlin's packs (`EMBED_LOCAL` in `embed.sh`). `oxcaml-sources` runs a
    program against `languages/oxcaml/fixtures/greeting` in both toplevel variants and checks
    its hover.
  - binaryen: opam builds it with ninja, which opam-nix does not map; nixpkgs' stands in.
- **Rigid ids.** OxCaml's type checker numbers each rigid variable of a kind's decision diagram
  `2^(word_size - 3)` plus a hash: above 2^61 in the `.cmi` files the native compiler writes,
  which a 32-bit runtime cannot read ("input_value: integer too large"), and from 2^29 in the
  type checker compiled to JavaScript or WebAssembly. Two patches read the one as the other:
  `js_of_ocaml-rigid-ids.patch` (also checks that dropping the hash's 30th bit reordered no
  diagram) and `wasm_of_ocaml-rigid-ids.patch` (`marshal.wat`; no order check). Both toplevels
  and Merlin load the `.cmi` files with them; without the second, the WebAssembly toplevel
  stops at its first interface. Written for this repository; the idea is the same.
- **Variants** as the OCaml package (D8): the toplevel as `wasm` (probes `gc`, `exceptions`,
  `tail-calls`, policy `wasm`) and `js` (policy `eval`), Merlin as js_of_ocaml (`wasm` policy).
  O10 is answered: wasm_of_ocaml 6.3.2+ox runs the toplevel. Merlin stays js_of_ocaml's, as in
  D22 (O2, tried on the OCaml package only).
- **Sizes** (brotli, and gzip for `cmis-0.bin`, D19): WebAssembly variant 6.7 MB (Merlin
  4.1 MB, toplevel 2.6 MB: module 2.1 MB, loader 0.4 MB), JavaScript variant 5.4 MB (Merlin
  4.1 MB, toplevel 1.3 MB). Merlin is larger than the OCaml package's (3.0 MB) because
  OxCaml's interfaces are. Its largest files:
  `cmis/cmis-0.bin` 10.6 MiB, `ocaml-js.js` 11.2 MiB.
- **Grammar.** `languages/oxcaml/grammar.ts` writes `oxcaml.tmLanguage.json` from the OCaml
  grammar, with OxCaml's additions as an injection grammar (`source.oxcaml`): `local_`,
  `global_`, `exclave_`, `stack_`, `once_`, `unique_` (no longer identifiers); mode annotations
  (`@ local once`, `@@ portable`) and the modalities after `mod`; unboxed types, literals,
  tuples and records (`float#`, `#1.0`, `#(`); layouts after a colon (`: value mod portable`,
  `float64`). A test regenerates it and tokenises samples, among them the append operator
  `xs @ ys`, which stays an operator. A mode name used as a variable after `@` would be
  coloured; that is the price of not parsing.
- **Examples:** `hello`, `local` (`val sum : int list @ local -> int`), `later-use` (modes
  that follow from a call further down) and `mode-error` (a local reference returned; status
  `error`, nothing printed: see the next item).
- **A document runs as the structures of a compiled file** (2026-12-01). OxCaml infers modes
  across a structure: a function's `local` or `once` parameter, or a `unique` use, may follow
  from a call further down. A toplevel that finishes each phrase has fixed them as `global`,
  `many` and `aliased` by then, so programs that compile as a file, and that Merlin accepts,
  failed here with mode errors. Decision: the OxCaml toplevel types the definitions of a
  document as one structure and then runs it, whether `;;` separates them or not
  (`Session.run ~structure:true`, `languages/ocaml/session`). Why: a program runs exactly when
  it compiles, which is what Merlin reports.
  - A toplevel directive ends a structure: the definitions up to each are one structure.
  - An expression that ends a structure is split off and runs after it, so that the toplevel
    prints its value (`- : int = 42`); with other items it prints only the signature. It runs
    only if the structure did. A later use in that expression cannot fix an earlier
    function's modes.
  - A type error anywhere in a structure stops that structure: nothing of it runs or prints,
    and one diagnostic reports the error at its place. The next structure (after a directive)
    runs as before. A syntax error still ends the run, after the structures before it. An
    exception stops the rest of its structure; the diagnostic is at the structure's start.
  - One answer per structure: its output first, then the toplevel's `val`, `type`,
    `module` and `exception` lines for all its definitions (the toplevel prints them after the
    structure has run), with the whole structure as the source range. The OCaml package keeps
    its phrase-by-phrase answers: each definition's output, then its `val`, and an error stops
    only its item. Typing as one structure would cost it the definitions that compile,
    and it has no modes to infer.
  - The session option is `structure`: `Session.run`, `Program.run` and `playgroundOcaml.run`'s
    `options` argument carry it; `start(language, structure)` in `glue.ts` sets it, and OxCaml's
    `toplevel.ts` passes `true`. It applies to the prelude, setup and tests as well.
  - Not done: per-definition output and source ranges inside a structure. The toplevel's API
    runs and prints a typed structure as a whole (`Toploop.load_lambda` is not exported), and
    typing the items one by one is what loses the modes.
- **Tested** (`checks.oxcaml-conformance`, `oxcaml-examples`, `oxcaml-structure`,
  `tests/oxcaml.spec.ts`): the kit and the examples in both variants under Node;
  `languages/oxcaml/structure.check.ts` (parameters that are `local once`, `local` or `unique`
  from a later use, `;;`, each kind of definition printed, a final expression, a directive, a
  type error and an exception stopping their structure); and Chromium, Firefox and WebKit, each
  with the full headers and with none: the editor colours `local_` and underlines a mode error,
  a program using `local_` and `stack_` runs, and a module that does not compile and failing
  probes each fall back to the JavaScript toplevel. The OCaml package's `behaviour` check is not
  repeated (its session and harness are shared: `languages/ocaml/harness.ts`).

### D26. The Haskell package (2026-11-30, rebuilt on ghc-wasm-meta and extended 2026-12-01)

*The package and its checks now live in the repository `paidia-dev/languages` (D72); this decision stays here, and that repository's `docs/plan.md` points back.*

`languages/haskell` and `modules/languages/haskell.nix` (`packages.haskell`,
`lib.mkHaskellEngine pkgs { packages ? (hs: [ ]), language ? null, extensions ? [ ] }`): the
route of D15, built.

- **Default language** (2026-12-01): `language` (`"GHC2024"`) and `extensions` (`[ "LambdaCase" ]`)
  are a cabal file's default-language and default-extensions. They go to every compile, Run
  and the editor's alike, as `-X` flags from the package file `ghc-options.json`. The default is
  the newest edition this GHC knows, GHC2024, not GHC's own GHC2021: the author's standing
  choice is the latest language standard wherever it helps. `language = null` gives GHC's.
  `haskell-packages` runs a GHC2024 program with no pragma.

- **What runs.** GHC 9.14.1 (ghc-wasm-meta's binary distribution of 2026-07-31, the `ghc-wasm-meta`
  input, the commit Koka pins): the GHC API and a driver module, linked by `dyld.mjs` into one
  memory, running the program in GHC's bytecode interpreter. No SharedArrayBuffer, threads or
  JSPI. Everything is built here from that one compiler (`modules/languages/_haskell/`): the
  boot libraries' shared objects and `.dyn_hi` files, the three linker scripts (`dyld.mjs`,
  `prelude.mjs`, `post-link.mjs` of its library directory), the driver
  (`languages/haskell/driver/Playground.hs`) and the Hackage packages, so they agree by ABI.
  The root file system is laid out as GHC's own `playground001.sh` does.
- **Why not the published build (2026-12-01).** The first version used haskell-wasm/ghc-in-browser
  (commit `c57d8b6`, a GHC 9.14.0 snapshot of 2025-10-31). Packages for it need `.hi` files and
  shared libraries from that exact compiler. It is not reproducible: ghc-in-browser publishes
  only its output (no build scripts), GHC's CI built it from the `ghc-9.14-playground` branch,
  and no bindist of that date exists (ghc-wasm-bindists has 2025-10-11 and 2025-11-01). Its
  driver was 100 lines (`playground001.hs` of GHC's testsuite at commit `9e93bbe`), so the
  whole root file system is rebuilt from the released toolchain instead: it costs a larger
  compile (nothing to download that the old build did not) and a GHC that is not byte-identical
  to the published one, and gains packages, TH from any package, hover and completion, and a
  compiler that moves with `nix flake update`.
- **One worker, `ghc`, serving `lsp` and `outputs`.** GHC's session is not reentrant, so
  requests queue (a typecheck that a newer edit has superseded is skipped); a second worker
  would double the memory. Policy `eval`: the linker builds the driver's imports with
  `new Function`. A classic worker; the linker, which uses top-level `await`, is bundled into
  `ghc.mjs` and imported from a `blob:` URL.
- **Changes to the build's files.**
  - `dyld.mjs` imports the WASI shim from a CDN at run time. The shim
    (haskell-wasm/browser_wasi_shim, commit `f340f01`; MIT OR Apache-2.0) is pinned by hash,
    bundled from its source, and the one import line is patched (`build.ts` fails if the line
    changes).
  - The root file system is split at build time (`rootfs.ts`): each shared library is a file of
    its own, and the other files are one pack with an index. The worker compiles a library
    straight from its download (a `fetchWasm` that answers from the file), so a 169 MB library
    is never copied into JavaScript memory. Left out as GHC's packaging does: static and
    profiling libraries, `.hi` files of the static way, documentation, Cabal, haddock and
    haskeline; and the interface files of the `ghc` package (only a program importing `GHC.*`
    reads them). The shared objects are not run through `wasm-opt -Oz` as GHC's packaging does:
    it needs 55 GB of memory for GHC's library and saves 20% raw but nothing compressed
    (21.9 MB against 21.6 MB).
  - A package's entry names its directory `${pkgroot}/../lib/…`, so GHC asks for
    `/tmp/hslib/lib/../lib/…/lib.so`; the worker normalises the path. `system-cxx-std-lib`
    names the SDK's directory in the store; it is rewritten to `/tmp/clib` (a program that
    imported `text` failed to load the C++ library).
  - The shim's `lineBuffered` holds the last line until a newline; the worker replaces it so
    that a program's `putStr "x"` appears in its own run.
- **`run`.** `status: "ok"` with `text/x-ansi` items (the program's stdout streamed, its
  stderr). A compile error gives `status: "error"` and a diagnostics item, from
  `-fdiagnostics-as-json` (one JSON object per stderr line, with span, code and message; GHC
  9.14.1 puts a `•` before the first paragraph, which is dropped). An exception the program
  does not catch ends the run with `status: "error"`; GHC reports it as a panic, which the
  worker unwraps to the exception's text. GHC's `[1 of 2] Compiling` line is dropped. Hidden
  context files are not used. `timeoutMs` is 120 s.
- **Diagnostics while typing** are the same call with `-fno-code -Wall` (a typecheck, 20 to
  100 ms once GHC is up).
- **Hover and completion (2026-12-01).** The driver has two more entry points, over the same
  session, both with `-fno-code` and the type, typed-hole and out-of-scope errors deferred, so
  that a module with one still answers. They typecheck the module, build its HIE tree
  (`GHC.Iface.Ext.Ast.mkHieFile`, as HLS does), and read it.
  - `textDocument/hover`: the smallest node at the position: each identifier in it with its
    type (`name :: type`), else the node's type (`:: type`), as a `haskell` code block.
    Evidence variables are not shown. No documentation text (GHC has none for a name without
    its `.haddock`).
  - `textDocument/completion`: the module's global scope (`tcg_rdr_env`: its top level and
    every import), each name with its kind and its type as `detail`, and the local binders
    (arguments, `let`, `where`, pattern variables) whose scope contains the position. About
    260 names in the Prelude alone; a module importing `Control.Lens` gets some 1500. A module
    that does not parse gets `[]`. A document that is `Main` and has no `main` gets one
    appended for the query (GHC stops before answering otherwise).
- **Hackage packages (2026-12-01).** `lib.mkHaskellEngine pkgs { packages = hs: [ hs.lens
  hs.optics ]; }`, or `[ "lens" "optics" ]`: names, or a function of `pkgs.haskellPackages`,
  so a site's native build and its playground use the same versions and sources.
  - `_haskell/closure.nix` takes each package and its library dependencies
    (`propagatedBuildInputs`; GHC's own libraries are `null` in that set and are skipped) with
    their `src`, the revised `.cabal` file and patches nixpkgs applies (`prePatch`, `patches`,
    `postPatch`) and its `-f` flags.
  - `_haskell/packages.nix` builds them with the wasm32-wasi GHC and cabal, offline: each
    package becomes a tarball of a `file+noindex` repository, so the solver picks only what the
    requested packages need (nixpkgs' closure also holds test and benchmark dependencies, which
    would have to be solvable). Test suites, benchmarks, executables and internal libraries
    nobody names are cut from each `.cabal` file (`_haskell/cut-stanzas.sh`). `allow-newer`
    and `installed` for the boot libraries are ghc-wasm-meta's `cabal.project.local`. Shared
    (`shared: True`). lens, optics and their 40 other packages
    build in about two minutes.
  - The result is merged into the rootfs: package entries into `package.conf.d` (paths as the
    boot libraries', `dynamic-library-dirs` the one directory every shared library is in),
    `.dyn_hi` trees beside the boot libraries', libraries next to theirs. Each package's
    licence file goes to `licenses/<package>/` in the package.
  - **Template Haskell works.** A splice runs in GHC's interpreter; the packages' shared
    libraries are loaded through the linker (`dyld.mjs`) as boot libraries are. `makeLenses`,
    `makePrisms`, `makeFieldLabelsNoPrefix` (lens, optics-th) run in the browser GHC under the
    conformance kit's Node host (`languages/haskell/packages.check.ts`).
    A splice runs whenever GHC typechecks the module, so also while typing (diagnostics, hover,
    completion), not only on Run. It is contained as everything else is (no network, an
    in-memory file system), but unbounded: a splice that does not end blocks the worker until a
    `run` times out and restarts it. Left so; a bound would need a timeout for language-server
    requests in the host.
  - Licences of lens and optics and their closure (read from the package entries): BSD-2-Clause
    (lens, adjunctions, semigroupoids, invariant, indexed-traversable), BSD-3-Clause, MIT
    (base-orphans, call-stack), ISC (th-abstraction): all compatible with GPL-3.0-or-later.
  - Without `packages` the package has none of this: its files are the boot libraries'.
- **Grammar.** Shiki's `haskell` (`@shikijs/langs` 4.6.0, from the language-haskell extension,
  BSD-3-Clause; Shiki is MIT), as JSON with both licences. Licences of the parts of the build:
  `languages/haskell/LICENSES.md`.
- **Size** (what a reader downloads: brotli for scripts and WebAssembly, gzip for the `.so`
  libraries and the `.pack`, D19): 52.6 MB without packages (264 MB unpacked; the libraries
  45.1 MB gzipped), 63.7 MB with lens and optics (+11.1 MB: the 45 packages' libraries and
  interface files). GHC's library is
  169 MB raw: `assemble` stores a file over 25 MiB as parts of at most 24 MiB, which the
  host joins, so the package needs no waiver.
- **Measured** (the e2e spec, local server): see `tests/haskell.spec.ts`; Node.js: GHC ready in
  about 3 s, a lens program with a splice about 2 s the first time, hover and completion about
  0.2 and 0.4 s.
- **Examples:** `hello`, `classes` (a type class) in the manifest; `type-error` (status `error`)
  runs in `languages/haskell/check.ts` (`checks.haskell-examples`), which also runs an
  exception, a program without `main`, a syntax error, output without a newline, a program
  using `text`, hover and completion.
- **Tested:** `checks.haskell-conformance` (diagnostic, hover, completion, every example),
  `haskell-examples`, `haskell-packages` (lens with `makeLenses`, optics with generated and
  generic labels, a type error and hover and completion with lens), `tests/haskell.spec.ts` in
  the three browsers (run, hover, completion, then a type error underlined while typing).
- **Left open.** `import GHC.*` fails (the `ghc` package's interface files are left out: 37 MB);
  hover has no documentation; completion has no module names, and offers a name once per
  import path it came from only if its label differs.

### D27. The JavaScript and TypeScript packages (2026-11-30)

*The package and its checks now live in the repository `paidia-dev/languages` (D72); this decision stays here, and that repository's `docs/plan.md` points back.*

`languages/typescript` and `modules/languages/typescript.nix`: `packages.javascript` and
`packages.typescript` (ids `javascript`, alias `js`; `typescript`, alias `ts`) from one
worker build. D21's route, with TypeScript 6.0.3's `lib/typescript.js` from its npm
tarball, fetched in Nix by the hash `package-lock.json` records (Apache-2.0, with its
notices beside it). No `@typescript/vfs`: the host is a page of code over `libs.json`.

- **Two workers, the same files in both packages.**
  - `lsp`: TypeScript's language service over an in-memory host holding the open
    documents, `libs.json` (the closure of `lib.es2023.d.ts`, no DOM, and a small
    declaration of `console` and the timers) and nothing else. Diagnostics (syntactic and
    semantic), hover (`getQuickInfoAtPosition`), completion (`getCompletionsAtPosition`,
    trigger `.`). Every file is a module (`moduleDetection: force`), so open documents never
    share a scope.
  - `run`: `transpileModule`, then `import()` of a `blob:` module: policy `wasm`, no
    `'unsafe-eval'`. Top-level `await` works.
  - Two, not one, so that a program that never ends costs a restart of the runner and
    not of the editor's diagnostics; typescript.js is loaded by `importScripts` in each.
- **One build, two languages.** `config.json` in each package (`{ language, outputs }`) is
  what the workers read: the language service is strict for `typescript` and has
  `checkJs: false` for `javascript` (syntax errors only), and the run worker declares
  the outputs the manifest does. The manifest's `outputs` and `config.json` come from one
  Nix value, so they cannot differ.
- **Outputs.** `run` (both): `console.log`, `info` and `debug` are stdout, `warn`, `error`
  and `trace` stderr, `text/x-ansi`, streamed; a syntax error is a diagnostics item and
  status `error` without running. The run ends when the module and the timeouts it set have
  finished (up to 15 s; intervals are then cleared); an uncaught exception, an unhandled
  rejection or a failed import prints `Uncaught <Name>: <message>` on stderr, status `error`.
  Each run imports afresh and deletes the globals the program added. `js` (TypeScript
  only, trigger `change`): the transpiled program as a `code` item, `language: "javascript"`.
  Values print as Node does (`languages/typescript/inspect.ts`), errors without a stack
  (stacks differ by engine), arrays never in columns.
- **No type check before a run.** As with `tsc`, a type error does not stop the emit: the
  editor shows it, the run runs.
- **Grammars.** Shiki's `javascript` and `typescript` (`@shikijs/langs` 4.6.0, MIT, from
  Microsoft's TypeScript-TmLanguage), extracted by `languages/typescript/grammar.ts` with
  Shiki's licence.
- **Sizes** (brotli): `typescript.js` 1.15 MB (9.1 MB unpacked), `libs.json` 36 kB, the two
  workers' own code 10 and 13 kB. A reader downloads the language worker and the run worker:
  1.2 MB each, the compiler being the same file in both.
- **Limits.** No module imports (`import "./x"` fails: there is one document, and no
  network); a program that needs the DOM has none; `console.table`, `time` and `count` are
  not provided. TypeScript 7 (native) has no browser build yet: revisit at 7.1 (D21).
- **Tested.** `javascript-conformance`, `typescript-conformance` (diagnostic, hover,
  completion, each example, cancellation), `*-examples`, Vitest for `inspect` and positions,
  and `tests/javascript.spec.ts`, `tests/typescript.spec.ts` in Chromium, Firefox and WebKit.

### D28. The Python package (2026-11-30)

*The package and its checks now live in the repository `paidia-dev/languages` (D72); this decision stays here, and that repository's `docs/plan.md` points back.*

`languages/python` and `modules/languages/python.nix`: `packages.python` (id `python`,
aliases `py`, `python3`, extensions `.py`, `.pyi`). D21's route, in two workers.

- **`run`: Pyodide 314.0.8** (CPython 3.14 on WebAssembly), from its `pyodide-core` release
  tarball, pinned by hash. Loaded offline from the package's files: no package index, so the
  standard library only. Its loader is an ES module; the classic worker imports it with
  `import()` of `self.playground.url(…)`. `runner.py` runs each program in a fresh namespace
  and streams stdout and stderr as `text/x-ansi`. An exception ends the run with its
  traceback, status `error` and a diagnostic at its line.
- **No interrupt.** `KeyboardInterrupt` needs SharedArrayBuffer (D7). A program that never
  ends is the host's timeout, which restarts the run worker.
- **`lsp`: ty** (Astral's type checker and language server, MIT), built to WebAssembly from
  the ruff monorepo at tag 0.17.6 (`_python/ty.nix`; every crate by its Cargo.lock checksum,
  wasm-bindgen's tool at the crate's exact version). Diagnostics, hover, completion and
  semantic tokens (modules show as namespaces, which the grammar cannot tell). Its typeshed
  is built in.
- **Two workers, not one,** so a runaway program restarts the runner and not the editor.
- **Grammar:** Shiki's Python grammar (MIT).
- **Size:** 12 MB brotli (36 MB on disk), most of it Pyodide's standard library and ty's
  module.
- **Licences:** Pyodide MPL-2.0, CPython PSF-2.0, ty MIT; all compatible.
- **Checks:** `python-conformance` (a diagnostic, hover, completion, every example,
  cancellation) and `python-examples`; `tests/python.spec.ts` in three browsers.

### D29. The Rocq package (2026-11-30)

*The package and its checks now live in the repository `paidia-dev/languages` (D72); this decision stays here, and that repository's `docs/plan.md` points back.*

`languages/rocq` and `modules/languages/rocq.nix`: `packages.rocq` (id `rocq`, aliases `coq`,
`v`, extension `.v`). D21's route: coq-lsp's WebAssembly worker, with Rocq 9.1.0 and its
Stdlib.

- **The artifact.** The coq-lsp 0.2.4 VS Code extension (`.vsix`), from Open VSX, by the hash of
  the file (LGPL-2.1-or-later, GPL-3.0-or-later in each file's header). Its `wasm-bin/`
  is the worker: `wacoq_worker.js` (waCoq, from jsCoq, bundled), `wacoq_worker.bc` (the
  server as OCaml 4.12 bytecode, 10.6 MB), `ocamlrun.wasm` (the bytecode interpreter) and the
  stubs of the C libraries, and `core-fs.zip`, the file system it boots with. Why 0.2.4:
  GitHub's 0.2.5 release has sources only, and Open VSX and the Marketplace have no
  0.2.5 `.vsix`; moving to a newer one is a change of URL and hash in the module.
- **No SharedArrayBuffer.** Checked, in Node's world and in the browsers (below). coq-lsp uses
  it only for interrupts: the client shares an `Int32Array` that the server polls, and the
  worker falls back to an `ArrayBuffer` when it is absent (the server logs that interrupts
  are off). So a check cannot be stopped from inside; the host's timeout restarts the worker
  (docs/protocol.md 4.4), as for every language here (D7).
- **One worker, serving `lsp` and `outputs`.** `languages/rocq/worker.ts`, bundled to
  `worker.js`, loads coq-lsp's `wacoq_worker.js` with `importScripts` and stands between it and
  the host. Two workers would each load Rocq and its library. What the adapter does:
  - gives the vendored worker its base URI (empty) and maps the paths it fetches to the
    package's files (`fetch` answers only those, protocol 3.1); it reads
    `wasm-bin/core-fs.zip` and `wacoq_worker.bc` through `fetch`;
  - captures the vendored worker's `message` listeners and `postMessage` while it loads, so
    that it takes strings from the host and posts strings to it (the vendored one posts
    objects, which the frame drops), and so that the `playground/*` methods never reach coq-lsp;
  - maps each document's URI to `file:///<identifier>.v` and back. coq-lsp takes the file's
    name for the module's, and a document whose name is no identifier (`my-example.v`) never
    finishes checking, so a request for its end waits for ever;
  - holds `hover`, `completion` and `definition` until the server has checked up to the
    position (it first asks for the goals there): coq-lsp answers these at once, or fails with
    "Document is not ready", and a host asks right after opening;
  - answers `initialize` with the playground capability added to coq-lsp's own, and sets
    its options (`show_notices_as_diagnostics`, `show_coq_info_messages`, `eager_diagnostics`);
  - **drives the checker.** coq-lsp does one step of checking per call of `icoq.idle()`, which
    the vendored worker makes every 200 ms: fifty sentences would take ten seconds. The
    adapter calls it in a loop (through a `MessageChannel`, so timers do not clamp it) while
    messages are flowing, and stops 300 ms after the last;
  - reports readiness through `self.playground.starting`, once coq-lsp has registered its
    callbacks;
  - tells the vendored worker it is a `DedicatedWorkerGlobalScope`, which the conformance
    kit's Node worker thread is not (the vendored code picks Node's APIs otherwise).
- **Outputs.** `outputs.json` is read by the worker and by Nix, so the manifest cannot differ.
  - `run` (trigger `run`, `timeoutMs` 120000): the whole document checked. The adapter asks
    for `proof/goals` at the end of the text, which makes coq-lsp check everything before it,
    then takes the diagnostics it published. Information (severity 3: what `Compute`, `Check`,
    `Print`, `Search` print) is one `text/plain` item each, in document order, as Rocq prints
    it (indented by five columns for a value). Hints (4: "x is defined") are dropped.
    Warnings and errors are one diagnostics item; an error makes the status `error`. A `Fail`
    command prints its message and is not an error. With hidden files the adapter checks a
    second document made of prelude, setup, the text and tests, and maps the lines back.
  - `goals` (trigger `demand`, needs `position`): coq-lsp's `proof/goals` at the cursor with
    `pp_format: "Str"`, as `text/plain`: `N goals`, the first one in full (hypotheses,
    a rule, the conclusion), the others as `goal i is:` statements, then messages, shelved
    and admitted goals, and the error.
- **Editor.** coq-lsp's own diagnostics, hover (the type of the identifier) and
  completion (identifiers in scope; `isIncomplete`). The grammar is vscoq's `coq.json`
  (MIT, Christian J. Bell) from the extension, with its licence beside it.
- **The library, repacked.** `languages/rocq/repack.py` drops the `.v` sources and `.glob`
  tables from `core-fs.zip` (40 of 110 MB; checking reads `.vo` only) and stores the rest
  uncompressed, so that brotli works across the archive: 25.4 MB instead of 43.9 MB.
- **Sizes** (2026-12-02, D19: `core-fs.zip` and the `.bc` are gzip, which a host leaves as
  it stores them, 38.9 MB for the package; `core-fs.zip` 36.5 MB, `wacoq_worker.bc` 1.9 MB;
  before, brotli estimated 27.3 MB, of which `core-fs.zip` 25.4 MB, and a host sent 81.5 MB) (70 MB
  unpacked), `wacoq_worker.bc` 1.3 MB, `ocamlrun.wasm` 0.3 MB, `wacoq_worker.js` 72 kB,
  the adapter 10 kB. 83 MB unpacked. The worker unpacks the archive into memory at every
  start (about a second in Node), then Rocq loads what a document requires.
- **Limits.** Only the library that ships in the archive loads: a `Require` of anything
  else fails, and there is no network. No interrupt (above). Rocq itself is bytecode run by an
  interpreter that is WebAssembly, so heavy computation (`Compute` on large terms, `lia`,
  `auto` with a deep search) is slower than native by a large factor; `vm_compute` is
  disabled in this build. The server logs "file not in workspace" for each document (there
  is no workspace), which does not matter. Ltac2 and the other plugins that ship with Rocq
  are present; no opam libraries (MathComp and the like).
- **Tested.** `rocq-conformance` (diagnostic, hover, completion, each example on both
  outputs, cancellation), `rocq-examples`, Vitest for `render.ts`, and `tests/rocq.spec.ts` in
  Chromium, Firefox and WebKit, which also asserts that `SharedArrayBuffer` is undefined there.
  Each browser starts the worker, checks a document and answers in under four seconds, the
  package being served from the same machine.

### D30. The Agda package (2026-11-30)

*The package and its checks now live in the repository `paidia-dev/languages` (D72); this decision stays here, and that repository's `docs/plan.md` points back.*

`languages/agda` and `modules/languages/agda.nix` (`packages.agda`, `lib.mkAgdaEngine`).
D21's route: Agda 2.8.0 built by GHC 9.10.3's WebAssembly backend, from the agda-wasm-dist
release `v2.8.0-ghc9.10.3-r0` (MIT; `opt/agda-opt.wasm`, 31.5 MB against 104 MB unoptimised),
fetched in Nix by hash, not through npm. Needs the `simd` probe (the module also uses
extended-const, which every browser with SIMD has).

- **One Agda run per request, not a server.** Agda's `--interaction-json` loop blocks on
  stdin, which needs SharedArrayBuffer (D7). Instead every command is written to stdin before
  the program starts: Agda reads to the end of its input and exits. A run is `Cmd_load` plus
  the commands that follow it (`Cmd_goal_type_context`, `Cmd_infer_toplevel`,
  `Cmd_compute_toplevel`); a fresh instance of the compiled module (about 0.35 s for a
  document with no imports, under Node.js) answers each request and is dropped. Agda's
  warning about non-blocking stdin is harmless. RTS option `-V1`, as agda-wasm-dist advises.
- **The Agda Language Server is not used.** A wasm build exists (v11, 92 MB, not optimised),
  but it reads stdin as Agda does, so it would need the same trick and gives no hover or
  completion of its own. `lsp.ts` is a small LSP layer in TypeScript over Agda's interaction
  commands instead.
- **The world.** Agda writes its data files to `Agda_datadir` on start (they are embedded
  in the binary), so `/share` is an empty directory. WASI refuses `..` beyond the root and
  Agda walks upward looking for `.agda-lib` files, so the document's directory holds a
  `playground.agda-lib`, and so does the standard library's. A module `A.B` is written to
  `A/B.agda`; the module name is read from the document's header (`Main` if none).
- **Two workers**, both classic scripts, both loading `agda.wasm` and `stdlib.bin`:
  - `check` serves `run` (type-check; the text is `Checked M: no goals.` or the goals; errors,
    warnings, goals and unsolved metas are diagnostics; status `error` on any error),
    `goals` (`demand`, `position`: the goal under the cursor with its context, else every
    goal; at most 20) and `normalise` (`demand`, `selection`: `Cmd_compute_toplevel`).
  - `lsp` serves diagnostics (a 250 ms pause, then dropped if a newer version arrived, as a
    check cannot be interrupted), hover (the type of the name by `Cmd_infer_toplevel`, with
    `_name_` tried for an operator; a goal's context on a `?`) and completion (reserved words
    and the names in the document: no Agda run). Positions are converted between Agda's
    code-point columns and UTF-16.
- **The standard library, precompiled.** v2.3 (MIT; v2.4 targets Agda 2.9), because checking a
  module that imports `Data.Nat.Properties` takes about 135 s in WebAssembly. At build time
  `stdlib.ts` loads one module that imports the `modules` list (`mkAgdaEngine pkgs { modules }`,
  default: Data.Nat and its properties, Bool, List, Maybe, Product, Sum, Unit, Empty, Fin,
  Function, propositional equality, Nullary) with the same Agda under Node.js, and keeps the
  sources and the `.agdai` interfaces of the modules it checked (about 120 modules, 26 MB).
  Agda loads an interface when its source's hash matches. A program that imports other library
  modules would check them from source (slowly). Layout `/std/src`, `-i/std/src`.
- **Grammar.** agda-github-syntax-highlighting (MIT, commit `ba50058`), the grammar GitHub
  uses, converted from YAML by `yq`. agda-mode-vscode's grammar covers only pragmas (it
  highlights from Agda's own output), so it is no use here.
- **Sizes** (brotli): `agda.wasm` 6.8 MB, `stdlib.bin` 22.5 MB (interfaces are already
  compressed), the two workers 21 kB each: about 29 MB for a reader.
- **Limits.** No Run beyond checking (no compile, no MAlonzo or JS backend). Every diagnostic
  and hover is a whole run, so a large module is slow; hover names only top-level scope. No
  `\` input method; no prelude, setup or tests context files. A check cannot be interrupted:
  the host's timeout restarts the worker. Licences: Agda (MIT), the GHC runtime
  (BSD-3-Clause), GMP (LGPL-3.0-or-later), each with its text beside it where we have it.
- **Tested.** `agda-conformance`, `agda-examples` (`verify.ts`: the examples twice, goals,
  normalise, a syntax error, an unsolved meta, a dotted module name), Vitest for the parser and
  names, `tests/agda.spec.ts`.

### D31. The Rust package (2026-11-30)

*The package and its checks now live in the repository `paidia-dev/languages` (D72); this decision stays here, and that repository's `docs/plan.md` points back.*

`languages/rust` and `modules/languages/rust.nix`: `packages.rust` (id `rust`, alias `rs`,
extension `.rs`). Check only, as D21 says: diagnostics, hover, completion, and `expand`
(the macro at the cursor, expanded). No Run: every rustc built for the browser needs
threads.

- **rust-analyzer as a library.** Its `ra_ap_*` crates 0.0.358 from crates.io, behind
  `languages/rust/analyzer`, built by crane for `wasm32-unknown-unknown` and bound by
  wasm-bindgen (`no-modules`). One classic worker, `server.js`, holds the glue and the
  server.
- **A fixed crate graph,** as the ink! playground's: the document is the root of crate
  `main`, which depends on `std`, `core` and `alloc`, loaded from `sysroot.json` (the
  toolchain's `rust-src`, plus `hashbrown`, which std depends on). Nothing reads a file
  system, calls rustc or runs cargo. Left out: `core_arch`, `portable-simd`, `backtrace`
  and tests, which are most of the size and of the first analysis' time.
- **No code of the reader's runs.** The analysis has no proc-macro server and runs no build
  script: derive and attribute macros stay unexpanded and raise no diagnostic. Only
  declarative macros expand, and constant evaluation, within rust-analyzer's own limits.
- **Pinned:** rust-overlay's stable 1.100.1 for the build and the sources, so they agree;
  every crate by hash; salsa 0.28.5 and unicode-properties 0.1.4, which rust-analyzer is
  built against. One patch: `Path::is_absolute` is false on this target, and
  rust-analyzer asserts absolute paths.
- **Size:** 4.5 MB brotli (26 MB on disk).
- **Licences:** rust-analyzer, wasm-bindgen, hashbrown and the standard library are
  MIT OR Apache-2.0; `crates.txt` lists every linked crate's licence. Grammar: Shiki's (MIT).
- **Checks:** `rust-conformance`, `rust-examples` (with a macro expanded),
  `rust-wasm-bindgen` (the tool's version equals the crate's); `tests/rust.spec.ts` in three
  browsers.
- **Revisit** when a single-threaded `rustc.wasm` exists: Run then fits.

### D32. The Rust template (2026-12-01)
`templates/rust` and `modules/languages/lambda-template-rust.nix`: `packages.lambda-template-rust`, the
λ-calculus of `templates/typescript` (same outputs, same answers) as a Rust crate built to
WebAssembly. §6 step 5's second instance, and the pattern for a server in any language that
compiles to WebAssembly.

- **No I/O in the server.** `Worker::handle(message) -> Vec<String>` returns the messages to
  post, in order: streamed `playground/items`, then the answer. `glue.js` (20 lines) starts
  the module and posts what `handle` returns. Why: `cargo test` drives the server natively,
  as the host would, with no JavaScript.
- **JSON-RPC by hand** with `serde_json`'s `Value`: no LSP crate. The protocol is small, and
  a crate would hide what a port to another language must write.
- **One manifest.** The server answers `initialize` with the outputs of `source.json`,
  included at compile time, so the two cannot differ.
- **Synchronous.** A request is answered before the next message is read, so a cancel
  always comes after its answer. A server with long requests gives them a worker of its own.
- **Build:** crane on rust-overlay's stable toolchain, every crate by its Cargo.lock
  checksum; wasm-bindgen `--target no-modules`, its glue and `glue.js` concatenated into
  `server.js`. The module is 223 kB. Crates: `serde_json` and `wasm-bindgen` (MIT OR
  Apache-2.0, and MIT for `zmij`), listed with their licences in `lambda.crates.txt`.
- **Checks:** `lambda-template-rust-tests` (`cargo test`), `lambda-template-rust-conformance`, and
  `tests/lambda-template.spec.ts`, which runs both templates in three browsers.

### D33. Host features beyond the protocol (2026-12-01)
Answers O7 and the rest of O12.

- **Vim's key bindings, as an option.** `keymap: "vim"` in `createEditor`,
  `createPlayground` and `<Playground>`, and `keymap="vim"` on `<paidia-playground>`;
  `Editor.setKeymap` and a change of the attribute switch them live. `@replit/codemirror-vim`
  6.4.0 (MIT) loads on first use, as its own chunk, at the highest precedence so that normal
  mode takes its keys first. Ctrl/⌘+Enter still runs. Why in the core: a site cannot add a
  keymap to an editor inside the element's shadow root.
- **Copy, download and full screen stay with sites.** Each is a few lines on
  `createPlayground()` (the text, the items) or on `::part()`, and each site wants them in
  its own toolbar. The core keeps no button a site cannot remove.
- **No module-worker bridge (O12).** Chromium starts no module worker from a `blob:` URL in
  the opaque frame. Bridging it would mean the frame resolving and evaluating a package's
  module graph itself. Every package bundles its worker into one classic script instead
  (D23, `docs/guide.md`), which every browser starts.

### D34. Narrow screens and touch (2026-12-01)
The playground's layout is this repository's (`playground.css`, the editor's own styles), so
it must work at every width. Checked at 320 CSS px, the narrowest common phone, in three
browsers (`tests/narrow.spec.ts`, on a page with a viewport meta).

- **Wrap, never squeeze.** The toolbar and the tabs wrap; a button's label stays on one line. (The
  default toolbar keeps one row down to 240 px since 2026-12-07, D106.)
- **Scroll inside, never the page.** Long code scrolls inside the editor (no line wrapping,
  so indentation stays readable); tables and `pre` outputs scroll in their own box; SVG scales
  to the width, and a graph shrinks to three quarters of its size at most, then scrolls.
- **Touch.** With a coarse pointer, controls are 44 px tall (Apple's and Material's target;
  WCAG 2.2's minimum, 24 px, holds everywhere), and code is at least 16 px, since iOS zooms in
  on focus into smaller text.
- **The page's part:** a site needs `<meta name="viewport" content="width=device-width,
  initial-scale=1">`, and must not put a playground in a flex or grid item that cannot shrink
  (`min-width: 0`).

### D35. The npm package, for a site's own build (2026-12-01)
Answers O6. `packages.npm` is the npm package `paidia`, for sites that build with npm
(the wrappers, Astro) rather than load the element.

- **One package, subpath exports:** `paidia/solid` (the wrapper; first `paidia/solid/playground.css`,
  gone with D127), `paidia/astro`, `paidia/headers`, `paidia/protocol`,
  `paidia/core`, and (added later) `/element`, `/element/define`, `/highlight`,
  `/items`, `/serve`, `/build`, `/precompute`, `/exercises`, `/worker` and `/testing`; the
  list is in `packages/build/npm.ts`; D82 adds `.`, `/custom-elements.json` and the scoped
  packages `@paidia/protocol`, `/worker` and `/remote` (the first two are what
  `paidia/protocol` and `/worker` re-export now); D86 adds `/static`, `/remark`,
  `/rehype`, `/markdown-it`, `/vite` and `/astro/Playground.astro`, D87 the wrappers and editor
  data, D88 `/loader` and `/embed`. `paidia/worker`: `serve()` for a language's
  worker in TypeScript, so a
  project outside this repository can build one from the template (`docs/guide.md` §2).
  `tsc -p tsconfig.npm.json` compiles `packages/` to JavaScript with types; the Solid
  components stay JSX under the `solid` export condition, for the site's Solid plugin to
  compile, as Solid libraries ship. `packages/build/npm.ts` writes `package.json`. Licences
  are per file (D73): `protocol/` and `worker/` are MIT OR Apache-2.0, the rest GPL-3.0-or-later (all MIT OR Apache-2.0 since the D73 amendment of 2026-12-05).
- **Peers and dependencies.** What a page must hold once (Solid, CodeMirror, Lezer) is a peer
  dependency; the rest (Shiki, dagre, codemirror-vim) are dependencies. Ranges from this
  repository's exact versions.
- **From the store, by importNpmLock.** The site locks `"paidia": "file:.paidia"`
  with npm's `install-links=true`, so the package is a copy with its dependencies at the top
  of `node_modules`, each fetched by its hash; `packageSourceOverrides` puts the store path in
  place of the `file:` entry. Why not a link: Node and Vite resolve a link to its store path,
  where no `node_modules` is. Why not a registry: nothing is published (rule 2 of AGENTS.md).
  `buildNodeModules` takes no `packageSourceOverrides`, so its `npmDeps` is replaced
  (README, "In an npm build").
- **Server rendering.** The Solid components render a static shell on a server: the registry
  resolves its base on first use, and nothing is fetched while `isServer`. A `base` prop
  (a string) replaces `registry` for islands, whose props must serialise; `registry(base)`
  keeps one registry per base.
- **Astro 7's Markdown.** Sätteri, the default processor, runs no remark plugins. The
  integration pushes a Sätteri MDAST plugin (`packages/astro/satteri.ts`) onto the site's
  processor options, which Astro leaves open for integrations, and falls back to the remark
  plugin for the unified processor. Both share one transform.
- **Tested as a site would use it.** `tests/consumer` is an Astro 7 site with Solid and
  Astro's `security.csp`, locked against `packages.npm`; `checks.consumer` builds it
  (`packages.consumer-site`), and `tests/consumer.spec.ts` runs it in three browsers with
  `X-Frame-Options: DENY`: the island hydrates and runs, the fence's element runs. Astro's
  CSP leaves out Solid's hydration script, so the site lists its hash.

### D36. The repository's own site (2026-12-01)

*The site now lives in `paidia-dev/languages` (D72), where its languages are; the framework keeps `tests/consumer` as its own consumer check.*

`site/` and `modules/dev/site.nix`: `packages.site`, an Astro 7 site built the way a consuming one
is (D35), from the npm package and the Astro integration. §6 step 7.

- **Pages:** a home page with playground fences (JavaScript, OCaml); a page per language with
  its package's examples as playgrounds, highlighted at build time by the package's grammar;
  the guide and the protocol, from `docs/`. Every language; no template and no
  test package.
- **No island, no inline script or style.** The pages use the element (fences, and
  `<paidia-playground>` written by the language pages); stylesheets are files
  (`inlineStylesheets: "never"`). So the policy is a plain header in `public/_headers`,
  `default-src 'none'` with `'self'` for scripts, styles, frames and connections; the
  integration appends the frames' rules after it.
- **Tested:** `checks.site` (every page, no inline script or style, both header groups) and
  `tests/site.spec.ts` in three browsers, under that policy: the home page's JavaScript runs,
  every language page has its playgrounds, and nothing overflows 320 px.
- **Not deployed.** It is a static directory for any host that reads `_headers` (Cloudflare,
  Netlify); deploying it is the author's call.

### D37. The logic packages, from deduxit (2026-12-02)

*The package and its checks now live in the repository `paidia-dev/languages` (D72); this decision stays here, and that repository's `docs/plan.md` points back.*

`languages/logic` and `modules/languages/logic.nix`: five packages from one build of
[deduxit](https://github.com/deduxit/deduxit) (a Rust library and command line that decides
whether a sequent is provable and shows the proof, or why there is none), as D27 builds
JavaScript and TypeScript. §8 is the test that this interface fits a prover; this is the
prover on it.

- **The input.** `deduxit` = `github:deduxit/deduxit/v0.9.0`, a release tag (from 2026-12-03:
  the packages move with deduxit's releases, not with its main branch), following this
  flake's `nixpkgs`, `flake-parts`, `import-tree`, `devshell`, `treefmt-nix`, `rust-overlay` and
  `crane`: one Rust toolchain and one wasm-bindgen for both. Its other inputs (the Rocq
  library, the model checker) are only locked. `packages.deduxit-web` is its package of that
  name, the prover built for WebAssembly (0.9.0, wire level 32).
- **Licence.** deduxit is EUPL-1.2 (`AGENTS.md` rule 7 allows it, from 2026-12-02). Each package carries
  `deduxit.LICENSE` and `deduxit.THIRD-PARTY-NOTICES.txt` (the crates in the module: Apache-2.0,
  MIT, BSD-2-Clause, BSD-3-Clause, Unicode-3.0, Zlib, EUPL-1.2), and its manifest says
  `GPL-3.0-or-later AND EUPL-1.2 AND …`. The server and the grammars are this repository's.
- **No dependence the other way.** deduxit knows nothing of this repository's protocol. The
  server is a thin TypeScript layer on `serve()`: it calls deduxit's module (`deduxit_web.js`,
  bundled into `server.js`; `deduxit_web_bg.wasm` loaded with `fetch`) and translates.
  deduxit's PNG and PDF renderer module is not shipped. Policy `wasm`.

#### Packages

| Id (alias) | Suite of deduxit | Fragments (default first) | Extension |
|---|---|---|---|
| `logic` (`fol`) | ordinary logic | `classical`, `intuitionistic`, `minimal`; propositional and first-order, with equality, by what is written | `.logic` |
| `linear-logic` (`ll`) | linear logic | `classical`, `affine`, `mix`, `affine-mix`, `intuitionistic`, `intuitionistic-affine`, `cyclic`, `lambek`, `lambek-star` | `.ll` |
| `modal-logic` (`modal`) | modal logic | `K`, `D`, `T`, `KB`, `KDB`, `B`, `K4`, `KD4`, `S4`, `K5`, `KD5`, `K45`, `KD45`, `KB5`, `S5`; any `K` plus axioms (`KT4`) | `.modal` |
| `lambda` (`lambda-calculus`) | λ-terms | `system-f`, `system-f-linear`, `system-f-affine`, `simple`, `linear`, `affine`, `untyped`, `untyped-linear`, `untyped-affine` | `.lambda` |
| `calculus` (`nd`) | calculi given as rule files | `NK`, `NJ`, `NM`, `NK-DNE`, `NK-LEM`, `NJ-defined`, `NK-defined`, `NM-defined`, `LK`, `LJ`, `LM`, `LL`, `tableau` | `.calculus` |

The `lambda` id is deduxit's. The framework's λ-calculus templates are `lambda-template` and
`lambda-template-rust` (below).

#### Fragments

A fragment is the logic, mode, system or calculus a cell is read in. Two places set it:

- **The package's default,** from Nix: `lib.mkLogicEngine pkgs { fragment = "intuitionistic"; }`,
  and `mkLinearLogicEngine`, `mkModalLogicEngine`, `mkLambdaEngine`, `mkCalculusEngine`
  (one function per package: the fragments differ in kind, so one option name with one meaning
  would not fit). Through `flakeModules.default`: `paidia.languages.logic = { enable = true;
  fragment = "intuitionistic"; }`. It goes to the package's `config.json`, which the server
  reads. A default that names no fragment makes the package unavailable (the worker fails at
  start); a cell never meets it.
- **A cell's pragma:** a comment line `% fragment: intuitionistic first-order`, anywhere in
  the text, the first one counting. deduxit has no comment syntax in its sequent notation (`%`
  is TPTP's, in files it reads) and no directive, so the server defines both: a line whose first
  character other than a space is `%` is a comment, blanked to spaces of the same length before
  deduxit reads the text, so every position it reports is the document's. The words name the
  fragment either as deduxit's name (`intuitionistic-affine`) or as separate words in any order
  (`affine intuitionistic`); `propositional` and `first-order` are allowed and ignored, since
  deduxit reads quantifiers wherever they are written. A word that names no fragment is an error
  with the choices, as a diagnostic on the pragma and as status `error` on every output.

Defaults (the most general or most common, and where a choice remains, the most capable):

| Package | Default | Why |
|---|---|---|
| `logic` | `classical` | the standard one; intuitionistic and minimal are one word away |
| `linear-logic` | `classical` | Girard's linear logic; Mix, affine and the ordered modes change the rules |
| `modal-logic` | `K` | the most general system: every other adds conditions, and a countermodel shows which |
| `lambda` | `system-f` | the most capable calculus; it reads every simply typed term, and the untyped one is a pragma away |
| `calculus` | `NK` | classical natural deduction, the most capable of the natural deduction files |

#### The mapping

How each result of deduxit's wire protocol (`core/src/protocol`; the module's calls) becomes an
output (docs/protocol.md §5). A suite's verdict is always a `text/plain` line in `run`
(Verdict); the evidence is in panes of its own that Run fills too (D56): `proof` (logic,
linear logic, modal logic, calculi) and `countermodel` (logic, modal logic, and a λ-type
without terms). The other outputs are on demand.

| deduxit | Playground | Built |
|---|---|---|
| verdict of a sequent (`valid`, `not_valid`, `unknown` and a reason; linear: `proved`, `unprovable`, `unknown`) | `text/plain`, one line: `valid in classical logic`; for `unknown`, which bound was reached | yes |
| a derivation (LK, LJ, linear one- and two-sided, labelled calculi of the modal systems, natural deduction, typing derivations) | `tree`: the conclusion at the root, the premises its children, a rule at each node; an open goal is a leaf of kind `open` | yes |
| the same, drawn (`ordinary_draw`, `draw`, `modal_draw`, `rules_draw`, `lambda_draw`) | `image/svg+xml` in output `drawing`; natural deduction also as a Fitch proof (`fitch`) | yes |
| a Kripke countermodel (intuitionistic, minimal, classical, modal) | `graph` (a world a node, an arrow an edge, the model's world of kind `root`), `table` (world, atoms forced, worlds seen), and deduxit's own description of it as text | yes |
| a finite structure (first-order) | `table` (domain, constants, functions, predicates) and a line of text | yes |
| a linear refutation (`unbalanced`, `exhausted`, …) | one line of text | yes, for the two kinds the library names in prose; the others as their fields |
| the truth table, the tableau (classical, propositional) | `table` in output `table`; `tree` in output `tableau` | yes |
| proof nets (`draw_net`) | `image/svg+xml` in output `net`, with deduxit's description as text | as SVG; no `graph` (the net has no JSON form in the module) |
| a proof read as a λ-term (`term`) | `code` in output `term` | yes, intuitionistic proofs; classical ones say why not |
| a term checked (`lambda_read`, `lambda_check`) | its judgement and its normal form as text (`run`) | yes |
| a type's terms (`lambda_inhabit`, `lambda_enumerate`) | the term found, or the empty verdict with the Kripke model; the terms up to βη-equality | yes |
| reduction (`lambda_reduce`, `steps: 1`) | the term, then one `code` item per β step, streamed (`steps`) | yes |
| the session (`start`, `candidates`, `apply`, `undo`, `close`, `hint`) | see below | yes: ordinary, linear, calculi; modal and λ have no session in deduxit |
| exports (`export_as`, `ordinary_export`, `modal_export`, `lambda_export`, `rules_export`) | one `code` item per format (`text`, `latex`, `typst`, `rocq` where the suite has it) in output `export` | yes |
| normal forms, Herbrand, resolution, interpolants, negative translations (`ordinary_normalize`, `ordinary_resolve`, …) | not built | no: each is an output of its own (a table or code of steps); none changes the others |
| cut elimination, certificates, grading, the workspace | not built | no |

**Step by step.** deduxit's session document is kept by the caller and sent with every call.
The server keeps it in memory under a `ref`. Output `steps` (trigger `demand`) answers:
- an item `derivation` (kind `tree`, `ref`, button **Undo the last step** once a step has been
  taken): the derivation so far, open goals as leaves;
- one item per open goal, `goal-<n>` (`text/plain`), with a button for the goal's search
  (`close`) and one per step that deduxit's `candidates` calls legal on a formula of the goal
  (`apply`), titled `∧R on a ∧ b`; at most 60. Two more buttons, on demand (from 2026-12-03,
  deduxit 0.9.0): **Hint** asks deduxit's `hint` (a search, so never run unasked) and adds
  its first step to the goal's text with a button that takes it (`∀L on ∀x. P(x), with c`:
  the witness filled in), or says the goal cannot be proved; **Why not the other rules?**
  lists each rule that `candidates` refuses, with deduxit's message, and in a rule file each
  rule that needs a formula given, which a button cannot ask for. A step taken clears both,
  since it may number the goals anew;
- an item `status`.

`playground/action` answers by replacing `derivation`, replacing the goals that are open and
clearing those that closed. A button's `args` hold the `ref`, the goal and the step, so a
restart of the worker (D4) loses the sessions and the next button says so. `playground/release`
and `reset` drop them.
- **Splits.** A `⊗` or Mix step needs the formulas that go to the left premise. For a goal of
  up to six other formulas the server lists the splits that `split_passes` accepts; for more,
  deduxit's search (`close`) is the way.
- **Witnesses.** A quantifier step is offered with its witness left open, as deduxit allows;
  the hint's step carries one. A rule that needs a formula to be given (`∧E₁` in natural
  deduction) is not offered as a button of its own; the hint gives it with its formula.

**Diagnostics.** deduxit's errors are structured: `{ code, kind, message, details }`, and for
a text `details.span_utf16` (offsets), `line`, `column`, `found`, `expected`. A parse error, an
unknown name and a term that is not well typed (`ill_typed`, with the span of the term) become
LSP diagnostics over the span, as `publishDiagnostics` while typing and as a diagnostics item
in `run`; the message is deduxit's. Nothing is re-parsed here.

**Hover.** The connective or keyword under the cursor, with its meaning (a table of the suite's
symbols in the server: the connectives, the quantifiers, the turnstile, `[]` and `<>`, `\`
and `/\`); on the words of a pragma, the fragment's meaning. deduxit gives no hover of its
own: its calls take a whole sequent. A subformula's type or the type of a subterm would need
positions in the typing derivation, which the module does not give.

**Completion.** In a pragma: the fragments, each with its meaning. On a line that starts `%`:
the pragma. Elsewhere: the connectives and keywords of the suite, each inserting its ASCII
spelling, and the names the cell already uses.

**Grammars.** deduxit has none, so there is one per package (`languages/logic/*.tmLanguage.json`,
scopes `source.deduxit.*`): comments and the pragma, the turnstile, quantifiers, connectives,
units and predicates; for λ-terms the binders, the keywords and the annotation. The kit
tokenizes every example under Shiki's JavaScript engine.

#### What the module cannot do

- **No hover by type, no spans of subterms.** See above.
- **No structured derivation text.** Every drawing of a tree-shaped derivation has a `<desc>`
  of one line per inference (`3. a ∧ b ⊢ b ∧ a, by ∧R from 1 and 2.`); the `tree` item is read
  from it (`derivation.ts`), the one place the server depends on a text that is for screen
  readers. A structured form of the derivation's inferences (sequent as text, rule, premises)
  would replace it.
- **No proof nets as data.** The net is an SVG and a description.
- **Modal and λ-terms have no session,** so no stepping there; `lambda_reduce` steps a term,
  which `steps` uses.
- **The reading of ordered modes is `workspace_statement`'s,** not `start`'s: `start` and `read`
  read the classical syntax and run the ordered mode on it, so `a * b |- b * a` is proved in
  the Lambek calculus. The server reads every cell with `workspace_statement` first and starts
  the session from its JSON.
- **No time limit.** The module reads no clock: a search ends at its work bound (2²⁶ units, about a
  second). The host's timeout (30 s here) restarts a worker that does not answer.

#### Examples and checks

Each package has examples (`languages/logic/examples/<id>/`, `.expected` the printed text of
`run`): a provable sequent, an unprovable one with its countermodel, a syntax error; for `lambda`
a typed term, an ill-typed one, the terms of a type, a type without terms, an untyped term and a
polymorphic one; for `calculus` NK, NJ with a pragma, assumptions.
- `<id>-conformance` (`lib.checkLanguage`: a diagnostic, hover and completion, every output
  on every example, cancellation) and `<id>-examples`, for each package;
- `logic-default-fragment`: an engine with another default writes it to `config.json`;
- Vitest: the document and pragma, the fragment words, the description reader;
- `tests/logic.spec.ts` in Chromium, Firefox and WebKit: a proof and a refutation; Peirce's law
  classically valid and, with `% fragment: intuitionistic`, refuted by a four-world model; a
  step and an undo through `playground/action`; the editor's diagnostic and hover; each other
  package's verdicts under its default and under a pragma.

**Sizes** (brotli, what a reader downloads): `deduxit_web_bg.wasm` 2.05 MB (8.57 MB unpacked),
`server.js` 18 kB (94 kB). Each package holds its own copy of the module (the same bytes), and a host fetches a
package's files by that package's paths.

#### The λ-calculus templates

`templates/typescript` and `templates/rust` had the ids `lambda` and `lambda-rust`; deduxit's
package takes `lambda`. They are now `lambda-template` and `lambda-template-rust`
(`modules/languages/lambda-template.nix`, `lambda-template-rust.nix`; grammar scope
`source.lambda-template`; code items `language: "lambda-template"`). They are built and tested as
templates (`tests/lambda-template.spec.ts`, `tests/narrow.spec.ts`), and are no longer in
`packages.playgrounds` or on the site's language pages. `packages.e2e-packages` still has them.

#### What deduxit could export to make this simpler

Listed for the author; none is done here.
- A **TextMate grammar** per suite, as data its repository owns.
- A **smaller web module:** the PNG and PDF renderers are already a module of their own; the
  tab's calls for workspaces, cuts, certificates, resolution and the rest could be features,
  as the five packages use sessions, one-shot decisions and drawings only.
- A **structured derivation view** in every session's `view` and in every outcome: for each
  inference its sequent as text, its rule and its premises, so that no consumer reads the
  `<desc>`.
- **Spans for sub-expressions:** the type at a term position, a formula's position in a
  sequent; with them, hover by type and a link from a tree node to the source.
- **One entry point for one-shot decisions** (`decide(suite, text, parameter)`) that reads
  with `workspace_statement` and runs the suite's search, so that a consumer does not combine
  four calls; and ordered modes read by `start` and `read_as`.
- **Prose for refutations** (the CLI's reasons: `unbalanced`, `one_sided`, `equation`) from
  the module, as the library already writes them for the command.
- **A proof net as data** (vertices, links, boxes), for a `graph` item.
- A stable **wire level** policy for the module's JSON, with `about()`'s `level` checked by a
  consumer.

### D38. A host that keeps code and outputs in a shared document (2026-12-02)
For a host that stores each playground's code and last outputs in a collaborative document
(Yjs or the like), where several readers edit one playground and one reader's run shows for
all. Asked for by such a host, approved by the author 2026-12-02.

- **Events on `<paidia-playground>`**, each a bubbling, composed CustomEvent:
  - `playground-change` `{ changes, text }`: each local transaction (typing, Reset), never a
    remote one. `changes` is `{ from, to, insert }[]` against the text before it, sorted and
    not overlapping, as CodeMirror's `iterChanges` gives them; `text` is the text after.
  - `playground-items` `{ output, items, final, trigger, code, status? }`: the output's whole
    item list (a snapshot, ops applied) at a run's start, at each streamed batch, and once
    more with `final: true` and `status` (`ok`, `error`, `timeout`, `failed`). `trigger` is
    `"user"` (Run, a demand output, an item's button, `run()`) or `"auto"` (a change
    trigger); `code` is the text the run used. A graph item carries `svg`, the graph as
    drawn: one standalone SVG in `currentColor`, no classes (`graphSvg`), for an
    `<img src="data:image/svg+xml,…">`.
  - `playground-state` `{ state, error? }`: `idle`, `loading` (also while restarting),
    `ready`, `failed`; `failed` too when the package does not load.
- **Methods.** `applyChanges(changes)` and the `code` setter after connecting apply remote
  transactions: `Transaction.remote`, out of the undo history, the selection mapped through
  them. They fire no event and start no change-triggered output; the language server gets
  them as `didChange`, incremental where the server syncs incrementally. `code` set before
  connecting is the code, taken as it is: the element's text is not read (it is dedented),
  and share links and stored edits do not replace it. `seed(output, items)` shows stored
  items in place of the output's, queued until the manifest loads, any number of times, with
  no event; an undeclared output is ignored, and each item is checked as an engine's are.
  Seeded items are inert until a run here replaces them: their buttons are off, and their
  `ref`s are never released to this page's engine, which never made them. `run(output?)`
  runs as the reader's Run would and resolves after the final `playground-items` event.
- **Why the element.** The host builds its UI around the element, not on Solid; the same
  hooks are on `createPlayground` (`onChange`, `onItems`, `applyChanges`, `setCode`, `seed`)
  and `<Playground>` (`onCreate`), for a Solid host.
- **A run waits for the editor.** A run started before the editor exists (Run pressed while
  stored edits load from IndexedDB) used to reach a server with no open document; its result
  then failed validation and only the streamed items showed. Seen in Firefox in
  `tests/element.spec.ts`. `ready()` now waits for `attach`.
- **One name, one package.** `site.ts` refuses an alias that another package has as its id or
  alias, as it refused an id twice.
- **Precompressed files**: `lib.mkPlaygrounds { precompress = true; }`, and
  `paidia.precompress` in the flake module. `site.ts --precompress` writes a brotli
  `<file>.br` (quality 11) beside each file whose extension hosts compress (D19's list), and
  beside each part of one; the files `assemble` stored gzipped have other extensions and get
  none. The nginx rules then turn on `brotli_static` (the ngx_brotli module) and
  `gzip_vary`; the Caddy rules add `file_server @paidiaN { precompressed br }`, which
  Caddy orders before a site's own `file_server` (checked with `caddy adapt` and a running
  nginx). `_headers` is unchanged: those hosts compress by themselves. Why: a host that
  serves the directory itself gets brotli at quality 11 without compressing on each request.
- **A nested base works**: `checks.playgrounds-nested` (echo under `/chat/paidia/`,
  precompressed) and `tests/host.spec.ts` (it runs there).
- **Engine arguments merge across modules.** In `flakeModules.default`, `libraries`,
  `modules` and `sources` are lists or attribute sets that concatenate or join by name;
  `packages` and `extensions` are lists, a function of `pkgs.haskellPackages` becoming its
  list. A project's flake can then export a module that adds its libraries to a built-in
  engine beside a site's own (`docs/guide.md` §6, `checks.flake-module-merge`).

### D39. Outputs linked to the document, graphs fixed, SVG in the page's colours (2026-12-02)
Fix-ups a consuming site reported: its outputs carry ranges that the host did not draw, its
graphs lost edges, and its SVG charts could not follow the site's theme.

- **Links.** The protocol already gave the data (§5.3): a code item's `mappings`, an item's
  `source`, tree and graph nodes' `range`. Now the host draws it.
  - Output → document: hovering or focusing a mapped piece of code, a tree node, a graph node,
    or anywhere on an item with a `source` marks that range in the editor (`.pg-linked`,
    token `--pg-linked`); a click (Enter for a mapped piece) scrolls it into view. A part's own
    range wins over its item's `source`.
  - Document → output: the pointer over the editor marks the mapped pieces of code whose `to`
    holds that position.
  - How: `Editor.link(ranges, scroll)` (a state field of mark decorations) and an `onHover`
    position from `posAtCoords`; `createPlayground` exposes `link` and `hovered`; items get a
    `Linker`. Code is highlighted as before, then its text nodes are split at the mapping
    boundaries and wrapped in focusable `span.pg-map` elements: only text is split, so the
    highlighter's markup stays.
  - Why not scroll on hover: the page would move under the pointer.
  - Events with a `relatedTarget` (`mouseover`, `focusin`, `focusout`) are listened to on the
    element (Solid's `on:`), not delegated: a move between two nodes of the element's shadow
    tree stops at its shadow root, since target and related target retarget to the same host,
    so it never reaches the document, where Solid's delegated `on…` listen.
- **Graphs.** dagre's size leaves out edges routed around the side: a rank-skipping edge bent
  to x < 0 and was clipped to two stubs. The bounds now come from everything drawn (nodes,
  edge points, label boxes), and everything is moved into them. dagre (3.1.3) returns a
  self-loop as points on one line; a self-loop is now drawn here, out of the node's right side
  into the space dagre keeps there.
- **SVG in the page's colours.** An `<img>` sees no page CSS. Before drawing an
  `image/svg+xml` item, the host replaces `var(--pg-<name>)` by the token's value where the
  item is shown (`--pg-<name>`, else the default `--pgd-<name>`, else the SVG's own fallback)
  and `currentColor` by the text colour, each value escaped for an attribute (`core/svg.ts`).
  It does so again when `prefers-color-scheme` changes or a `class`, `data-theme` or `style`
  attribute changes on an ancestor. Why not a chart kind: substitution serves any SVG a
  package already draws, and keeps the protocol as it is.

### D40. Outputs as panes a site arranges (2026-12-02) *(the author's)*
The author's wish: a playground's outputs are panes each site arranges and styles as it likes;
the tab view stays as the default.

- **`<paidia-output for="<id>" output="<output id>" [controls]>`** shows one output
  of the playground with that id, in the same document or shadow root, wherever it is placed.
  It binds once that playground is connected, before or after the pane in the page, empties
  when the playground goes, and binds again when it comes back. `controls` adds the output's
  title and a Run button (for outputs that run on Run or on demand).
- **Styled on its own:** the pane is an element of the page (its class, id and `--pg-*`
  tokens), and reflects `data-output` and `data-status` (`idle`, `running`, `ok`, `error`,
  `timeout`, `failed`) for the page's CSS; inside, `::part(output|toolbar|title|run|status)`.
- **`outputs` on `<paidia-playground>`** (and `<Playground outputs>`): which outputs its tabs
  show: `tabs` (all, the default), `none`, or ids (`outputs="run lines"`). The Run button
  stays; its results show in the panes.
- **One implementation.** `<PlaygroundOutput>` (Solid) shows one output: status, items, links
  to the document (D39), seeded items inert (D38). The tab view shows the selected output with
  it, and so does the pane. A shown output that runs on change or on demand is produced once
  the engine runs and the output is empty (it was the tab click's job before); the engine
  still starts only by the reader's action (D5).
- **Why separate elements, not panes to drag inside the element:** a site's layout (columns,
  a sidebar, a dialog) is the site's, in its own HTML and CSS; an element per output is the
  smallest thing that lets it place and style each one, and a site that wants dragging can
  build it on these.

### D41. Outputs computed at build time, and the links and controls around outputs (2026-12-02)
Five additions the author chose, after D39 and D40.

- **Outputs computed at build time.** `packages/build/precompute.ts` finds each
  `<paidia-playground precompute>` in a built site's HTML, runs its code once under Node.js with
  the package's own workers (the conformance kit's host, one session per package for the whole
  site, a fresh document per block), and writes the outputs into the element as
  `<template data-outputs>{ "<output>": [items…] }</template>`. The element seeds them before
  anything loads (D38's `seed`: checked, inert where they hold a `ref` or buttons). A reader
  sees results at once, and the engine still downloads only when they run it (D5).
  - What runs: outputs that run on Run or on change; demand outputs need the reader's
    selection. An output that fails or passes `timeoutMs` (60 s) is left out, with a warning,
    and that package's workers are started again.
  - Where: the Astro integration runs it after the build (`precompute: true`, the default, for
    marked elements; `"all"` marks every fence; `false` skips it); a fence marks itself with
    `precompute` in its meta. Any other static site runs
    `node packages/build/precompute.ts <site> <playgrounds>`, or imports
    `paidia/precompute` from the npm package.
  - Why after the build, on HTML: Sätteri's plugins are synchronous, a package's workers are
    not; an HTML pass serves both processors, hand-written elements and sites without Astro.
    A template's content is not part of the element's `textContent`, so the code is unchanged,
    and JSON escapes `<`, `>` and `&`, so the HTML parser reads it as text.
- **Diagnostics items link to the document** as other items do (D39): hover or focus marks the
  range, a click scrolls to it.
- **The editor marks tree and graph nodes, and diagnostics,** whose range holds the pointer's
  position, as it marks mapped code.
- **More of the element for pages:** `reset()`, `shareLink()`, `declaredOutputs()`,
  `items(output)` and `status(output)`.
- **Reset resets the page whatever the server says.** A server that keeps no sessions may not
  answer `playground/reset`; the error stopped Reset before it cleared the outputs and restored
  the code.
- **A graph downloads as SVG** (`graphSvg`, the file the items event carries). A change to
  D33: a site cannot reach into the element's shadow root to add the button, so the core adds
  it, as `::part(graph-save)`, which a site can restyle or hide.

### D42. The SQL package (2026-12-02)

*The package and its checks now live in the repository `paidia-dev/languages` (D72); this decision stays here, and that repository's `docs/plan.md` points back.*

`languages/sql` and `modules/languages/sql.nix`: `packages.sql` (id `sql`, alias `sqlite`,
extension `.sql`). SQLite 3.54.1 as WebAssembly, from sql.js 1.16.0 (MIT; SQLite is in the
public domain, manifest licence `blessing`). Route: sql.js's browser build
(`dist/sql-wasm-browser.js` and `.wasm`, no Node.js modules), copied from `node_modules` by
`languages/sql/build.ts` with sql.js's licence; the module is fetched through the world and
handed to `initSqlJs` as bytes, so nothing else is requested. Policy `wasm`: no JavaScript is
evaluated. 1.17.0 is under 14 days old (`.npmrc`), hence 1.16.0.

- **Two workers,** both loading `sql-wasm.js` by `importScripts`, so a runaway query costs a
  restart of the runner and not of the editor's diagnostics (as D27).
  - `lsp`: diagnostics, hover, completion.
  - `run`: the `run` and `schema` outputs; `config.json` holds the outputs, from one Nix value
    with the manifest.
- **Diagnostics are SQLite's own.** Each statement is prepared (`sqlite3_prepare`), never
  stepped, in a scratch database; SQLite's message is the diagnostic. Where it goes: for
  `near "x": syntax error`, the token the parser stopped at, found by preparing growing
  prefixes of the statement (the first prefix SQLite rejects ends at that token; the same
  word earlier in the statement is not blamed); `incomplete input` the last token;
  `no such table|column|function: x` and `already exists` the name; anything else the whole
  statement. The sql.js build offers no error offset. Why prefixes: the message gives only
  the token's text.
- **The scratch database runs only the schema.** `CREATE`, `ALTER` and `DROP` are executed so
  that later statements prepare against the tables they use; `CREATE TABLE … AS SELECT` is
  rewritten to select from the query with `LIMIT 0`, so a query that never ends cannot hang the
  editor's worker. Every other statement is only prepared. Why: the editor analyses on each
  pause in typing; nothing the reader typed may loop or change data there, and "nothing runs
  without the reader's action" holds for the language server too.
- **Statements are split by SQLite,** one iterator per statement, whose tail pointer says where
  the next starts: a trigger's body (semicolons inside `BEGIN … END`) is one statement, and
  `;;` does not end the script. A statement SQLite rejects ends at the next `;` and the script
  goes on, so every erroneous statement has its own diagnostic.
- **Hover and completion** use the schema as the script has built it so far (`schemaAt`):
  hover on a table lists its columns with declared type, `not null`, primary key and default;
  on a column (qualified, through an alias, or alone among the statement's tables) its
  declared type. Completion: keywords, types, functions with signatures, tables and views, the
  columns of the statement's tables first; after `x.` only the columns of table or alias `x`;
  nothing inside strings and comments. Trigger character `.`.
- **Outputs.**
  - `run` (trigger `run`, 20 s): the script in a fresh in-memory database, statement by
    statement, streamed. A statement that returns rows is a `table` item (blobs as `x'…'`,
    NaN and infinities as text, at most 1000 rows) followed by a line `N rows`; an INSERT,
    UPDATE or DELETE prints `N rows changed`; other statements print nothing, as the `sqlite3`
    shell does, and a script that printed nothing prints `ok`. Every item's `source` is the
    statement, so hover links output and code. The first error stops the run: status `error`,
    `error: <SQLite's message>` on stderr, linked to the token it blames. The lines are
    `text/x-ansi`, not `text/plain`, so that the conformance kit's `.expected` files (which
    compare text items, not tables) pin the counts.
  - `schema` (trigger `change`): a `tree` of the database `main`: tables, views, indexes and
    triggers in creation order, a table's columns as children (`id INTEGER PRIMARY KEY`);
    each node's `range` is the statement that made the object (a renamed table keeps its
    `CREATE`), so a click scrolls to it.
- **Native math functions.** `initSqlJs({ useOldExtensionFunctions: false })`: `sin()`, `log2()`,
  `floor()` and the others are SQLite's own (3.35+), not sql.js's older extension functions,
  which warn on first use.
- **Grammar.** Written for the package (`languages/sql/sql.tmLanguage.json`), not Shiki's: it
  knows SQLite's keywords, types, quoted names (`"x"`, `` `x` ``, `[x]`), parameters and
  comments, and has no licence question.
- **Sizes** (brotli): `sql-wasm.wasm` 291 kB (688 kB unpacked), `sql-wasm.js` 15 kB, the two
  workers' own code 9.5 and 7.9 kB: 327 kB in all. A reader downloads the language worker and
  the run worker, the module being the same file in both.
- **Limits.** Integers beyond 2^53 lose precision (sql.js returns JavaScript numbers). No
  FTS5, no loadable extensions (the build has JSON and math functions, window functions and
  recursive queries). The database is in memory and ends with the run: `ATTACH` accepts only
  `':memory:'` and `VACUUM INTO` is refused, because a file they wrote would stay in the run
  worker's memory file system for the next run. A text value shows its first 2000 characters.
  A view that SQLite cannot expand (`too many references`, from views nested in views) is a
  diagnostic, and the schema stays as it was.
  Diagnostics do not see what only a run shows: a constraint violation, a data-dependent error.
- **Tested.** `sql-conformance` (a syntax error, hover, completion, each example, cancellation),
  `sql-examples`, Vitest for the lexer, the statement splitter, diagnostics, schema, hover and
  completion (`languages/sql/*.test.ts`), and `tests/sql.spec.ts` in Chromium, Firefox and
  WebKit.

### D43. The Prolog package (2026-12-02)

*The package and its checks now live in the repository `paidia-dev/languages` (D72); this decision stays here, and that repository's `docs/plan.md` points back.*

`languages/prolog` and `modules/languages/prolog.nix`: `packages.prolog` (id `prolog`, alias
`swipl`, extensions `.pl`, `.pro`). Prolog is a language of queries, so Run answers them.
- **Route: SWI-Prolog's own WebAssembly build,** the `swipl-wasm` npm package 8.3.1
  (SWI-Prolog 10.1.21; the 10.1 series is the development series, the newest one). Fetched as
  the npm tarball by its integrity hash, as TypeScript is (D27), so it adds no dependency to
  `package.json`. Checked: the build has no threads (`threads` is false), no
  SharedArrayBuffer, Atomics or JSPI, and no GMP (integers are unbounded without it). Its three
  files are `swipl-web.wasm`, `swipl-web.data` (the system image, with the libraries as `.qlf`,
  including clpfd, tabling, DCG, aggregate and assoc) and `swipl-web.js` (Emscripten's loader).
  The worker passes the compiled module (`instantiateWasm`) and the image
  (`getPreloadedPackage`), so Emscripten requests nothing; it loads the loader with
  `importScripts`. Policy `wasm`.
- **A fresh Prolog per request.** The module is compiled once per worker; an instance costs
  about 50 ms. A run, a check and a proof each start one, so no program sees another's
  clauses, flags, operators or `assert`ed facts (the protocol's "fresh state"), and `halt`
  and a stack overflow cost nothing. Why not reuse one: SWI-Prolog has no way to unload a
  program completely.
- **Two workers,** as Python (D28): `lsp` for diagnostics, hover and completion, `run` for
  the outputs, so a query that never ends restarts the runner and not the editor.
  `runner.pl` is the Prolog side of both (embedded in the scripts): the TypeScript calls its
  predicates and reads their JSON answers.
- **`run`.** The document is consulted as `main.pl`, which runs its directives, and
  `:- initialization(main).` runs, as in `swipl main.pl`. Then each `?- Goal.` of the
  document runs, in order, and a `:- initialization(main, main).` goal runs as a query
  without echo. For each query:
  - the query as `code` (the document's own text), linked to its range;
  - what the goal wrote, as `text/x-ansi`, before its answers;
  - its answers as a `table`, one column per variable (those starting with `_` and those the
    answers leave unbound are left out) and one row per answer, with a `constraints` column
    when constraints are left (clpfd's `X in 4..5`), or `true.` / `false.`;
  - at most 100 answers (a note says more exist), and at most 300 million inferences per
    query (about 5 s), which stops with an error: `call_with_inference_limit/3`, because a
    loop in wasm cannot be interrupted (D7) and the host's timeout would restart the worker
    and lose the output so far. The stack is limited to 256 MB (SWI-Prolog's resource error
    and its message).
  - Status `error` if loading or a query raised an error (a syntax error counts), the
    inference limit was hit, or the program called `halt(N)` with N other than 0. `halt` ends
    the run.
  - Queries run after the whole file loaded, not where they stand: they see every clause.
    SWI-Prolog's toplevel would run them in place.
  - `read/1` finds end of file; there is no input. Messages are SWI-Prolog's own text, with
    the file named `main.pl`.
- **Output as devices,** not Emscripten's `print` callback, which delivers whole lines only:
  `/dev/pgout` and `/dev/pgerr` are character devices of the instance's file system, bound to
  `user_output` and `user_error`, so `write(partial)` arrives exactly, in order.
- **`proof` (on demand, at the cursor).** The first answer of the query the cursor is in, as a
  `tree`: the query, then each goal with the clause of the program it used (a node's range is
  that clause's line). A vanilla meta-interpreter: built-ins and library predicates are
  leaves, called as they are. A cut counts as `true`, so a program that needs its cuts to
  choose a clause may show another proof than the one it found. At most 300 steps, 40 levels
  deep, and 20 million inferences. The program is loaded as `lsp` loads it (directives not
  run), so a fact its directives would `assert` is missing from the proof.
- **`lsp`: the program checked while typing.** The document is consulted with only its
  declarations executed (`dynamic`, `discontiguous`, `op`, `use_module`, flags; everything else,
  and every query, is dropped), so nothing the program does runs. Two other ways in are shut
  (2026-12-02): SWI-Prolog evaluates `:- if(Goal)` and `:- elif(Goal)` while it reads, and calls
  the program's hooks, so `runner.pl` replaces the evaluation (`$eval_if`, through
  `redefine_system_predicate/1`) by one that calls only what `library(sandbox)` accepts, for at
  most a million inferences, and takes any other condition as false; and it drops the program's
  clauses for `term_expansion`, `goal_expansion`, any multifile predicate of `user`, `system`
  or `prolog` (`message_hook`, `portray`, `file_search_path`, …) and any clause qualified with
  another module (`prolog:message//1`). `Run` executes all of them, as the reader asked.
  Diagnostics: SWI-Prolog's
  own loader messages (syntax errors at their token, singleton variables at the variable,
  discontiguous clauses at the predicate) and calls to predicates nothing defines (a walk of
  the loaded clauses, `library(prolog_codewalk)`, as `list_undefined` does), at the callee. Hover: the program's
  predicate with the heads of its clauses (the first eight), or a built-in's arity and whether
  it is ISO, or the library it is in; a name without parentheses lists every arity. No
  documentation text: the image carries neither the manual nor the libraries' sources. Completion: the
  program's predicates, then built-ins, then library predicates (from the autoload index), by
  prefix.
- **Hooks.** `runner.pl` adds clauses to `system:term_expansion/2` (queries, and dropped
  directives and hook clauses while checking) and to `user:message_hook/3` (SWI-Prolog's
  messages with their positions). The program's own `term_expansion` runs first; its own
  `message_hook` is shadowed for errors and warnings.
- **Positions** are character offsets (code points) from SWI-Prolog's stream positions, turned
  into lines and UTF-16 columns by the worker (`positions.ts`), and the program's line ends
  are made `\n` before it is written: SWI-Prolog's own columns count a tab as up to eight, and
  its lines and offsets differ from the editor's on `\r`.
- **Grammar:** Shiki's Prolog grammar, vsc-prolog's SWI-Prolog grammar (MIT), with both
  licences.
- **Size:** 1.8 MB brotli (4.4 MB on disk): 1.0 MB the system image, 0.7 MB the runtime, 43 kB
  its loader, 36 kB the two workers. The image is served gzipped (1.2 MB), as `assemble`
  does for `.data`.
- **Licences:** SWI-Prolog and its libraries BSD-2-Clause (`license/0` lists no component with
  other terms in this build), the grammar MIT; all compatible.
- **Checks:** `prolog-conformance` (a diagnostic, hover, completion, every example with its
  proof, cancellation) and `prolog-examples`; Vitest for positions and the cursor's word and
  arity; `tests/prolog.spec.ts` in three browsers (tables, output order, a syntax error, a loop,
  a proof, hover, completion, a singleton warning, query ranges with tabs and CRLF, and that checking runs
  no hook or condition of the program). The kit's `.expected` text holds the
  echoed queries and text, not tables, so the tables are tested in the spec.
- **Left out:** foreign libraries (`pcre`, `sgml`, sockets, `thread`), which are not in the
  image; `use_module` of them reports an error. Revisit if swipl-wasm ships them.

### D44. The Gleam package (2026-12-02)

*The package and its checks now live in the repository `paidia-dev/languages` (D72); this decision stays here, and that repository's `docs/plan.md` points back.*

`languages/gleam` and `modules/languages/gleam.nix`: `packages.gleam` (id `gleam`, extension
`.gleam`). Gleam 1.19.2's own compiler in the browser, with `gleam_stdlib` 1.3.0. Outputs
`run`, `javascript` and `erlang`; diagnostics, hover and completion in the editor.
- **Route.** Gleam's `compiler-wasm` crate is what its playground uses, but it returns errors
  as text. `languages/gleam/compiler` is a crate of this repository on `gleam-core` (the
  release's source archive, by hash) that keeps the spans of errors and warnings and the typed
  syntax tree, so it can answer hover and completion. Built by crane for
  `wasm32-unknown-unknown` (rust-overlay 1.100.1, as the other Rust packages) and bound by
  wasm-bindgen (`no-modules`). Gleam's `wasm_filesystem.rs` (in-memory files) is copied, with
  its notice. No release ships a browser build, so it is built, not downloaded.
- **The library is a package.** The workers analyse `gleam_stdlib`'s sources once at start
  (`stdlib.json`) and keep its module interfaces; a program is the module `main` of a package
  that depends on it, as with `gleam build`. So `import gleam/io` needs no network, `echo`
  works, and each check is one module's.
- **Run.** The worker compiles to JavaScript and imports the module from a `blob:` URL: policy
  `wasm`, not `eval`, as the JavaScript package (D27). A blob has no neighbours, so the library
  is one ES module made at build time (`stdlib.mjs`: the WebAssembly compiler generates each
  module, the hand-written `.mjs` files join them, Vite bundles them, cycles included), and each
  import the compiler wrote becomes a one-line module re-exporting a namespace of it. `main` is
  called on a fresh import. `io.print` writes to `process.stdout` where there is one, so the
  run puts a `process` with `stdout` and `stderr` in place; `println`, `print_error` and `echo`
  go through the console. A panic, a failed `let assert` or `todo` is status `error` with
  `error: <kind>`, the message and the place; a compile error is status `error` with the
  diagnostics and nothing runs.
- **Two workers, as D27.** `lsp` (diagnostics, hover, completion) and `run` (the outputs), the
  same WebAssembly module in both; a program that never ends costs the runner a restart, not
  the editor's diagnostics.
- **Outputs.** `run` (trigger `run`): `text/x-ansi`, streamed. `javascript` and `erlang`
  (trigger `change`): the generated module as a `code` item (the compiler's Erlang is textual).
  The `javascript` item is highlighted on a page that also has the JavaScript package.
- **Editor.** Diagnostics are the compiler's own, errors and warnings, with its spans in UTF-16
  columns. Hover: the type of an expression, pattern, argument, annotation or function, with
  the documentation of a library function. Completion: a module's members after `module.`,
  module names after `import`, otherwise keywords, the program's own names and its imports.
  Not provided: definitions, references, rename, format, signature help, completion of local
  variables. Gleam's `language-server` crate needs a file system and threads, so this is not
  an LSP server of its own.
- **Limits.** One module, `main`; no other packages than the standard library; an
  `@external(javascript, "./x.mjs", …)` has no file to name.
- **Sizes** (brotli): `gleam_playground_bg.wasm` 877 kB (3.8 MB), `stdlib.json` 45 kB,
  `stdlib.mjs` 48 kB, the workers' own code 8 and 9 kB. A reader downloads the language worker
  (0.93 MB) and the run worker (the same module and `stdlib.json`, with 57 kB more).
- **Licences.** Gleam and `gleam_stdlib`: Apache-2.0. `gleam.crates.txt` lists the 330 crates the
  module links (the crate itself included): MIT, Apache-2.0, BSD, ISC, Unicode-3.0, Zlib,
  Unlicense, CC0-1.0 and BSL-1.0, and five with MPL-2.0 (`imbl`, `imbl-sized-chunks`, `pubgrub`,
  `version-ranges`, and `priority-queue`, which is also LGPL-3.0-or-later). `gleam-core` needs
  them, and GPL-3.0 may be combined with MPL-2.0 (§3.3). The package ships Gleam's, `gleam_stdlib`'s
  and the grammar's licence texts, the crates' list, and the crates' own licence and copyright
  texts (`gleam.THIRD-PARTY-NOTICES.txt`, D19).
- **A panic in the compiler** (a bug in it, built with `panic = "abort"`) is a WebAssembly trap
  that cannot be caught. The worker loads the library again right after, which resets the
  crate's state; the error is reported for the call that failed. No crate state is held across a
  call that can panic.
- **Pinned:** Gleam's `Cargo.lock` is the base (every crate at the release's version), with
  wasm-bindgen 0.2.130, the version nixpkgs' wasm-bindgen-cli has. `ring` (Hex's signature
  checks, a dependency of `hexpm`) has C sources, so the build points `CC` at an unwrapped
  clang that targets WebAssembly.
- **Checks:** `gleam-conformance`, `gleam-examples`, `gleam-behaviour`
  (`languages/gleam/check.ts`: how a run prints and fails, that every library module links,
  where an error is underlined, hover, completion) and `gleam-wasm-bindgen`;
  `tests/gleam.spec.ts` in three browsers.

### D45. The Lua package (2026-12-02)

*The package and its checks now live in the repository `paidia-dev/languages` (D72); this decision stays here, and that repository's `docs/plan.md` points back.*

`languages/lua` and `modules/languages/lua.nix`: `packages.lua` (id `lua`, extension `.lua`).
Lua's own C sources built to one WebAssembly module, in two workers.
- **Lua 5.5, not 5.4.** The current release (5.5.0, December 2025), and nixpkgs has it
  (`lua5_5`, 5.5.1): the flake lock pins the source. Programs written for 5.4 run unchanged
  except where 5.5 changed (read-only `for` variables, `global` declarations).
- **Route: Emscripten, standalone.** `lua.wasm` is Lua's sources plus `playground.c` (three
  entry points: `pg_check`, `pg_run`, `pg_list`), built with nixpkgs' Emscripten as
  `STANDALONE_WASM`: no JavaScript glue, no `eval`, no `Function`. `engine.ts` supplies the
  few imports (an empty environment and stdin, the clocks; everything else "not supported").
  Why not wasmoon (MIT): its last stable release (December 2023) is Lua 5.4 behind an
  asynchronous API over Emscripten's glue; building the C sources is one derivation and gives
  the current release, a synchronous API and the bytecode listing.
- **Errors by WebAssembly exception handling.** Lua reports errors with `setjmp`/`longjmp`;
  `-sSUPPORT_LONGJMP=wasm` maps them to WebAssembly exceptions, which Chromium, Firefox and
  WebKit all support. No threads, no SharedArrayBuffer, no JSPI.
- **No filesystem** (`-sFILESYSTEM=0`): `io.open` fails, `require` finds nothing, `os.exit`
  raises an error (the prelude), `io.read` returns nil. Memory grows to 256 MiB, then Lua
  raises "not enough memory"; the stack is 1 MiB, so runaway recursion is Lua's "stack
  overflow", not a trap.
- **`run`:** a fresh state per run. `prelude.lua` routes `print`, `io.write` and
  `io.stdout`/`io.stderr:write` to the host as they are called, not at a newline. An error
  ends the run with `lua: main.lua:3: message`, Lua's traceback (the package's own frames
  removed), status `error` and a diagnostics item at the line. The chunk is named
  `main.lua`. Hidden `prelude` and `setup` context files go in front of the document in the
  same chunk, so Lua counts lines from the context's first; the line of the diagnostic and
  the numbers in Lua's own messages are corrected (a line of the context reads
  `context:N`), but a message a program builds by hand keeps Lua's numbers. Output is sent
  at most every 40 ms, the first write at once. No interrupt: a program that never ends is
  the host's timeout. A call that traps leaves the instance unusable, so `engine.ts` starts
  a fresh one for the next call.
- **`bytecode`** (trigger `change`): `luac -l -l`'s listing for the text, built from luac's
  own `PrintFunction` (`playground.c` includes `luac.c`), so it is the real listing for this
  version. Addresses are removed, and each instruction is linked to its source line
  (`mappings`). It is served by the run worker, since `playground/*` goes to one worker. A
  syntax error is status `error`.
- **`lsp`:** Lua's parser (`pg_check`) for diagnostics: the message is Lua's own and so is
  the line; Lua gives no column, so the range is the token after `near` if it occurs once on
  the line, else the line's code, and for `near <eof>` the last line with code. Hover and
  completion come from a table of the standard library (`docs.ts`: manual signatures and a
  line each, only what a program here can use) and a lexical scan (`scan.ts`) of what the
  chunk declares: functions with their signatures, locals, parameters, loop variables and
  globals, in scope everywhere. After `lib.` the library's members; after `:` the string
  methods; none in a comment or string.
- **Two workers,** so a runaway program restarts the runner and not the editor's
  diagnostics.
- **Grammar:** written for this package (`lua.tmLanguage.json`, GPL with the rest). Shiki's
  Lua grammar comes from the TextMate Lua bundle, whose licence ("permission to copy, use,
  modify, sell and distribute") is none of those D-list licences and embeds the C grammar.
  Lua's lexical structure is small enough to write: long strings and comments, escapes,
  hex floats, `<const>`/`<close>` attributes, labels, the contextual `global`.
- **Size:** 0.14 MB brotli (0.43 MB on disk): `lua.wasm` 105 KB, the two workers 28 KB.
- **Licences:** Lua MIT; musl's C library (MIT) and Emscripten's runtime (MIT) in the module;
  each licence text ships in the package. All compatible.
- **Checks:** `lua-conformance` (a diagnostic, hover, completion, every example, both
  outputs, cancellation) and `lua-examples`; unit tests of `scan.ts` and `messages.ts`;
  `tests/lua.spec.ts` in three browsers.

### D46. The Standard ML package (2026-12-02)

*The package and its checks now live in the repository `paidia-dev/languages` (D72); this decision stays here, and that repository's `docs/plan.md` points back.*

`languages/sml` and `modules/languages/sml.nix`: `packages.sml` (id `sml`, alias `standard-ml`;
extensions `.sml`, `.sig`). SOSML 1.6.11 (`@sosml/interpreter`, GPL-3.0, written in TypeScript,
used in a course at Saarland University) interprets in plain JavaScript, so the policy is
`wasm`: no `'unsafe-eval'`, no threads, no SharedArrayBuffer. Its release tarball is fetched in
Nix by the hash npm records, and the built script loaded by `importScripts`; it is not a
dependency in `package.json`, since no npm script imports it. Its licence is shipped as
`sosml.LICENSE.txt`; the manifest says `GPL-3.0-or-later AND GPL-3.0-only`.
- **Why SOSML, and its state.** It is the one Standard ML implementation that runs in a browser
  with no build step of its own and a licence this repository takes. It covers the core
  language, structures, signatures and (experimental) functors, with a partial Basis library.
  The last release is 1.6.11 (August 2023). Not provided: `withtype`, `use`, `TextIO`, `Word`,
  `Time`, `IntInf`, and parts of the others; a program that needs them fails with `Unbound value
  identifier`.
- **Two workers, one script.** Both load `sosml.js` (324 kB) with `importScripts`; the same
  reason as D27: a program that never ends costs a restart of `run`, not of the editor.
  - `lsp`: diagnostics, hover and completion, from SOSML's elaboration with evaluation
    disabled (`disableEvaluation`), so nothing runs while the reader types.
  - `run`: the `run` and `types` outputs.
- **Declaration by declaration.** `analyse.ts` reads a program as a toplevel reads a file: it
  finds the top-level declarations with SOSML's own parser (`parseSimpleDeclaration`, on the
  token list; infix declarations and constructors are tracked by the parser), then interprets
  each in the state the last one left. Why: SOSML's `interpret` takes a text and returns one
  state; per declaration gives the output in order (what `print` wrote, then the bindings), a
  failing declaration's place, and the types of the ones before it.
- **Positions are found, not given.** SOSML's tokens and errors carry none. `lex.ts` is a lexer
  with offsets (Definition ch. 2); its tokens are matched to SOSML's by index, and the two must
  agree on every token's text (checked on a program with every kind of token; if they ever
  disagree, the whole program is read as one declaration and errors are marked on its first
  line).
  - A syntax error is at the token the parser stopped on; running off the end is marked on the
    last token. SOSML's lexer can reject what `lex.ts` accepts (an invalid escape): its error
    names no place, so it is marked on the first token whose prefix SOSML's lexer rejects.
  - A type error is at the identifier its message names when it says "Unbound…" and the
    declaration contains that identifier; otherwise on the declaration's first line. SOSML names
    no position for a type clash.
  - A warning (a non-exhaustive match) is shown on the declaration's first line.
  - The first error stops the reading: what follows would only report what the failed
    declaration left unbound.
  - `run` (trigger `run`, 20 s): one `text/x-ansi` item per declaration, streamed: what the
    program printed, then the bindings as the toplevel prints them (`val x = 1 : int`,
    `val f = fn : int -> int`, `datatype 'a t = A | B of 'a`, `exception E of int`,
    `structure S : sig … end`), its `source` the declaration. A syntax or type error: status
    `error`, a diagnostics item, no program output of that declaration; an uncaught exception:
    `uncaught exception Name` (with its argument, `E 3`) on stderr, status `error`; the declarations before keep their
    output. Why the bindings are in `run`: a toplevel shows them, and a program with no `print`
    would otherwise show nothing.
  - `types` (trigger `change`): one `code` item per declaration (`language: "sml"`), each
    binding with its type, its `source` the declaration, so the reader can hover a type to see
    its code. Elaboration only, so it never runs the program.
  - SOSML prints types and values in its own notation (`int → int`, `val x = 1: int;`, a block
    for datatypes); `print.ts` writes SML's (`->`, ` : `, `datatype … = A | B of …`), drops the
    quantifier prefix (`∀ 'a .`) and the structure of a Basis type (`List.list` is `list`),
    writes an unresolved type variable `'_a` (SOSML's `'~A`, with a ", '~A free" note), and
    cuts a value after 400 characters.
- **Editor.** Hover: the type of the identifier as the toplevel prints it, from the state
  after its declaration (what the declaration binds) or before it (the rest). SOSML keeps types
  only for top-level bindings, so a parameter or `let`-bound name has no hover, and one that
  shares its name with a top-level binding shows that binding's type. Completion: the names in
  scope after the last declaration that checked (the Basis library's, the program's own,
  structures, types, keywords), and after `Name.` that structure's members (`.` triggers).
- **Grammar.** Written for this repository (`sml.tmLanguage.json`; Shiki has none): nested
  comments, strings and escapes, characters, numeric forms (`~1`, `0x1F`, `0w5`, `1.5e~3`),
  reserved words, type variables, declarations (`fun`, `datatype`, `structure`, `exception`
  names), long identifiers, constants and constructors.
- **Examples.** `hello`, `lists` (recursion and a Basis call), `tree` (a datatype, pattern
  matching, a fold), `error` (a type error, status `error`) and `exception` (an uncaught
  exception, status `error`).
- **Sizes** (brotli): `sosml.js` 49.6 kB (323 kB unpacked), the language worker 15.3 kB, the run
  worker 14.2 kB; a reader downloads about 79 kB, the interpreter once.
- **Limits.** One document, so no `use` and no module imports; no `withtype`; real numbers
  are not an equality type (`realEquality: false`, as the Definition has it); a
  JavaScript `RangeError` ends a run with `uncaught exception: stack overflow`. SOSML keeps its
  evaluation stack on the heap, so a recursion that never ends grows memory until the 20 s
  timeout (several GB in Node) and a loop that never ends is stopped by the timeout alone.
  The language worker and `types` never evaluate, so only `run` is exposed.
- **Tested.** `sml-conformance` (diagnostic, hover, completion, each example, cancellation),
  `sml-examples`, Vitest for `lex.ts`, and `tests/sml.spec.ts` in Chromium, Firefox and WebKit
  (run, exception, type error, `types`, hover, completion).

### D47. The Typst package (2026-12-02)

*The package and its checks now live in the repository `paidia-dev/languages` (D72); this decision stays here, and that repository's `docs/plan.md` points back.*

`languages/typst` and `modules/languages/typst.nix`: `packages.typst` (id `typst`, alias
`typ`, extension `.typ`). Typst's own compiler, in the browser: Run (and every pause in
typing) draws the document as SVG pages; the editor gets Typst's errors and warnings with
ranges, hover and completion from `typst-ide`; an outline lists the headings.
- **Route.** A crate (`languages/typst`) on `typst`, `typst-ide`, `typst-layout` and
  `typst-svg` 0.15.1 (crates.io, Apache-2.0), built by crane for `wasm32-unknown-unknown`
  with rust-overlay's 1.100.1 and bound by wasm-bindgen (`no-modules`), as the Rust template
  is. Not typst.ts: the library built from pinned source needs one pin and one toolchain,
  and its `World` is a few lines. The crate's `World`
  has the document as its main file, the page's hidden files (`context`) by name, the
  package's fonts, no packages, no file system, no clock (`datetime.today()` is an error).
  `Server::handle` is by hand JSON-RPC as in the template; `cargo test` drives it.
- **Outputs.** `run` (triggers `run` and `change`, 30 s): one `image/svg+xml` item per page,
  then a diagnostics item for warnings; status `error` with the diagnostics when Typst fails.
  `outline` (`change`): a tree of the headings by depth, from the syntax tree, so it works
  while the document has errors. Diagnostics are published on every change from one compile
  that Run reuses.
- **SVG colours.** Typst paints each page itself (a white fill by default), so the text is
  black on white whatever the page's theme; the items use no `var(--pg-…)`. Mapping the
  default black to `currentColor` would break any document that sets a light background
  behind default text. A document that sets `page(fill: none)` is transparent and follows the
  page behind it.
- **Fonts.** Typst draws nothing without fonts; its own (Libertinus, New Computer Modern,
  DejaVu: typst-assets' `fonts` feature) stay off. The package ships Caladea (Apache-2.0, text),
  Open Sans (Apache-2.0, sans), Go Mono (BSD-3-Clause, code) and STIX Two Math (OFL-1.1,
  formulas). Why STIX Two Math: every font with an OpenType MATH table is under the OFL or the
  GUST licence, and the author allowed the OFL for fonts (2026-12-02); STIX Two covers the
  most of Unicode's mathematical symbols. A site passes its own `fonts`, `aliases` and
  `mathFont` to `mkTypstEngine`; `mathFont = null` leaves formulas out (an error with a hint,
  and no formula example).
- **Aliases.** Typst's defaults name families the package may not have (Libertinus Serif for
  text, DejaVu Sans Mono for code, New Computer Modern Math for formulas); `fonts.json` maps
  each to a shipped family, so a document that sets no font renders. Typst's math looks only
  at the style's font list, with no fallback to any font that has a MATH table, so without the
  alias even a package with a math font fails. Warnings about these default families are
  dropped.
- **Hidden files.** `setup` and `prelude` context files are importable by name (`#import
  "setup.typ"`) in Run; diagnostics and hover, which carry no context, do not see them.
- **Grammar.** Shiki's Typst grammar, which comes from tinymist (Apache-2.0), with its licence
  text. Its raw blocks of other languages stay plain: the list of embedded grammars is
  dropped, since those are other packages' grammars.
- **Size:** 7.5 MB brotli: the module 6.0 MB (23 MB on disk; most is Typst's bibliography
  styles, syntax definitions and Unicode data inside the library), fonts 1.5 MB.
- **Licences:** the package's code GPL-3.0-or-later; typst and its crates Apache-2.0, MIT,
  BSD-2-Clause, BSD-3-Clause, Zlib, Unicode-3.0, 0BSD, CC0-1.0, Unlicense or alike, all
  GPL-3.0-compatible (`typst.crates.txt` lists every crate with its licence). typst-assets'
  HTML and MathML tables are CC0, BSD-3-Clause and the W3C Document licence (data derived from
  the specifications; the author allowed it, 2026-12-02): the crate's `NOTICE`, with the
  licence's text, ships as `typst-assets.NOTICE.txt`. The manifest's `license` names each
  licence a file of the package is under and none of the `OR` alternatives (so MIT, Zlib,
  Unicode-3.0, BSD-2-Clause, and `LicenseRef-W3C-Document`, which has no SPDX id). Fonts as
  above; their notices and texts ship in `fonts.NOTICE.txt` and `licenses/`. The crates' own
  licence and copyright texts ship in `typst.THIRD-PARTY-NOTICES.txt` (D19).
- **Limits.** Typst caps a `while` loop at 10 000 iterations and function calls, show rules
  and layout at fixed depths (the module's stack is 16 MiB for them); nothing caps a `for`
  over a long range or heavy layout. Such a document is the host's timeout (30 s for Run),
  which restarts the worker. A compile after an edit has no timeout of its own, since
  diagnostics are a notification: a document that takes minutes holds the worker until it
  ends. A panic aborts the module; the frame sees the failure and the host restarts the
  worker (D7).
- **Checks:** `typst-conformance`, `typst-examples` (`languages/typst/check.ts`: pages
  with drawn glyphs, the error at its line, UTF-16 columns, hidden files, no files and no
  packages, outline, hover, completion), `typst-tests` (`cargo test`), `typst-wasm-bindgen`;
  `tests/typst.spec.ts` in three browsers.

### D48. The Scheme package (2026-12-02)

*The package and its checks now live in the repository `paidia-dev/languages` (D72); this decision stays here, and that repository's `docs/plan.md` points back.*

`languages/scheme` and `modules/languages/scheme.nix`: `packages.scheme` (id `scheme`, aliases
`r7rs`, `chibi`, extensions `.scm`, `.sld`). Chibi-Scheme, R7RS-small, built to WebAssembly.
- **Route: Chibi-Scheme 0.12** (2026-03-18, the latest release; BSD-3-Clause), from its GitHub
  tag, pinned by hash (`_scheme/chibi.nix`). Why not LIPS or BiwaScheme (MIT, JavaScript): Chibi
  implements all of R7RS-small, its `(srfi N)` and `(chibi ...)` libraries ship with it, and it
  has an Emscripten target of its own, so nothing is written around it.
- **Build.** Emscripten from nixpkgs (6.0.9), following the release's `make js`, with changes:
  a native build first (the C libraries' bindings are generated by running the interpreter);
  the C libraries linked in (`clibs.c`: WebAssembly has no `dlopen`); the `threads` feature
  kept, because `(srfi 18)` and its dependents check it (they are green threads, no pthreads);
  `-O2`, a 2 MiB C stack (Emscripten's default is 64 KiB), at most 768 MiB of memory (the
  interpreter's own heap limit, 384 MiB, is soft: see No interrupt), no
  JavaScript evaluation (`DYNAMIC_EXECUTION=0`: the policy is `wasm`, not `eval`). `main.c`
  plus `playground.c` is the entry: `pg_init` and `pg_call` (a string in, a string out), so no
  main loop and no blocking read.
- **Libraries.** The `.sld` and `.scm` files of Chibi's `lib` (minus tests, `chibi/net`,
  `chibi/term`, `chibi/snow`) are one JSON object, `lib.json`, which the worker writes into
  the module's in-memory file system at `/share/chibi`, the interpreter's default module path.
  Why: one fetch instead of 480, which the host compresses (400 KB brotli). The files a
  program writes (`(scheme file)`) go into the same memory and end with the instance.
- **The driver** (`driver.scm`) is Scheme running in Chibi: one request string (an operation
  character and a form's text) in, one JSON string out. Why: the interpreter has no eval entry
  point for a host, and Scheme has the environments, `eval`, `analyze` and the exceptions.
- **Positions: a reader in TypeScript** (`reader.ts`). Chibi's reader reports a line, not a
  range, so the worker reads the text itself (as leniently as Chibi: unclosed or stray
  parentheses, unterminated strings and block comments, `#;`, `#|…|#`, characters, bad `#`
  syntax), and gives Chibi each top-level form's own text.
- **`run`** reads the whole program first; a read error is the output and nothing runs. Then
  each form is evaluated in order, as a REPL does: what it writes, then its value as `=> value`
  (nothing for a `define` or a `display`). The first error ends the run: stderr
  `Error (line N): message`, status `error`, a diagnostic at the form. `(exit)` ends it; its
  code decides the status. `import` is the driver's (the interpreter's own binds to the wrong
  environment), and `exit` and `emergency-exit` too (the interpreter's would end the module).
  The program environment imports `(scheme small)`: R7RS-small without an `import` is
  convenient and harmless; `(import (srfi 1))` and the rest work.
- **Errors are caught in a thread.** The driver runs each form in a green thread and `join`s
  it; it does not use `guard` around `eval` or `analyze`. Why: an exception raised while the
  interpreter expands a macro (a malformed `let`, no `syntax-rules` match) unwinds through
  the interpreter's C frames when a handler is in force, and the code after `eval` then runs
  a second time (a junk value printed before the error, a wrong message in diagnostics, a
  WebAssembly trap on the next call). Found in review, 2026-12-03; the same happens in the
  stock `chibi-scheme` binary.
- **A fresh interpreter for each run.** The worker starts the next one after answering. Why:
  environments share the library's bindings, so `(set! car cdr)` would break every later run
  and the driver; a stack that ran out is put back by `pg_call` and reported as the form's
  error (`out of stack space`), and the new interpreter makes everything else moot.
- **No interrupt.** A program that never ends, or allocates without end, is the host's
  timeout (20 s), which restarts the worker (D7). Chibi's heap limit does not stop a
  program that allocates without end (it hangs at about 600 MB until the timeout), and a
  green thread cannot be preempted while the interpreter expands a macro, so there is no
  time limit inside the module either.
- **`expand`** (demand, `needs: "position"`): the top-level forms touching the cursor with
  macros expanded, as a code item (language `scheme`) linked to the forms. Chibi has no
  source-level expander: this is `analyze` and `ast->sexp`, so the result is in its core forms
  (`let` is a `lambda` applied, `cond` an `if`; a top-level `define` shows as written). The
  program's imports, macros (`define-syntax`) and record types are evaluated first, nothing
  else of it. A macro that never stops expanding, or an `er-macro-transformer` that runs
  forever, ends in the demand timeout (5 s), which restarts the worker. Here the reader
  asked for the expansion, so a procedural macro runs.
- **Diagnostics never run the program.** The reader's errors; then Chibi, told the imports,
  `syntax-rules` macros and record types, expands and analyses every other form: an
  expansion error (a malformed `if`) is an error at the form, and a global name that is used
  and defined nowhere is a warning at the name (the analysed tree is walked: a local
  variable is never reported; every `define` is declared first, so a use before its
  definition is fine). **Forms that use a macro the program defines are not analysed**, and
  neither are forms that bind one (`let-syntax`); a `define-syntax` whose transformer is not
  `syntax-rules` is not evaluated. Why: the language worker cannot be interrupted and is not
  restarted when a request is slow, and expanding a program's macro can run its code
  (`er-macro-transformer`, which executes the reader's code while they type) or never
  finish (`(define-syntax f (syntax-rules () ((_) (f))))`). Left alone, a runaway macro
  would hang the editor until the page is reloaded. (Haskell's compiler, D26, runs Template
  Haskell splices while it type-checks; Scheme's analysis does not run the program's macros.)
  The cost: no diagnostics inside a use of a user macro. The `expand` output still expands
  them, on demand.
- **Hover and completion:** R7RS-small's names with signatures (`standard.ts`, 337 entries by
  library, checked against the export lists of Chibi's `(scheme ...)` libraries) and the names the program defines (`define`, `define-values`, `define-syntax`,
  `define-record-type`), which win over the standard ones.
- **Two workers,** `lsp` and `run`, each with its own module (the browser fetches the files
  once): a runaway program restarts the runner, not the editor.
- **Grammar:** written for this package (`scheme.tmLanguage.json`): comments (`;`, `#|…|#`
  nested, `#;`), strings with escapes, characters, numbers, booleans, quote marks, vectors,
  `define` forms with the name they define, binding forms, control forms.
- **Size:** 0.6 MB brotli (3.7 MB on disk): the module 139 KB, its loader 23 KB, the
  libraries 400 KB, the two workers 37 KB.
- **Limits:** no `define-library` in a program (Chibi reads it from a file only); no network
  or processes (`(chibi process)` and `(chibi net)` exist and fail); stdin is at its end. A
  `set!` of a standard binding lasts until the run ends. `[` and `]` are symbols, as in
  Chibi (not parentheses). `#!fold-case` and `#!no-fold-case` do not carry over from one
  top-level form to the next.
- **Licences:** Chibi-Scheme and its libraries BSD-3-Clause (and MIT for the SRFI reference
  code in them), Emscripten's runtime (MIT and NCSA) and the C library in the module (musl,
  MIT); all compatible. The package ships the three notices (`chibi-scheme.LICENSE`,
  `emscripten.LICENSE`, `musl.LICENSE`).
- **Checks:** `scheme-conformance` (a diagnostic, hover, completion, every example,
  cancellation) and `scheme-examples`; Vitest for the reader; `tests/scheme.spec.ts` in three
  browsers.

### D49. Code before the reader's: a setup and a prelude (2026-12-03) *(the author's)*
The author's wish: a playground can carry hidden code (libraries to import, a running
example's definitions) that does not crowd the editor, shown on request.

- **Where it goes:** at the start of the document the package sees,
  `setup + "\n" + prelude + "\n" + code` (`packages/protocol/prefix.ts`, with a terminator line after each part when the manifest says so, D67). So the language server sees what
  it defines, and diagnostics, hover and completion work in every package without a change;
  a run runs it first, for the same reason. Why not the protocol's `context` files: they
  reach runs only, so the editor marked what a prelude defines as unbound.
- **In the editor:** the prefix is read-only (a transaction filter drops a change within it
  and cuts one that reaches from it into the code). The setup is hidden; the prelude is
  folded into one line, "▸ Prelude (N lines)", which unfolds on a click. Line numbers count
  from the code; Ctrl/⌘+A selects the code. The cursor steps over what is hidden.
- **Out of the code:** the code a page reads or writes, stores, shares or receives in host
  events (`text()`, `code`, `applyChanges`, `playground-change`, share links, storage, Reset)
  is the reader's code alone, offsets counted from it. Positions the package gives
  (diagnostics, an item's `source`, links) are the document's, and the editor shows them in
  place; a diagnostics item shows its line counted from the code, or "prelude".
- **Declared as:** on `<paidia-playground>`, child templates `<template data-prelude>`,
  `<template data-setup>` (and `<template data-tests>`, a `tests` context file for a check
  output), whose text is no part of the element's code. In Markdown, a fence marked `prelude`,
  `setup` or `tests` instead of `playground` attaches to the next playground fence of its
  language. In Solid, `prelude` and `setup` on `<Playground>` and `createPlayground`. The
  build-time step (D41) composes the same document, so precomputed outputs match a run.
- **Limit:** a run's free-text output (a traceback's "line 14") counts the document's lines,
  prefix included: it cannot be remapped in every language's words.

### D50. A watchdog for the language server (2026-12-03)
A check that never ends held a language's editor until the page reloaded: a Template Haskell
splice, a slow Typst document, a Scheme macro expanding without end. Only outputs had a
timeout (§4.4).

- **What:** the engine starts a timer for each request the editor sends through its
  connection (not `initialize` or `shutdown`, which it times itself). An answer clears it; if
  60 s pass first (`languageTimeoutMs`), the engine restarts the workers and replays
  `initialize` and the documents, as after an output's timeout. The unanswered request gets
  an error, so the editor's client goes on.
- **Why 60 s:** longer than any check a reader waits for on purpose (a first Haskell
  completion, a large Rocq document), short enough that a stuck editor recovers by itself.
- **Diagnostics while typing** are notifications, with no answer to wait for; the editor's
  semantic-tokens request after each change is what notices a stuck check.

### D51. The grammar and renderer modules are checked by their hashes (2026-12-03)
The page checked every worker file against the manifest's sha256 but not the grammar, which
it parses itself (a tampered grammar could run an expensive regular expression on the page),
or the renderer modules.

- `grammar.hash` and `renderers[].hash`: optional sha256 (hex) fields of the manifest, written
  by `assemble`. The registry checks them before use (`core/hash.ts`), as the engine checks
  workers' files; the conformance kit checks them at build time. Outside a secure context,
  where the page has no `crypto.subtle`, nothing is checked, as for workers.
- **Manifest version 1 stays:** the fields are additive and optional; a manifest without
  them loads as before.
- **Amended 2026-12-05: `index.json` is validated.** The page validates every `index.json`
  with `directoryIndex` before it reads it. `blobs`, a package's `path` and a catalogue's
  `path` are paths inside the index's directory (`directoryPath`: relative, no scheme, no
  leading `/`, no `.` or `..` segment); an index with another is `package-invalid`. `paidia
  site` validates an npm package's index the same way before it copies from it. Why: these
  paths are resolved against `index.json`, so an absolute URL or a `..` would let a third
  party's index point a page at files no index of that directory vouches for.

### D52. Outputs linked to each other, marks the page keeps, parameters for a run (2026-12-03)
Asked for by a consuming site (a probabilistic-program simulator: one editor and panes that
link to each other), approved by the author.

- **Outputs link to each other.** A playground keeps the ranges an output links to now
  (`linked()`): set by a hovered or focused part of any output (a code mapping, an item's
  `source`, a tree, graph or diagnostics node), cleared when it is left. The editor marks them,
  and every output of the playground, panes included, marks the parts whose range overlaps
  them (`rangesOverlap`, `core/ranges.ts`); an item whose `source` overlaps gets a bar. The
  editor's pointer links as before (D39).
- **Marks the page keeps:** `el.mark(ranges | null, { scroll? })` (and `mark` on
  `createPlayground`) marks document ranges in a second editor layer (`pg-marked`) and in every
  output, until the next call. `scroll` uses CodeMirror's `scrollIntoView`, which takes no focus.
  The ranges are the document's, as items give them. Why the page sets them, not an item flag:
  the page knows what is current (a step it shows), and the protocol stays as it is.
- **`playground-link` event:** `{ ranges, origin }`, `origin` `"hover"` (from an output) or
  `"mark"`, `ranges` null when none, for page chrome outside the outputs.
- **Parameters for a run:** `playground/produce` gains an optional `args` (any JSON), which
  the host passes through: `el.run(output, args)`, `run(…, args)` in Solid, and `args` in
  `serve()`'s produce context. Additive and optional, so the protocol stays version 1. Not
  declared in the manifest: the page builds its own controls. Running still needs the reader's
  or the page's action (D5).

### D53. Renderers that link (2026-12-03)
A package's own renderer (a step scrubber, a paged table) runs in a renderer frame (D13) and
could not take part in the links of D39 and D52. Asked for by the same consuming site,
approved by the author.

- **Frame to page:** `host.link(ranges | null, { scroll? })` sends a `link` message, which
  the page checks strictly (at most 64 ranges, positions as the protocol's, nothing else) and
  feeds into the linker as a hovered part of an output: the editor and every output mark the
  ranges. Rate-limited to 30 a second per frame, so a hostile renderer cannot flood the page.
  A renderer module runs in the frame's realm and can send any message through the port (it
  can patch `MessagePort.prototype.postMessage`), so the page's check is what counts.
- **Page to frame:** a `links` message with the ranges linked and marked now, at render and on
  every change; the frame checks it and hands it to `host.onLinks(handler)`.
- Ranges are data: the frame still reaches nothing (no network, no page, no other frame), and
  the page never turns them into markup. The sandbox escape tests are unchanged and pass.
- Fixed in passing: a renderer item drawn twice in quick succession could leave its first
  frame behind; a draw a later one overtook now drops its frame.

### D54. `activate()` on the element (2026-12-03)
Asked for by a host that opens a playground only on the reader's action and wants the language
server at once, approved by the author. `el.activate()` starts the engine and connects this
editor to the language server, running no output and firing no `playground-items`; it resolves
once both are done, and waits for the element to connect if called before. It is what a
check-only package's Activate button does, and `createPlayground().activate()` already did it.
D5 holds: a host calls it on a reader's action.

### D55. Solid 2 (2026-12-03)
The Solid front end and the element move to Solid 2, written to its idioms, asked for by the
author, who set aside the 14-day age gate for this change: `solid-js` and `@solidjs/web`
2.0.4 (peer dependencies of the npm package), `@solidjs/vite-plugin` 3.0.1 (Solid's compiler,
in place of `vite-plugin-solid`) for the element, and `@astrojs/solid-js` 8.0.0 in the
consuming site. JSX types come from `@solidjs/web` (`jsxImportSource`).

- **The playground's state stays signals** that the registry's and the engine's callbacks
  write (`language()`, `failure()`, `state()`, items, statuses), not async memos: a page's own
  calls (`el.items()`, `el.declaredOutputs()`) read it at any time, and in Solid 2 a pending
  async value read outside a tracking scope throws. `language` was a `Resource`; it is an
  accessor, and `failure()` says why a package could not load.
- **A write reaches readers at the next flush.** The playground keeps each output's items and
  status as written (`keyed` in `create-playground.ts`), so `onItems` reports the items a run
  just wrote, not the last flushed ones.
- **Async in components is an async memo under `<Loading>`:** a code item's highlighting
  (plain text meanwhile), a graph's layout ("Laying out the graph…"), a renderer's module.
  A component that acts on the loaded value (a renderer's frame, the highlighted code's
  mappings) sits inside the boundary, so nothing outside it waits.
- **Effects are split:** reads in the compute function, writes and the DOM in the apply
  function, which returns its cleanup. Memos with `equals` replace the effects that compared
  a key by hand; `onSettled` replaces `onMount`; classes are `class` arrays and objects;
  `aria-selected` is the string `"true"` or `"false"`, since `false` now removes an attribute.
- **`<Playground>` reads the props that make the playground once,** in `untrack`, which says
  so: its language, code, files, registry, storage and callbacks. An editor keeps the
  reader's text, and a new language is a new playground. `keymap`, `outputs` and `class`
  follow their props.
- **The element** applies marks and binds panes in `onSettled`: a write from a component body
  is an error in Solid 2.
- **Workarounds removed:**
  - The `on:` listeners for `mouseover`, `focusin` and `focusout`. Solid 1 delegated events
    to the document, which a move inside a shadow root never reached; Solid 2 delegates to
    the render's container, inside the shadow root.
  - The renderer item's draw counter (D53): the draw is an effect whose cleanup closes a frame
    that a newer module overtook.
- **Workarounds kept:** the CSP hash of Solid's hydration script in `tests/consumer` (Astro 7.4
  still does not hash it; the hash changed with `@solidjs/web`), and the guard that destroys an
  editor made after its owner went.
- **Checked:** the unit tests, the browser tests in three browsers, the consuming site with two
  islands on one page, and a development build of the element on every test page, which
  reports none of Solid's diagnostics.
- **Known, upstream:** with `@astrojs/solid-js` 8.0.0, only the first island on a page
  hydrates. Once it has, `hydrate` sees `_$HY.done` and renders a later island over its
  server HTML instead. The island works; the swap costs a reflow. `tests/consumer` checks
  that both run and that the first keeps its HTML, and a test marked to fail records the
  second; it passes, and so fails the suite, once the integration is fixed.

### D56. Run fills every output that runs on Run; the logics' evidence in panes (2026-12-03)
The author's wish: the logic packages' outputs, separated into panes. Run's one output held
the verdict, then a proof tree, a Kripke model (its description, graph and table) or a
finite structure, one after another.

- **Run, in the host:** the Run button, the editor's Mod-Enter and `el.run()` without an
  output produce every output whose triggers include `run`, one after another in the
  manifest's order (`createPlayground().runAll()`); a later Run supersedes them. A pane's own
  Run, and `el.run(output)`, produce that output alone. The tab view shows the selected tab if
  Run fills it, else the first that it does. Until now every package declared one such
  output, so nothing else changes.
- **The logic packages:** `run` is the Verdict, one line (linear logic adds why a sequent is
  unprovable, a reason rather than evidence); `proof` holds the tree (logic, linear logic,
  modal logic, calculi); `countermodel` the Kripke model or finite structure (logic, modal
  logic), and for λ-terms the model that shows a type has no term. A pane with nothing to
  show says so in a line (`no proof: not valid in intuitionistic logic`). The panes share
  one search: the server keeps its last answer for a cell and fragment (`remembered.ts`).
  For a cell deduxit refuses, the error's text is the Verdict's; the other panes show its
  diagnostic only.
- **The conformance kit** compares an example's `.expected` with the text of every output
  that runs on Run, in order, and wants each to end with the example's status.
- **Other packages stay as they are:** their Run output is a transcript (a program's output,
  the toplevel's values, a query's answers, a document's pages) whose order is the point.

### D57. A time limit per step (2026-12-03)
Asked for by a learning site whose OCaml cells run phrase by phrase: a phrase over 5 s stops
and restarts the toplevel, but a cell of many phrases, or a check of ten QCheck properties,
may take longer in all. The host timed the whole request.

- **`playground/progress { request, step }`**, a notification from the worker: a step of the
  request begins. The host's limit (`timeoutMs`, or the default) then applies to each step:
  every notice starts the time again. A timeout names the step ("the phrase at line 3 took
  longer than 5000 ms"), and the reader sees it with the stop.
- **Why a notice and not a longer limit:** a longer limit lets one phrase spin for as long as
  the whole cell may take; a limit per step keeps both bounds, and a worker computing without
  yielding still posts its notices, since `postMessage` needs no free turn.
- `serve()` gives a handler `step(name)`; the protocol stays version 1 (an additive
  notification that older hosts ignore).

### D58. Haskell: local packages, a Compile output, the compiler's version (2026-12-03)

*The package and its checks now live in the repository `paidia-dev/languages` (D72); this decision stays here, and that repository's `docs/plan.md` points back.*

Asked for by a learning site that builds GHC programs with nixpkgs and quotes the compiler's
words in its texts. Extends D26.

- **Packages from any source.** `mkHaskellEngine`'s `packages` stays a list (or a function of
  `pkgs.haskellPackages`) of names and of packages of any Haskell package set, and gains
  `{ name, src, dependencies ? [ ] }`: a cabal package from the directory `src` (a path or a
  flake input) with `<name>.cabal` at its root. A derivation such as
  `hs.callCabal2nix "x" ./x { }` already worked in the closure walk and now also builds from a
  directory source (`packages.nix` copies a directory, unpacks a tarball). Why this shape: it
  adds no new argument and no IFD of its own (`callCabal2nix` is the caller's choice, and
  needs IFD). A local package's version is read from its `.cabal` file at build time. Its
  Hackage dependencies cannot be read without parsing the file in Nix, so `dependencies`
  names them (names or packages, as in the list). The solver then picks them from the same
  offline repository.
- **linear-base 0.8.1** (nixpkgs) and its closure build with the wasm32-wasi GHC unchanged, and
  load in the bytecode interpreter: `System.IO.Linear` and a local package that uses
  `LinearTypes` run, with hover and completion on the local package's names
  (`checks.haskell-local`, `packages.haskell-linear`, the test package
  `languages/haskell/linear-demo`). Note: nixpkgs' default set is GHC 9.12's; the closure
  takes its versions and sources, built by the 9.14 wasm compiler under ghc-wasm-meta's
  `allow-newer`.
- **A Compile output** (`compile`, "Compile", trigger `demand`, so Run and its tabs do not
  compile twice): the driver has a fourth entry point, `compile`, that loads the module and
  runs nothing. The worker runs it with `-v0 -Wall` and answers GHC's `rendered` strings from
  `-fdiagnostics-as-json` as one `text/plain` item (plus the diagnostics item, linked to
  ranges). Each message is followed by a blank line, as GHC prints it; `/tmp/Main.hs:` is
  `Main.hs:` (not configurable). The bullets and quotes stay (D26 drops the `•` only in the diagnostics'
  `message`). It is a real compile, with the desugarer's warnings and the linearity errors that
  `-fno-code` (the editor) does not give. `checks.haskell-compile` runs native `ghc -c -v0
  -Wall` of the same release (`packages.haskell-ghc`) on three files (a type error, warnings,
  a linearity error; `languages/haskell/compile/`) and wants the same bytes. The native
  compiler runs in a UTF-8 locale: in the C locale it prints ASCII quotes.
- **Run shows warnings.** It used to pass no warning flags, so only GHC's default warnings
  appeared. Run now compiles with `-Wall` as the editor does; its diagnostics item shows them
  and the status stays `ok`.
- **The compiler's version.** The manifest's `version` is `9.14.1` (the field the protocol
  already has). ghc-wasm-meta's compiler is a dated snapshot of that release
  (`9.14.1.20260731`); nixpkgs' `haskell.compiler.ghc914` is 9.14.1, exposed as
  `packages.haskell-ghc` for a site's native checks. `haskell-compile` fails if the
  WebAssembly compiler's version does not start with the native one's, and if the manifest
  names another.

### D59. Koka: its version, fip diagnostics, a compile output, wrong JavaScript refused (2026-12-03)

*The package and its checks now live in the repository `paidia-dev/languages` (D72); this decision stays here, and that repository's `docs/plan.md` points back.*

A learning site that compiles Koka natively (3.2.9, C backend), quotes the compiler's words
and teaches `fip`/`fbip` asked for these.

- **Version.** `koka-dev` is commit `2d0d6f4` (2026-11-26) of Koka's `dev` branch; its
  `package.yaml` and `koka.cabal` say **3.3.0**. The manifest's `version` is
  `3.3.0-dev-2d0d6f4` (Nix adds the commit to `source.json`'s `3.3.0-dev`); the compiler
  writes `3.3.0` into its build directory and the engine's `version` is `3.3.0 (dev 2d0d6f4)`.
  No release has the in-browser compiler (3.2.9 is the newest).
- **Warnings were lost; now they arrive.** The `fip`/`fbip` check (`Core/CheckFBIP.hs`) runs in
  the type checker, so it is the same on every backend, and it only warns (the program
  compiles). `koka-playground` printed the messages of a failed build only: on success it
  answered `{"success": true}` and dropped every warning. `_koka/playground.patch` flushes
  the modules' messages and answers `{"success": true, "errors": [...]}` as for a failure
  (the `koka` executable does the same: `buildcFlushErrors`). The engine already read
  `errors` of any answer. Now a warning (`fip fun f: the variable xs is used multiple times`,
  unused variables, shadowing, a non-total `fun`) reaches the reader on Run as a diagnostic
  of severity warning, with the compiler's text, and the program runs. While typing, Koka's
  own language server reports the same messages (checked by `koka-examples`).
- **`compile` output** (`triggers: ["demand"]`; kinds `text/plain` and diagnostics): compiles
  without running and returns the compiler's messages as it prints them, each followed by a
  newline, a blank line between, unchanged; with the messages that have a position as
  diagnostics. A clean compile says so. Run still fills `run` alone (D56). Compared with
  native Koka 3.2.9 on the same files (error, warnings): the text is identical except
  - the file's name: `/@virtual/main.kk` for the document, where native prints the path it
    was given (a `module` line is blanked, as for Run);
  - native's line `Failed to compile <file>` after a failed build, and its C compiler's
    messages (C backend only);
  - versions: the dev compiler may word or add messages (none found on the test files).
- **The JavaScript backend's wrong code, found and refused.** A self tail call becomes a loop
  that assigns the new arguments one after another. This commit assigns a parameter and then
  evaluates a later argument from it: `swap-n(b, a, n - 1)` becomes `a = b; b = a`;
  `interleave(ys, xx)` becomes `xs = ys; ys = xs.tail`; a red-black tree's `balance-red`
  becomes `z = z.zip.zip; …; k = z.key`. The program prints a wrong answer (`(2,2)` for
  `swap-n(1, 2, 3)`, native `(2,1)`) or throws a `TypeError` ("Cannot read properties of
  null"). This is what D23 recorded as the lens library's `compose` (reading a variable its
  code has set to null) and probably the escaping exception. `jsbugs.ts` finds the pattern
  in the generated `main.mjs` (a line `p = …` of a `// tail call` block followed by a line
  whose value names `p`; temporaries `var _x = …` compute from old values), and Run then
  fails with an error on the function's declaration saying what was found and that native
  Koka is not affected; nothing runs. No correct translation reads a parameter after
  assigning it, so the check has no false positive in its logic; it has no known false
  positive in practice either: 165 programs (Koka's `test/algeff`, `cgen`, `finally`,
  `async`, `jsgen`, `lazy` and its `samples/`) were compiled and compared with native 3.2.9;
  the check flags one, `basic/rbtree-fbip.kk` (an `fbip` sample, which threw); the other
  differences are listed below. Not covered: modules in a package's `modules` (precompiled; the
  detector reads the program's own module only), and the `compile` output (it never runs).
  A JavaScript `TypeError` or `ReferenceError` at run time that the detector did not catch
  gets a note that it comes from the generated code and that native Koka may run the
  program; a call-stack `RangeError` says the recursion is deeper than the browser's stack.
  Neither claims a cause the engine does not know.
- **Not reproduced:** the exception that escapes its handler (D23). Tried: `try` and
  `final ctl` handlers around a recursive tree insert that throws; both agree with native.
  If it is the same tail-call bug, the refusal covers it; if not, it is still open.
  Other differences between the backends seen in the 165 programs: the `host` of
  `std/os/env` (`js` / `c`), timings, file and process access, `std/async` (not in the
  package), `get-args`, and a runtime message's module name (`main(14, 3)` for the file's
  own name).
- **Tested.** `koka-examples` (languages/koka/check.ts): the new examples (`fip`,
  `fip-warning`) with their diagnostics, the `compile` text of two examples, the language
  server's warnings, and `languages/koka/verdicts/`: 11 programs (handlers, `fip`/`fbip`
  functions, a type error, an unhandled effect, no `main`, an uncaught exception, a warning
  only) whose verdicts (compiles / fails / output) equal native Koka 3.2.9's, recorded in
  `<name>.native` (made by `koka -o prog <name>.kk` in a scratch copy of the directory, then running
  `prog`; `rbtree-fbip.kk` is Koka's `samples/basic/rbtree-fbip.kk`, Apache-2.0, with a smaller `n`), except the three that hit the
  tail-call bug (`rbtree-fbip`, `interleave`, `swap-loop`), where the check wants Run to
  refuse. `jsbugs.test.ts` tests the detector.

### D60. A harness for a site's cells and exercises; the Check library as a findlib package (2026-12-03)
A learning site moving its OCaml cells and exercises here wanted the guarantees its own flake
checks gave: every cell runs clean, every exercise template compiles and fails every check,
every solution passes, in the reader's toplevel, both variants.

- **The harness** is `packages/conformance/exercises.ts` (`checkExercises(package, dir)`,
  and a CLI of the same path), generic over packages. It starts the package's workers under
  Node with the kit's host, as `precompute` does, once per worker variant (variant i of every
  worker, as the kit chooses; one whose probes Node lacks is skipped with a note), and opens
  each document through the protocol, one fresh run per request.
- **Layout.** A file with one of the manifest's extensions is a cell. A directory holding
  `template.<ext>`, `solution.<ext>` or `tests.<ext>` is an exercise, with optional
  `setup.<ext>` and `prelude.<ext>`; its files belong to it, so nothing inside is a cell. A
  missing template, solution or tests file fails. A directory with nothing found fails.
- **Rules.** A cell: every output that runs on Run answers `ok` and shows no diagnostic of
  severity error or warning. A template: the `check` output (the id is an option) answers
  `ok`, which is how the OCaml package says the document compiled (a compile error is status
  `error`, with its verdict "A check could not run"), and every verdict fails. A solution:
  every verdict passes, with at least one. Setup and prelude are put at the start of the
  document by `withPrefix` (D49); the tests are a `context` file of role `tests`.
- **Nix:** `lib.checkExercises pkgs { package; src; }` (`modules/language-lib.nix`, beside
  `checkLanguage`). It is a `lib` function, not an option of `flakeModules.default`, which
  carries no `lib` functions. The npm package exports `paidia/exercises`, as it does
  `paidia/precompute` (D35), since both use the kit's Node host.
- **Tested** by `checks.ocaml-exercises` (a cell and an exercise whose template fails and
  solution passes, in `languages/ocaml/fixtures/exercises/ok`), `checks.ocaml-exercises-catch`
  (the harness must fail, naming the template, on an exercise whose template passes), and
  Vitest tests of the judging and the discovery. `findings.ts` holds what the kit and the
  harness share, so the harness does not load the kit's highlighter.
- **The Check library** is the findlib package `playground-check` (module `Check`):
  `languages/ocaml/dune-project` declares it and `check/dune` gives the library its public
  name (so the project is named `playground-check`, as dune wants for one package).
  `lib.ocamlCheck pkgs` builds it with `pkgs.ocamlPackages.buildDunePackage`, and
  `packages.ocaml-check` is that for this flake's nixpkgs, so a site's native runs have the
  API its tests use in the browser. `checks.ocaml-check-native` links a program to it.

### D61. For a learning site: the keyboard, screen readers, the first edit, localStorage (2026-12-03)
A learning site moving its cells and exercises here asked for these; the author approved the
reasonable ones.

- **No Tab trap (WCAG 2.1.2).** Tab indents; Escape, then Tab (or Shift+Tab), moves focus out
  of the editor (CodeMirror's `temporarilySetTabFocusMode`, bound after completion's own
  Escape). The editor's accessible description says so (`aria-describedby`).
- **Screen readers.** Ctrl/⌘+I asks the language server for the hover at the cursor and says
  it in a live region inside the editor. The toolbar has a `role="status"` line: loading,
  running, and how a run ended. Verdicts already said "Passed:" or "Failed:" in text.
- **Inlay hints.** The editor asks a server that offers `inlayHintProvider` for
  `textDocument/inlayHint` after edits and shows each label after its place, quiet and hidden
  from screen readers (hover and Ctrl/⌘+I carry the same). `@codemirror/lsp-client` has none;
  `core/inlay-hints.ts` is an `LSPClientExtension`, as semantic tokens are.
- **The engine on the first edit or focus:** `start="edit"` or `start="focus"` on the element
  (`start` on `<Playground>`), off by default. Either is the reader's action, so D5 holds; a
  page chooses it knowing the download it starts.
- **localStorage:** `webStorage({ store?, prefix, read?, write?, renamed? })` keeps programs in
  a Web Storage under a site's own keys and format, and moves an entry from a renamed key the
  first time it is read; `storage="local"` on the element. IndexedDB (`browserStorage`) stays
  the default.
- **A Run pressed before the code is there** is answered (rewritten 2026-12-06; the Astro
  early-press script and the Solid component it served are gone). The element draws no Run
  before its code is there: the toolbar's place is reserved, so a reader cannot press it early.
  A site's own button inside `<paidia-control>` does exist early; the shell keeps the last click
  on the control and hands it to the implementation's `press(event)` once the control is bound,
  and D115's rule decides (trusted, at most 5 s old, unused): an older press does nothing and
  the reader presses again. Run waits for the manifest instead of taking a package not yet
  loaded for one that only checks.
- **Exercises** need no new element API: `<template data-setup>`, `data-prelude` and
  `data-tests` exist (D49, D22); README shows an exercise. The protocol's `context` files of
  role prelude or setup reach runs only; the setup and prelude options put them in the
  document, where the language server sees them too.
- **Rust stays check-only.** rustc cannot run in a browser (it needs threads), and
  rust-analyzer's words are not rustc's; a site that quotes rustc keeps its compiled examples.
  A compile output with the compiler's own text exists for Haskell (D58) and Koka (D59).

### D62. OCaml for a learning site (2026-12-03)

*The package and its checks now live in the repository `paidia-dev/languages` (D72); this decision stays here, and that repository's `docs/plan.md` points back.*

Asked for by a learning site that moves its OCaml cells and exercises onto the OCaml package.

- **A time limit per phrase.** The toplevel announces each phrase before it runs (D57:
  `Session.run ~on_start`, `toplevel.ml`'s `onStart`, the glue's `step`), as "the phrase at
  line 3" (lines counted from the reader's code), and each check of a `check` run
  (`Check.equal`, `holds`, `property` call `Check.on_start`) as `the check "name"`. A phrase in
  the tests files is "the phrase at line N of the tests"; one in the hidden prefix, "a phrase of
  the prelude or setup". `run` declares `timeoutMs: 5000`, per phrase now; `check` declares
  `10000`, per check: ten QCheck properties of 100 cases each are far under it, and a reader's
  slow function still stops. The same limits apply to OxCaml, which shares the outputs.
  Tested under Node through the engine (`checks.ocaml-limits`, `limits.check.ts`): twenty
  phrases of a second run to `ok` over the limit in all; one of six seconds is a timeout that
  names "the phrase at line 3" and the workers restart; three checks of four seconds are `ok`;
  a check that spins is a timeout naming it.
- **Several OCaml engines on a site.** `mkOcamlEngine pkgs { id; name; aliases; libraries; }`
  (defaults `"ocaml"`, `"OCaml"`, `[ "ml" ]`, `[ ]`): each package has its own toplevel, packs
  and Merlin files. The glue is one bundle for all; the toplevel script says its id
  (`playgroundOcaml.language`, which the module writes into `toplevel.ml`), so the answers' `code`
  items name the package's own language and keep their highlighting. Ids and aliases must be
  unique on a site. Tested by `checks.ocaml-engines`: two packages (Astring, Re), each sees its
  own library in the toplevel and in Merlin, and the other's is unbound. `docs/guide.md` §6
  shows the use. The site's `paidia.languages.ocaml` entry stays one engine; more go
  through `custom`.
- **The reader's first line: `firstLine`.** An optional field of `playground/produce`, the line
  (from 0) where the reader's code starts in the document (`docs/protocol.md` §5.2).
  `createPlayground` sets it from the editor's prefix; `serve()` hands it to outputs
  (`ProduceContext.firstLine`, 0 without). The OCaml toplevel starts its lexer's line count so
  that the reader's first line is line 1: the compiler's own numbers (`Assert_failure ("", 2,
  9)`) and the step names count from the reader's code. Ranges stay the document's, as D49
  says: the glue adds `firstLine` back. Merlin needs nothing: it sees the prefix in the
  document. The build-time step (`packages/build/precompute.ts`) sends `firstLine` too. Not
  covered: OxCaml's Merlin words a sub-message's place as "Line n" in the document's lines.
- **D22 corrected.** The setup and prelude reach Merlin through the document (D49); `context`
  files of those roles reach runs only.
- **Verdicts carry the detail** (N8). A failed check's detail already arrives as the verdict's
  `message` (D22); `behaviour.check.ts` now tests `holds`, `equal` with and without `print`,
  an exception, and `property`.
- **Inlay hints from Merlin** (N2): `textDocument/inlayHint`, the type after the name of each
  top-level `let` binding (`: int list`), over the request's range. Merlin's own `Inlay_hints`
  query reaches only bindings inside expressions, and its arguments differ between the OCaml and
  OxCaml Merlins, so the server asks `Type_enclosing` at each name of the parse tree's
  structure. A binding with a type annotation or a pattern that is no plain name has no hint, nor
  has a `let` inside a module.
- **Corpus of errors** (N1, `checks.ocaml-messages`, `fixtures/messages/`): twenty typical
  beginner programs, Merlin's first diagnostic beside the toplevel's. Both report the same place
  and, but for the prefix, the same words: the toplevel's "Error: " and a warning's name
  ("Warning 8 [partial-match]:" against "Warning 8:"). Different: a syntax error's words
  (`let x = (1 + 2`: Merlin "Syntax error after unclosed (, expecting `)'", the toplevel
  "Syntax error: ) expected This ( might be unmatched"; `let f x = x +`: Merlin "Syntax error,
  expecting fun_expr", the toplevel "Syntax error"), and an uncaught exception, which only the
  toplevel can report.
- **Doc comments in hover** (open question): hover shows them for the standard library, Check
  and QCheck (their `.cmti` files are in the packs); tested. A library that installs no `.cmti`
  or `.cmt` has none. odoc's link syntax `{{!x} text}` appears raw.
- **Sizes** (N5, brotli, from the manifest): toplevel 1.94 MB (WebAssembly variant) or 1.02 MB
  (JavaScript variant), Merlin 2.96 MB (script 0.47 MB, interface packs 2.49 MB); the README's
  OCaml row lists them apart. Merlin loading on demand needs the engine's support, which is not
  built.

### D63. Scopes, and engines that end (2026-12-03)
Reported by a host whose readers open playgrounds written by other people: the registry kept
one engine per language and base for the whole tab, and its workers keep what a block's
code leaves in them (a listener on the worker's prototype, a changed `Object.prototype`,
Pyodide's `from js import self`). A block could then see the code of every later playground
of its language, and write it where its author can read it.

- **The threat, stated:** one engine runs the code of every playground of its language in its
  scope, and the language server sees all their documents. Playgrounds whose authors do not
  trust each other must not share a scope. The sandbox (D5, D6) keeps code from the page, its
  origin and the network; it does not keep two playgrounds of one engine apart.
- **`scope`:** an attribute of `<paidia-playground>`, a prop of `<Playground>`, an option of
  `createPlayground()`; any string. Playgrounds share an engine only when language, base and
  scope are all equal (`registry(base, scope)`). Without it, nothing changes.
- **Engines end:** a playground holds its language while it lives (`Registry.hold`); when the
  last one goes, the engine is stopped (its frame and workers end) and the language dropped,
  after 30 s, so that a redraw that attaches the element again keeps it.
- **Why not a fresh worker per run:** every Run would pay the runtime's start (the OCaml
  toplevel about a second, GHC three, Pyodide more), and the language server would still see
  every document. A scope is the boundary that holds for both; a host that wants a fresh
  engine per text gives each text its own scope.
- **What a scope shares, said in the docs** (2026-12-04): a reader took cells with one `scope`
  to share state between runs. They share the engine: the loaded runtime, the workers and the
  language server, which sees every document of the scope. They share no definitions: each run
  is a fresh program (protocol §5, "Fresh state"), so it sees neither an earlier run nor another
  playground's code. What code leaves in the workers themselves (the threat above) is shared.
  Playgrounds with no `scope` already share one engine per language and base; `scope` only
  separates. `docs/elements.md` (from `api.ts`) and the README say so. State shared between
  cells is a site's to build (a prelude or setup, D49).

### D64. Change outputs: errors and cheap runs (2026-12-03)
Asked for by a host that shows each playground's outputs as tabs: it reruns the outputs that
declare `change` while the reader types, keeps the last good result on screen and swaps it
only on success. It needs a failure told from a result, and wants the cheap `run` outputs to
rerun too.

- **The rule (protocol §5.2):** a `change` output whose document does not parse, or does not
  check, for what that output shows, answers `status: "error"` with the reason (diagnostics
  or text), never `ok` with an error message as items and never `ok` with no items. `ok`
  with no items stays for a document with nothing to show (no term, no headings). The output
  declares the diagnostics kind (or `text/plain`) for the reason.
- **Audit of the `change` outputs.** Already right: Gleam `javascript` and `erlang` (compile
  failure: `error` with diagnostics), Lua `bytecode` (`error` with the compiler's message),
  Standard ML `types` (`error` with the type or syntax errors, after the bindings so far),
  TypeScript `js` (`error` with the syntax errors; type errors do not stop `transpileModule`
  and are not failures here), Typst `run` (`error` with diagnostics, no pages), and
  `debruijn` of both λ-calculus templates (`error` with the parse error). Fixed: SQL
  `schema` answered `ok` with the tree of the statements before a rejected one, and now
  answers `error` with the problems (it declares the diagnostics kind; the output moved to
  `languages/sql/schema.ts` to be tested); Typst `outline` answered `ok` with the headings
  of a tree that had error nodes, and now answers `error` with Typst's diagnostics when the
  document does not parse (a document that parses but fails to compile still has an
  outline); the conformance fixture's `lines` answered `ok` with a table on a line the
  fixture calls an error, and now answers `error`.
- **The check, in the kit:** `checkLanguage` takes `invalid.text`, a document the package
  says cannot be produced; the kit asks every `change` output for it and fails one that
  does not answer `error` with items. It is general in what it does and per-package in what
  it feeds, because a document that cannot be produced differs by package (a syntax error
  in one; in another, a type error that still compiles), so a package names it, as it names
  its `diagnostic`. Set for echo, Gleam, Lua, SML, SQL, TypeScript, Typst and both
  templates; the kit's own tests cover a worker that answers `ok` and one that answers
  `error` without a reason. Per package also: a Node test of SQL's `schemaOutput`
  (`analysis.test.ts`) and `cargo test` of Typst's outline and the Rust template's
  `debruijn`, which show the cases (an error in the middle, an empty document) that one
  invalid document cannot.
- **Audit of the `run` outputs for `change`.** A `run` qualifies only if it is bounded, free
  of side effects a reader would mind, and answers well within 2 s. Typst `run` already has
  `run` and `change`. None else qualifies:
  - the programs of a reader (OCaml, OxCaml, Koka, Effekt, Haskell, Python, JavaScript,
    TypeScript, Lua, Gleam, SML, Scheme, Prolog) can loop or run long; Koka, Effekt and
    Haskell also compile for seconds;
  - SQL runs a script whose recursive query can loop;
  - Rocq and Agda check a file in seconds to minutes;
  - the logics' `run`, `proof` and `countermodel` are fast on textbook sequents (1 to 150 ms
    measured) but a pigeonhole problem of 4 pigeons took over 60 s, and the prover's
    bounds are not 2 s bounds;
  - the λ-calculus templates' `run` stops after 1000 steps, but a term can grow
    exponentially within them (a Church numeral applied five deep to a tripling and a doubling
    function did not finish in two minutes), so the step count does not bound the time.
  A package that bounds its program tightly (steps and size) can add `change` to its `run`.

### D65. For a chat: the editor alone, its geometry, static highlighting, items outside (2026-12-03)
Asked for by a chat whose code blocks look the same whether their playground runs or not:
the editor alone, drawn like the chat's static code box, started and stopped by one button,
and the outputs as the chat's own tabs.

- **`chrome="none"`** on the element (`chrome` on `<Playground>`): the editor alone, no
  toolbar, tabs or outputs. Everything else stays: `run()`, `seed`, `stop()`, the events, and
  the `role="status"` line for screen readers, which now sits outside the toolbar.
- **The editor's geometry as tokens:** `--pg-line-height`, `--pg-editor-padding-block`,
  `--pg-editor-padding-inline`, `--pg-editor-bg`, `--pg-editor-border`, `--pg-editor-radius`,
  and `--pg-editor-gutters` (`none` hides the line numbers). The defaults are CodeMirror's,
  so nothing moves unless a page sets them. Why tokens: a page that styles the shadow root's
  internals breaks when they change.
- **`highlight(language, code, { base })`,** exported by the element's module: HTML with the
  editor's `pg-t-*` classes, from the package's grammar alone (no engine: D5). The element's
  directory ships `playground.css`, whose rules colour them inside `.pg-code` (or `.pg`), with
  the same tokens and light and dark defaults as the editor.
- **`<paidia-items>`:** a list of items a page holds (its `items` property, as
  `playground-items` gives them, each checked as `seed` checks), drawn as an output pane
  draws them. With `for` and `output`, its buttons act through that playground, whose events
  bring the new items, and its parts link to the editor; without, the buttons are off.
- **`itemsToMarkdown(items)`,** in `packages/protocol/markdown.ts` and the element's module: a readable
  copy, the same in every host. One way only: Markdown loses graphs' layout, buttons, refs and
  links, so a host stores the items as JSON, which `seed` and the items element take back.
- **`el.stop()`** (`createPlayground().stop()`): stops the engine now if no other playground
  of its scope holds it; the next run starts it again. Without it, the engine ends 30 s after
  the last playground leaves the page (D63).
- **Fixed on the way:** an item's button (`act`) cleared the output before the request, which
  released the items' refs, so the server dropped the session the button acted on. A run
  starts an output afresh; a button changes the items shown.

### D66. For a chat: the language server without the editor, ranges, typing, tooltips (2026-12-03)
Asked for by the same chat after moving onto 0.4.0. One of its designs never shows the
editor: the code is the chat's own text, and the language runs in a hidden element.

- **The language server's answers from the element:** `el.diagnostics()` (the last set the
  server gave, mapped over edits since), `el.hover(position)` (`{ text, html, range? }`, the
  HTML sanitised as the editor's tooltips are), `el.inlayHints(range?)` (`{ position, label,
  kind?, paddingLeft?, paddingRight? }`), and the `playground-diagnostics` event with each new
  set. Positions are the document's, as `mark()` and items' `source` use. They work with the
  element hidden, since the editor exists and holds the document either way. Each starts the
  language server, as `activate()` does: for a reader's action only (D5, D54). Why on the
  element and not `registry.analyze(language, code)`: the element already holds a document
  open on the server and keeps it in step with edits; a registry call would open, sync and
  close a document per question, and its answers would not match the editor's.
- **`highlightRanges(language, code, { base })`:** the same tokens as `highlight()`, as `{ from,
  to, classes }` offsets into the code, for a page whose own CodeMirror marks a stopped
  block's lines. Plain text has no range.
- **Typing and focus from the host:** `el.insertText(text, { at: "end" | "cursor" })` types
  as the reader would (one undo entry, `playground-change`, and `start="edit"` starts the
  server); `el.focus({ at: "start" | "end" })` overrides `HTMLElement.focus`. Both wait for
  the editor, so a host holding keystrokes until a block has started need not poll for it;
  `playground-ready` and `el.ready` say when it is there.
- **Tooltip tokens:** `--pg-tooltip-bg`, `--pg-tooltip-fg`, `--pg-tooltip-border`,
  `--pg-tooltip-font` (a font family; code in a tooltip stays monospace) and
  `--pg-tooltip-radius`, for hover, diagnostic, completion-info and signature tooltips. The
  defaults are the playground's own background, text, border and UI font, which replace
  CodeMirror's grey box and the monospace prose. The severity bar takes `--pg-error`,
  `--pg-warning` and `--pg-info`.
- **Fixed on the way:** with `chrome="none"` the outer frame kept its 1 px border, so the
  element was 2 px taller than its lines and could not match a static box exactly. The
  editor alone now has no frame (`.pg-bare`). And a playground removed together with its output or items
  elements (one subtree) made them look up its id in that detached subtree, which threw;
  a detached pane now binds to nothing.

### D67. The next version's API: the protocol layer, the kit, exercises, composition (2026-12-04)
The first part of an API overhaul (the specification is a design with amendments the author
accepted: items, snapshots, hidden parts and the kit; the front end, the built directory and Nix
follow as their own decisions). Everything here is additive within protocol version 1.

- **A pure-data layer in `packages/protocol`,** with no DOM and no import beyond the package:
  `items.ts` (`applyItems`, `releasedRefs`, `streamedItems`, `validateItems`, `itemsToText`),
  `markdown.ts` (`itemsToMarkdown`), `ansi.ts` (`parseAnsi`), `prefix.ts` (`prefixLayout`,
  `withPrefix`, `composeDocument`, `documentHash`) and `snapshot.ts` (`CodeRange`, `RangeInput`,
  `OutputSnapshot`, `RunInfo`, `ItemsDetail`, `RunResult`, `Fallback`, `PlaygroundError`,
  `validateSnapshot`, `toStorable`). `core/items.ts`, `markdown.ts`, `ansi.ts` and `prefix.ts` are
  one-line re-exports until the front end imports from `packages/protocol`. Tests moved with the
  code. Why: a server or a package author links this layer without a browser; it is also the
  unit a later licence decision can cut (the author's, asked once at the end).
- **Snapshots.** `validateSnapshot(value)` gives `{ ok, snapshot?, errors: { path, message }[] }`:
  `ok` means nothing was wrong; when only items are, `snapshot` holds the rest with those items
  dropped (a page may draw it); when the envelope is wrong there is none. `toStorable` copies the
  known fields only. A snapshot carries `documentHash`, the hash of the composed document (setup,
  prelude and code), so a changed hidden part marks outputs stale; stale means its `documentHash`
  differs from the playground's, or, when absent, its `code` does. `documentHash` is cyrb53 (53
  bits, 14 hex digits): synchronous, the same in every runtime, not cryptographic (it detects
  change, not tampering), where `crypto.subtle` is asynchronous and absent outside secure contexts.
- **Errors.** `PlaygroundError` (`code`, `url?`, `output?`, `step?`, `ms?`, `probes?`; `toJSON()`)
  lives in the layer, so a server can read an error a host stored.
- **`composeDocument({ setup, prelude, code }, manifest)`** gives `{ text, firstLine, codeStart }`.
  A hidden part's last line break is dropped and one written; each non-empty part is followed by
  the terminator on a line of its own, if the manifest declares one. `prefixLayout` counts the
  terminator lines in `setupLines` and `preludeLines`, so the editor's hidden and folded blocks
  cover them and `firstLine` follows. The editor (through `Prefix.terminator`), the build-time
  step (`precomputePage` hands its compute function the parts, and the package's manifest
  composes them), the kit and the exercises harness all call it.
- **Protocol additions:** `policy: "plain"`; `outputs[].replaces` and the manifest's `retired`
  (neither may name a declared output); `languageId` (what `didOpen` says, in the host, the kit,
  the harness and the build step); `document.terminator` (1 to 16 characters, one line);
  `examples[].expectedOutputs` (`{ output: path }`), `.setup`, `.prelude`, `.tests`;
  `files[].lazy`. Refused now: an output with no `triggers`, and `needs` without a `demand`
  trigger (both are cross-field rules, so `schemas/` cannot say them; the prose does).
  `Policy` has `plain`; the frame build keeps its two frames until the plain frame lands.
- **Kit.** New options `inlayHints`, `signatureHelp`, `definition` (`target` is the first
  place's `{ line, character? }`), `wordCompletion` (the manifest needs `editor.wordChars` and
  the label one of them). `hover.contains` is matched against the hover's plain text (strings,
  Markdown and marked strings' `value`, code fences removed). Each output is produced once per
  declared trigger (the check is named `<output> (<trigger>) on <example>` when it has several).
  An example's hidden parts are composed, `firstLine` and the tests sent. `expectedOutputs` is
  compared with `itemsToText` of the answer to the output's *first* trigger; `expected` keeps its
  meaning (the text kinds of the Run outputs, in order). `markup.*` scopes in the grammar are a
  warning (`ok`, with a message), never a failure. The capability's outputs are compared with the
  manifest's without `replaces`, which only the manifest carries. A `position` demand output still
  gets the whole text as its range, as before; the host's own range for it is the front end's.
  `update: <dir>` writes the files it would compare, named relative to their example's directory
  (the path itself if outside it), and does not require them to exist.
- **`itemsToText`** is the documented printer (protocol §5.3): text and ANSI as given, code as a
  block, tables as tab-separated rows with the columns first, trees indented two spaces, graphs as
  `a -> b label`, verdicts as `ok name` and `FAIL name: message`, diagnostics as `line:col
  severity: message` from 1; images, HTML and custom kinds print nothing. `itemsToMarkdown`
  stays a separate printer: Markdown has to escape, fence and nest, which the text form must not.
- **Exercises.** `checkExercises(dir, src, { checkOutput, mode })`, `mode` `tests` (default; a
  tests file is required, said when missing) or `gaps` (the template must run, even with
  warnings; the solution must run clean, as a cell does). The harness composes with
  `composeDocument` and sends `firstLine`. Nix: `checkExercises pkgs { package; src; output ?
  "check"; mode ? "tests"; }`; the script takes `--output` and `--mode`.
- **`paidia` command** (`packages/build/cli.ts`; a bin of the npm package, a command of the dev
  shell): `check` (`--update <dir>`), `exercises`, `precompute`, `compose` (flags or an exercise
  directory). It calls the functions Nix wraps. The scripts at `packages/conformance/cli.ts` and
  `exercises.ts` stay, since Nix runs them.
- **OCaml and OxCaml:** `document.terminator = ";;"`. Without it, a hidden definition ending in an
  expression takes the reader's next top-level expression as an argument (`let add a b = a + b`
  then `()` is one phrase), and a template that must fail can pass or fail for the wrong reason.
  `checks.ocaml-exercises-catch` has a fixture of exactly that (`fixtures/exercises/hidden-definition`):
  with the terminator the harness reports the template as passing its checks. Verified against the
  built package both ways. The grammar's `markup.*` scopes are gone from both (OxCaml's is
  generated from OCaml's): parameters are `variable.parameter.function`, record fields
  `variable.other.member`, `let`, `module` and `class` `storage.type`, and `=`, `:`, `*`, `->`
  and the other operators `keyword.operator`, where they were stacks of borrowed scopes (string
  and regexp colours, italics, underline). Function names stay in the grammar's italics and bold
  (`emphasis`, `strong`), which are not markup.
- **Docs:** protocol §2 to §7 (the fields, "what runs when" in §5.1, the document in §4.2,
  "innermost wins" and "how items print" in §5.3, no `markup.*` in §6), the guide (the kit's
  options, `editor.wordChars`, exercise modes, `invalid.text`), README and AGENTS.md.

### D68. The built directory and serving (2026-12-04)
The part of the API overhaul that makes a playgrounds directory one thing a host serves.

- **Layout.** `index.json` (version 2; the old fields stay beside the new), `blobs/<sha256>.<ext>`
  (a part keeps its file's extension; the hash is of the stored bytes, gzip included),
  `packages/<id>.<manifestHash12>/` (manifest, grammar and examples; no worker files),
  `frame/<policy>/<hash12>.html` for the policies `wasm`, `eval` and `plain` (the new one: neither
  `'wasm-unsafe-eval'` nor `'unsafe-eval'`, for a package that needs neither), `frame/render/<hash>.html`,
  `element/`, `headers.json`, and `headers/{_headers,nginx.conf,Caddyfile}` only when a base is
  given. **No base is baked in**: every URL is relative to `index.json`, so one build serves
  under any path. `frames.json` is no longer in the directory; `index.json` has `frames` and `blobs`.
  `runBytes` is the bytes a run fetches (the variant's files).
- **`index.json` 2** (`packages/protocol/directory.ts`, `validateIndex`): `paidia: 2`,
  `blobs`, `packages[{id, name, aliases, path, license, outputs, variants[{runtime, probes, bytes,
  runBytes}]}]`, `frames{wasm, eval, plain, render}`, `headers{base}` when built with one.
  Reserved: a top-level `remote` and a per-package `remote` (D71).
- **Core edits, as few as possible.** `core/engine.ts`: option `blobs` (the directory's URL), a file
  is fetched from `blobs/<blobName(hash, path)>`, the launcher is asked for a policy (`eval` if any
  variant evaluates, `plain` if none needs WebAssembly, else `wasm`). `core/registry.ts`: reads
  `index.json` for `frames` and `blobs`. Nothing else in core changed.
- **Headers as data** (`packages/headers`): `headers.json` holds the rules (page, frame policies,
  detach and set lists); `rulesFor(data, {base, frameAncestors, xFrameOptions})` resolves a base;
  `toHeadersFile`, `toNginx`, `toCaddy` and `renderFor(host)` render. One rule per frame policy
  directory, ending in `*`, covers a path with and without `.html`. Eight rules for the three
  policies and the renderer frame. `X-Frame-Options` is kept by default (D18) or detached
  (`--x-frame-options detach`); `--frame-ancestors` sets the frames' ancestors. Caddy cannot defer
  a deletion, so its detach is a plain `-X-Frame-Options` before the site's own header.
- **`paidia/serve`** (`packages/serve`): `serveDirectory(dir, {base, htmlHandling,
  precompressed})`, a fetch-style handler returning `undefined` for what it does not hold;
  `toNodeHandler()`. It applies the same rules as the files, so what a test sees is what a host
  serves. `htmlHandling: "cloudflare"` serves `x.html` at `x` and redirects `x.html` (308).
  Brotli siblings when `precompressed`. The Astro dev server and the e2e server use it.
  `paidia serve <dir> --base … --port …`.
- **`verifySite`** (`packages/build/verify.ts`): a list of checks (`CHECKS`) over a built site,
  as the host serves it: the packages and blobs exist and match their hashes; each frame has exactly
  one policy at its path with and without `.html`; the page's CSP (header and meta) allows the
  sources `headers.json` names; a `_headers` file is read as Cloudflare and Netlify read it (file
  order, splat, placeholders, `!` detach, values joined by commas) with the hosts' limits
  (rule count, line length) and the reserved header name; nginx and Caddy compare the rendered
  file. Netlify's reading is the same as Cloudflare's for these rules; this is from its
  documentation, not run against a live site. `paidia verify <site> --base … --for <host>`;
  `lib.checkSite pkgs { site; base; host ? "cloudflare"; }`; `checks.playgrounds-site` from the
  flake module when `paidia.site` is set.
- **`paidia headers <dir> --base … --for cloudflare|netlify|nginx|caddy`** prints the file.
- **Build.** `mkPlaygrounds pkgs { packages; base ? null; precompress ? false; }`. `assembleSite`
  verifies each file against the manifest before writing its blob, and refuses one that differs.
  Precompute unpacks the packages from `blobs/` into temporary directories first, since module
  workers import siblings by relative URL.
- **Astro integration.** Joins the Markdown processor's own plugin list (`unified` or `satteri`),
  computes Solid's hydration-script hash itself for a site with `security.csp` (a site no longer
  lists it), renders the header file for the site's URL base and host, serves the directory in
  the dev server through `serveDirectory`, and verifies the output after the build (`verify:
  "error" | "warn" | false`; default error).
- **Tests.** The e2e server is `serveDirectory`; `tests/prepare.ts` assembles directories with
  `assembleSite`; `tests/sandbox.spec.ts` allows exactly `index.json`, the frames, the manifest
  and `blobs/<hash>.<ext>` from a package's frame and still sees every escape refused.
- **Docs.** README, guide §6, protocol §1, AGENTS.md and a "Hosts" page (`docs/hosts.md`, on the
  site): each host's recipe, the one console error per page that Cloudflare's injected bot-detection
  script causes under a strict CSP and how to turn it off, and the two-step copy for a deploy (the
  content-addressed files first, then `index.json` and the entries, so a visitor never sees an
  index that names a missing file). A deploy helper is not provided.
- **Seams for the remote (D71).** (1) The page policy and the renderers take extra
  `connect-src` as data (`pageAdditions({connectSrc})`, `DataOptions`). (2) `verifySite` is a list
  of checks, so a connect-src check joins it. (3) The `index.json` validator reserves `remote`
  at the top level and per package. (4) `paidia serve` has the place for `--engines <dir>` (built in D71).
- **Amended 2026-12-05: frame documents come only from the elements' own release.** A page
  opens the frame documents of its default base (the built directory beside the elements,
  `configure({ base })`, or the first of `configure({ sources })`), the copies
  `configure({ frames })` names, or the text the loader pins (D88). It never reads the
  `frames` or `sandbox.frames` of the index that lists a package: a package from another
  directory, named by a `base` attribute or a listed source, runs in the elements' frames, and
  its `text/html` and own kinds draw in the elements' renderer frame (`releaseFrames` in
  `core/catalog.ts`, `frameSource` in `core/frames.ts`). The release's paths must be
  `frame/<kind>/<name>.html` (`frame/network/<kind>/…` for a list), else `package-invalid`.
  `paidia verify` fails an index that names a frame document other than the framework's: one
  named by its content, holding one inline script that its policy pins by hash, the exact
  policy of its kind and no other element, the worker frames sharing one script. Why: a frame
  document a package's index chooses runs under its own policy or none, so it would have the
  network and receive the reader's code and input; the policy a frame reports (D105) is that
  document's own word. `tests/hostile-index.spec.ts` names an absolute URL, a `../` path and
  a same-origin page as a foreign index's frames, with full headers and none, in three
  browsers: none is requested, and the run and the renderer frames are the elements'. A
  bundled page (the framework wrappers) calls `configure({ base })`: its default base is the
  directory above the bundle's chunk, and an element's `base` names packages only.

### D69. The front end: one model, three elements, entries, tokens, testing (2026-12-04)
The part of the API overhaul that replaces `create-playground.ts` with a framework-free model.
Built in layers, each a commit; this entry says what each one decided where the specification
left a choice. Sections are added as the layers land.

**The model** (`packages/core/playground.ts`, layer 1).
- `createPlayground(options)` returns a `Playground`, an `EventTarget` with `subscribe()`. It
  holds the code, the hidden parts, each output's state, the package, the engine and the server.
  `PlaygroundModel` is the class. It imports CodeMirror only through `import("./editor.ts")` in
  `attach()`, so a model that never shows an editor never loads it.
- **`RunOptions.by`.** The specification's `RunInfo.by` needs a way to say "the reader pressed a
  button": `run(outputs, { by: "reader" })`, default `"host"`. The elements pass it.
- **Events by model.** `playground-change` has `by: "reader"` for typing in the editor and
  `"host"` for `insertText()` and `applyChanges(…, { as: "reader" })` (the table of §3.2): the
  effects (undo entry, live outputs, `start`) are the reader's, the label tells a page who asked.
- **`link()`.** The model has `link(ranges | null)` beside `mark()`: what hovering an output
  marks. It replaces the Solid `link()`; `hovered` is a `CodeRange` (an empty range at the
  pointer), and `linked`, `marked` are `CodeRange[]`. Views compare in code terms.
- **`follow(output)`.** A view that shows an output calls it; it is how "a tab shows it, a pane
  shows it" reaches the model. It returns the release. `live` is a property of the model too.
- **`isLive()`, `isStale()`.** The model answers for a snapshot or detail: live is "the model's
  current snapshot of that output, from a run with this `run.id`, not seeded, not stale". The
  items element asks it. `act()` rejects with `PlaygroundError` code `cancelled` for a snapshot
  that is not live.
- **Per-step limits.** A run's limit per step is `options.timeout`, else the output's own
  (`defaultTimeout`). The wait for the engine (download, start, restart) is a named step
  ("downloading X", "starting the engine", "restarting the engine") that each progress report
  starts again, with a limit of 60 s unless `options.timeout` says otherwise. `runTimeout` is a
  ceiling for the whole `run()`; it ends the run with status `timeout` and `step: "the whole run"`.
- **A superseded run** resolves `cancelled` without an event (the later run owns the output);
  `cancel()` and `stop()` give a final `cancelled` event.
- **Documents without an editor** (the first part of §7 phase 4). A model with no editor
  (never attached, or attached with `defer` and not yet shown) tells the server its document
  itself through the engine's channel (`didOpen`, then a full-text `didChange`), and sends
  `didClose` when an editor takes over. Queries (`hover`, `inlayHints`, diagnostics) need the
  editor and answer `null` or `[]` without one. `activate()` makes the editor if a host was
  attached; `run()` does not.
- **Engine changes.** `EngineState` has `starting` (files here, workers starting) and
  `ready.fallbackInfo` (`Fallback`, as data). `Engine.failure` is the error thrown, a
  `PlaygroundError` where the cause is known (`network`, `integrity`, `worker-failed`, `timeout`).
  `Engine.close()` forgets the `initialize` request and the documents, and the registry drops its
  language client when the engine goes idle: after `stop()`, `activate()` makes a new client and
  the editor connects to it (bug 2 of §5).
- **Catalog and engines.** `core/catalog.ts` is the catalog, one per base: the index, each
  package's manifest and grammar, renderers, the frame documents. It resolves a name to an id once
  and imports no `Engine`, so highlighting and drawing items never build or load one.
  `core/registry.ts` is the engines, per base and scope: `Registry.language(name)` is the catalog's
  entry plus an `engine` made when first read, cached by id, so an alias shares its package's
  engine (bug 4). Registries of one base share one catalog. `hold(id)` and `holders(name)` count
  by id. `core/config.ts` holds `configure({ base })` and `defaultBase()` alone, so that setting
  the base loads nothing: the base is what `configure` said, else the directory beside a built
  element (the build defines `__PAIDIA_BUILT__`), else `/paidia/`. The directory
  above the module is `new URL("../", here)` with `here = import.meta.url` in a variable
  (2026-12-04): written as the literal `new URL("../", import.meta.url)`, a site's Vite reads
  an asset reference and warns "doesn't exist at build time" (seen building `tests/consumer`);
  the variable form is resolved at runtime, as intended, with no warning.
- **The frame's three failures:** the handshake waits 10 s (3 s of grace after `load`),
  then `diagnoseSandbox(url)` fetches the frame document once and names the cause:
  `frame-blocked`, `frame-headers` (its policy lacks `sandbox` or `frame-ancestors`, or the
  header forbids the page) or `frame-silent`. The message goes to `console.error`.
- **The editor's `disable`.** The language client carries only what every editor needs
  (diagnostics, capabilities); the editor adds completion, hover, signature help, semantic tokens
  and inlay hints itself, each unless `disable` names it. Tab focus mode holds until another key
  or blur; hover read aloud has no fences.
- **Seams for the remote (D71, not built).** `Launcher` in `core/sandbox.ts` stays the one place
  workers start; `PlaygroundState.server` means the language server; `PlaygroundError` codes,
  `RunOptions` and the state are plain data that S2 extends (`connection`, `remote-*`,
  `remote: true`). `Engine.#start` starts every worker at once through one launcher: S2 starts
  workers by role and placement there, per worker.

**The faces** (layers 2 and 3).
- **Solid.** `createPlayground(options)` is the model with a `Proxy` whose reads track one signal,
  bumped a microtask after the model changes (a model may change while a component runs, where
  Solid 2 allows no write). `<Playground>`, `<PlaygroundOutput>` and `<PlaygroundItems>` show a
  model (`playground`) or make one from their props. A rule that cost a freeze: anything read
  from the tracked model that must keep its identity (the registry, a linker, an action
  function, liveness) goes through a `createMemo`, and an effect whose apply writes to the model
  computes a primitive. A new object at every read re-ran the effect, which wrote, which bumped.
  The static code is removed when the editor is made.
- **Shells.** `shell.ts` makes each element a small class: attributes and their properties work
  at once (a property is its attribute), `queued` members run when the implementation is there
  (`mark`, `seed`, `stop`, `focus`, …), `waits` members return a promise that waits for it
  (`run`, `activate`, `hover`, …), `answers` members answer from what is known (`output(id)` is
  idle, `state` is `loading`), `lazy` properties are promises (`ready`), and a property set
  before the upgrade is taken over. States go to `ElementInternals.states`. The implementation
  (`playground.tsx`, `output.tsx`, `items.tsx`) is a chunk loaded with the first instance
  (since D110, when the element comes near the viewport, or as its `load` attribute says).
- **`<paidia-playground>`** makes its model from its attributes and children at its first
  connection and keeps it across a move. Disconnecting detaches the editor and, after 30 s,
  drops the model, keeping the code. Changing `language`, `base` or `scope` makes a new model
  with the code as it is; every other attribute is `model.update()`. `language` is the
  attribute's string (the package's description is `playground.language`). `storage-key`
  defaults to `<pathname><search>#<share or id>`, and the old key `<pathname>#<id>` is moved
  once. An example chosen in the menu is kept under `<key>:<example id>` where edits are kept,
  else replaces the code. `precompute`'s `<template data-outputs>` takes snapshots or the old
  `{ output: items }` record. Commands `--run`, `--activate`, `--stop` and `--reset` come from
  `command` events; a button press is the reader's action. There is no `playground-ready`:
  `state.editor` says it.
- **Views.** `<paidia-output>` and `<paidia-items>` find a model by the
  `playground` property (an element or a model) or by `for`, an id in their own root; a
  `<paidia-playground>` announces its model when it makes or drops one and every view re-binds.
  They fire `playground-bind` and `playground-render` (a `ResizeObserver` on their content).
  The pane's `data-output` and `data-status` are set on the `.pg-output` inside the shadow root
  (a hook for CSS and tests), no longer on the host.
- **One release of old names**, each warning once: `outputs` for `tabs`, `storage="browser"`
  for `indexeddb`, `seed(output, items)` for `seed(snapshot)`, and `run(output, args)` for
  `run(output, { args })`. The `id` is not a share name any more: `share` is.

**Entries and sizes** (layer 4).
- The build writes `define.js` (the three shells, 2.2 kB brotli), `index.js` (the classes,
  `configure`, `diagnoseSandbox`; 10 kB), `highlight.js` (`highlight()`, `highlightRanges()`,
  `Highlighter`, no engine and no Solid), `items.js` (`validateItems`, `validateSnapshot`,
  `toStorable`, `applyItems`, `itemsToText`, `itemsToMarkdown`, `graphSvg(item)`; no DOM), and
  hashed chunks beside them: the playground, the editor, the language-server client, the item
  views, Vim's bindings, `layoutGraph`. The npm package's entries are named: `core`,
  `element`, `element/define`, `highlight`, `items`; `core/*` is gone.
- `packages/element/sizes.ts` measures the files and what each entry and each lazy chunk loads;
  `checks.element-size` holds them under budgets (ceilings about 15 % above what is
  measured; since D108 the rows of `packages/element/modules.ts`, 2 % above). The measured sizes are larger than the specification's estimates for the views
  (about 105 kB each, against 42 kB), because the playground, output and items chunks share one
  common chunk (Solid, the highlighter, the core); a finer split is a follow-up. The editor
  chunk is 237 kB and the language-server client 124 kB, with the editor's own share included.
- Not done from phase 4: the workers by role (the engine still starts every worker at once),
  lazy files (a worker's files are all fetched at the start) and the document-without-a-view
  queries (a model without an editor answers `null` to `hover()` and has no diagnostics). They
  are the seam S2 needs (D71); `Engine.#start` and `Launcher` are where they go.

**Tokens** (layer 5).
- `core/tokens.ts` is the one list of design tokens. `playground.css`'s defaults (between
  markers), the editor's fallbacks and the table in `docs/styling.md` come from it
  (`node packages/core/tokens-gen.ts --write`; `tokens.test.ts` holds the files equal to it).
- Colours are `light-dark()` and follow the element's `color-scheme`, which the page sets
  (`light dark` follows the system; none is light). `[data-theme]` and the media-query blocks are
  gone. A "plain light value, then `light-dark()`" fallback does not work for custom properties
  (an unsupported value is not dropped), so the fallback is `light-dark()` alone.
- Seven hues (`--pg-red` … `--pg-purple`) are the base of error, warning, ok, info, accent, the
  keyword, constant, function, parameter, link, inserted, deleted, changed colours and ANSI 1–6;
  setting a hue recolours them, setting a derived token only that one. Dark error is now the red
  hue's, not a separate shade.
- A `light-dark()` custom property stays unresolved, so drawn SVG items and renderer frames read
  a colour through a probe's computed `color` (`tokenAt`, `core/svg.ts`).

**Reference, testing and old names** (layers 6 and 7).
- `element/api.ts` is the documented API as data; `docs/elements.md` and
  `element/custom-elements.json` (shipped as `customElements` in the npm package) are generated
  from it (`node packages/adapters/gen/write.ts --write`). `api.test.ts` holds the names equal to what
  `specs.ts` implements and both files equal to the generation. `checks.docs` covers the element
  and styling documents; the languages' table is `checks.docs-languages`.
- `checks.npm` runs publint and are-the-types-wrong (esm-only) over the built package; the
  element entries got declarations from a second `tsc` pass (`tsconfig.npm-element.json`).
- `paidia/testing` (`packages/testing`): `startTestServer` (the old `tests/server.ts`: header
  modes, request log) and `playground(page)`, a handle that calls the elements' public members
  (`ready`, `run`, `output`, `setCode`, `diagnostics`, events). It reads only the directory it
  serves, so a language's own repository tests with it (docs/guide.md). The e2e harness starts
  its servers from it.
- The old names (`outputs`, `storage="browser"`, `seed(output, items)`, `run(output, args)`)
  work for one release and warn once; `docs/migrating.md` lists them and
  what was removed.
- The editor now keeps italic, bold and underline, and the stylesheet has a rule for each token
  class (bug 9). Bugs 5 to 8 and 10 to 12 of the specification were fixed where the model and the
  elements were rewritten and are not audited one by one; renderer frames are not re-themed when
  `color-scheme` changes.

### D70. The flake: a partition for the inputs, one engine vocabulary, sources without IFD (2026-12-04)
The Nix half of the API overhaul (a project's lock, the engines' arguments, the vendoring
of crates, the Haskell and Koka engines).

- **Two inputs at the root, the rest in a partition.** `flake.nix` has `nixpkgs` and
  `flake-parts`; every other input is in `nix/inputs/flake.nix` with its own `flake.lock`,
  read by the flake-parts partition `full` (`extraInputsFlake`). `packages`, `checks`,
  `devShells`, `apps`, `formatter` and `engines` come from the partition; `lib` and
  `flakeModules` from the root. Why: a project that uses `flakeModules.default` locked every
  input of the languages and the development shell (24 nodes); it now locks two, and a
  language's input moves without touching it (D2). `nix/inputs/flake.lock` began as a copy of
  the former root lock, so no revision moved. `checks.partition-pins` keeps the partition's
  nixpkgs and flake-parts at the root's, and `checks.flake-module` asserts that the root lock
  holds exactly those two nodes. `import-tree` is gone from the root: the lister of `modules/`
  is eight lines. It stays in the partition's inputs only because deduxit follows it.
- **Where a module goes.** A file in `modules/` is evaluated by the root as well as by the
  partition, so it names nixpkgs and flake-parts only (`engine-lib.nix`, `consumer-lib.nix`,
  `ocaml-check.nix`, `playgrounds.nix`, the frame, the element, the npm package). A module
  that names another input or a built-in language is in `modules/languages/` or
  `modules/dev/` (the dev shell, formatter, checks, e2e, the site, the consumer test).
- **One engine shape.** `engines.<id> pkgs { … }` for every built-in language, with `id`,
  `name`, `aliases` (through `lib.renamePackage`), `libraries` (OCaml, OxCaml, Haskell, Agda;
  from a package set where the language has one) and `sources` (the site's own code by name:
  a file or a directory; dune libraries, Koka and Effekt modules named by their paths,
  cabal packages). Extras stay: `extensions`, `fragment`, `fonts`. The old arguments
  (`modules`, Typst's pair-list `aliases`, which is `fontAliases` now) and the
  `lib.mk<Lang>Engine` names are forwarded for one release. `lib.mkEngine` gives `id`,
  `name` and `aliases` to a package that takes no arguments of its own. An engine carries
  `passthru.native` (`compiler`, `flags`, `fileName`) for a site's native check.
- **`renamePackage` links.** The renamed package's files are symlinks into the original and
  a new manifest, so a renamed Haskell engine does not copy its 53 MB. It writes
  `languageId` (the id the language server and the toplevel name) into the manifest, the
  original id kept; `packages/build/site.ts` dereferences when it copies a package into a
  site. Readers of `languageId` are outside this decision.
- **`mkPlaygrounds pkgs { packages; … }`**, `pkgs` first (the old `{ pkgs; packages }`
  form still works), and `flakeModules.default` as one attribute set,
  `paidia.languages.<name> = { engine?; package?; enable?; id?; name?; aliases?; … }`:
  a built-in engine by name, several of one engine, or a package (`custom` is the old name).
  It gives `packages.playgrounds` and `checks.playgrounds`. Languages the flake module does
  not know come from `flake.engines`, an option any module may add to.
- **No import from derivation, except OxCaml's opam solve.** Gleam's compiler already had a
  `Cargo.lock` in the repository; ty's is now `languages/python/ty.Cargo.lock`
  (`checks.python-ty-lock` keeps it equal to the pinned release's), and `cargoLock` vendors
  from those. `checks.all-systems-eval` evaluates every other system's derivation paths and
  leaves out what holds the opam solve. Why: IFD blocks `nix flake check --all-systems` and
  makes evaluation depend on a build.
- **Haskell.** The packages' blobs were built into one pack with the compiler's files, so
  every engine with another package set had a pack of its own. The pack is now two parts: the
  compiler's (`rootfs`, shared) and the packages'. The stanza cutter, which dropped the
  parts of a cabal file the engine cannot build, is `languages/haskell/cabal.ts` on
  `Cabal-syntax` (replacing a shell script): comments are ignored, the cut runs to a fixed
  point, tools the engine lacks are dropped from `build-tool-depends`, and an error names
  the package and the stanza. `fileName ? "Main.hs"` is an argument.
- **Koka.** `onReject = "fail" | "skip"`: a module of `sources` the compiler rejects stops
  the build naming it, or is left out and named in the build log (a module that imports it
  too). The known differences from Koka's own tooling are in `docs/guide.md`.
- **The dev shell.** `up` updates both locks. The shell no longer leaves a `node_modules`
  that is not a link into the store, and clears its own store paths
  (`checks.devshell-node-modules`).
- **What a derivation reads.** Each derivation's sources are a fileset of what it reads, so
  an edit elsewhere rebuilds nothing; for a language package that is held by
  `checks.language-inputs` (D77).
- **Tests of the flake.** `checks.flake-module` (a project that imports the flake module and
  the checks it adds), `flake-module-names`, `flake-module-merge`, `playgrounds-nested`,
  `rename-package`, `module-sources` (sources by file and by directory, on fixtures in
  `tests/module-sources`), `partition-pins`.

### D71. Engines on a remote the site operates (2026-12-04)

An engine (a compiler, an interpreter, a language server) can run on a machine the site
operates, behind the same package protocol as the in-browser engines. For what cannot run in a
browser, or is too big to download, or runs better natively. The author's rule 4 (work through
the plan) holds; the author answered the open questions on 2026-12-04.

**The decision.**

- **The name is `remote`** for the machine: `workers[].remote`, `packages/remote`,
  `packages/protocol/remote.ts`, the error codes `remote-*`, the subprotocol
  `paidia-remote.1`, `services.paidia-remote`, the call option `remote: true`.
  `state.server` keeps its meaning, the language server. Why: nothing in the overhaul's API
  is renamed, and a site's own server stays unambiguous.
- **The page's core opens the connection; the frame does not change.** A second launcher sits
  behind the engine's one seam, so the router, timeouts, restarts and the UI do not know where a
  worker runs. The page's policy gains at most one `connect-src` source.
- **The site decides, not the package.** `index.json` gives a package a mode per package or
  worker (`fallback`, `prefer`, `only`; none means never); a manifest holds at most the hash of
  the program the remote must have, never a URL. Every existing package can run on a remote
  unchanged (hosted: its browser variant under Node, in the kit's world); a worker may bring a
  native program, named by the optional `workers[].remote`, so the protocol stays version 1.
- **Consent is in the call.** Code goes to a remote only through a call that carries
  `remote: true` from a control that names the host, unless the site set `consent: "site"`. No
  connection on load, from a URL or from a stored program; a fallback to a remote waits for the
  next press.
- **The wire is the package protocol.** One WebSocket per worker: a hello, a welcome, then one
  JSON-RPC message per text frame (`docs/protocol.md` §8). Close codes say why it ended. A worker
  on the remote is a process speaking JSON-RPC with LSP framing on stdin and stdout.
- **One jail per connection** (S3): bubblewrap for namespaces, cgroups the supervisor owns for
  limits, a seccomp filter, no network, the engine's closure read-only. gVisor later (S5).
- **Licence.** `packages/remote` is AGPL-3.0-or-later: a network service owes its source to its
  users, which the GPL's duty on distribution does not give. Everything else was
  GPL-3.0-or-later apart from the protocol layer (MIT OR Apache-2.0 throughout since D73's amendment); the wire, `stdioEndpoint()`, the token
  signer and the ready-made workers stay in it, so a client or another remote owes nothing to
  the AGPL. The welcome's `source`
  is the repository URL unless the operator sets another. It stays out of the `paidia` npm
  package (below).
- **Rules.** Five lines in `.claude/rules/sandbox.md` (approved by the author 2026-12-04, the
  `consent: "site"` waiver included): the page's core opens a remote on the reader's action; the
  site names it; the reader consents first; its words are a worker's; its worker has no network.
  AGENTS.md hard rule 5 is not edited.
- **Safety order.** The wire, then the page's consent, then the tested jail, then any engine that
  runs native code. S1 and S2 run only `unsafeProcess`, on loopback, with a secret.
- **Details that bind:** trusted proxies are CIDR ranges (`X-Forwarded-For` is believed only from
  them; the client is the rightmost entry that is not one); a cold start has its own budget
  (`remote.startMs`); `unsafeProcess` listens on loopback only, needs a ticket secret made at
  start and checks `Host`, and the NixOS module can never select it; a jail busy for `busyMs`
  with no frame sent is ended (4507 `time`); admission is one decision per hello, and sockets
  before their hello are capped per address and in all; placement and restart per worker
  (S2); tickets are HMAC-SHA-256 with `aud`, no `alg` field, compared in constant time, and a
  close reason never echoes one; the build is the sha256 of `manifest.json`, and a worker's
  `remote.build` the sha256 of its own entry in `remote.json`.

**Phases.**

| | Lands | State |
|---|---|---|
| S1 | `workers[].remote`; the wire; `stdioEndpoint()`; `worker world`; `packages/remote` with `unsafeProcess`; the kit's `--engines` and `--remote` | done |
| S2 | the page: placement per worker, consent, the error codes, the `remote` attribute, Solid, wire `.2` (D93); not built from the first plan: `connection`, `index.json` and `headers.json` entries, `verifySite` | done 2026-12-05 |
| S3 | the jail, every limit, `nixosModules.default`, `docs/remote.md`, `checks.remote-vm` | done 2026-12-04 |
| S4 | native workers (`worker exec`, `worker lsp`), `templates/native`, `mkLanguage`'s `remote` (D99); Lean 4 is the languages repository's | done 2026-12-07 |
| S5 | resume, warm pools, tickets in the page, gVisor, an OCI image, `verify --online` | not built |

**S1: what was built, and the choices made.**

- **The manifest.** `workers[].remote: { build, startMs? }`; a worker with no variants must have
  it (the validator's rule moved from the `variants` array to the worker). Additive, version 1; an
  older host refuses a worker with no variants, which it cannot run. `schemas/manifest.v1.json`
  and the new `schemas/remote.v1.json` (hello, frames before the worker's, `info`, `remote.json`)
  are regenerated.
- **The wire** is `packages/protocol/remote.ts`: `Hello`, `Queued`, `Welcome` (strict), the close
  codes with a fixed list of reason words, `RemoteSpec`, and the ticket signer. `framing.ts` has
  the LSP framing (`encodeFrame`, `FrameDecoder`) for the supervisor, `stdioEndpoint()` and
  `worker world`. A frame between the hello and the welcome is 4400 `protocol`.
- **`remote.json`.** An engines directory holds `<id>.<build>/`: the package and `remote.json`.
  A hosted worker's command is `paidia worker world {engine} <worker>`; `{engine}` is the
  build's directory, which the supervisor makes absolute. A worker's entry hash is the sha256 of
  its JSON with sorted keys and no whitespace. `assemble` checks the entries of workers that
  declare `remote` against their `remote.build`, and a `build` the file carries against
  `manifest.json`; the supervisor's loader and the kit check both and the directory's name.
  `paidia engines` writes the directory (`packages/build/engines.ts`).
- **`worker world`** picks the first variant whose probes this Node passes and, as a host does,
  the next if one does not start. Nothing runnable: exit status 3, which the supervisor reports
  as 4404 `no-runtime` when it comes before a first message.
- **The supervisor** (`packages/remote`): `serveEngines(options)` (async: it loads and hashes the
  engines) gives `handleUpgrade`, `handle(Request)` for `GET info`, `sessions`, `drain`, `close`.
  `listen()` puts it on a port (its `fallback` answers the requests that are not the remote's);
  `startEngineServer({ engines })` is for tests; `cli.ts` is the same remote as a command of its
  own. It enforces the
  frame sizes (1 MiB up, 4 MiB down), 100 frames a second, the hello's 5 s, ping every 25 s with
  two missed pongs, 10 minutes idle, 30 minutes in all, back-pressure on a slow page, and
  admission: per client 8 hellos and 30 a minute, a queue of 16 for at most 20 s, pre-auth
  sockets 8 per address and 256 in all. Memory, CPU,
  processes, disk, output rate and `busyMs` are the jail's (S3); `unsafeProcess`
  has no accounting. A client with no `Origin` header (not a browser) is let in; the limits and
  the ticket bound it. The rate key is an IPv4 address or an IPv6 /64, or a ticket's `sub`.
  Effective limits are what the engine asks for, held to the operator's caps, or the defaults.
- **`unsafeProcess`** refuses a listen beyond loopback, a peer that is not loopback and a `Host`
  that is not a loopback name; `serveEngines` refuses it without `token.required`; `listen`
  makes the secret, and the command prints it once (`secret <hex>`). (S3 added
  `--sandbox bubblewrap`.)
- **`paidia serve <dir> --engines <dir>…`** (2026-12-04) is the production shape of the
  above: one port, with the upgrade and `GET /info` the remote's and every other request the
  built directory's (D68's `serveDirectory`, through `listen`'s `fallback`); with no
  directory it is the engine server alone. Flags: `--origin` (repeatable), `--listen
  <host:port>` (default `127.0.0.1:<--port>`), `--secret-file`, and `--sandbox`,
  which must be given (`bubblewrap` since S3; `unsafe-process`, whose non-loopback `--listen` is
  refused before anything starts). The command loads
  `packages/remote` by a computed specifier, as `check --engines` does, so the npm build
  neither contains nor type-links the AGPL code; `--help` says so, and `--engines` from the
  npm package fails naming the reason. `packages/remote/cli.ts` stays, for harnesses that
  need a remote without the build package.
- **The kit.** `checkPackage(dir, { remote })`: the remote's `remote.json` against the manifest,
  a bad hello (4400), an unknown build (4404), then checks 3 to 7 with every worker through the
  remote; a remote that closes a worker fails what waits for it at once, naming the close. "No
  requests" is not observable through a remote. A local run of a package with a worker that has
  no browser variant is skipped with a note. `paidia check <dir> --remote <url>
  [--secret-file f]` and `--engines <dir>` set it.
- **Checks.** `echo-remote-conformance`, `ocaml-remote-conformance` (the kit through a loopback
  remote, `lib.checkLanguageRemote`), `remote-sources` (no language name in the remote, the wire,
  the hosted world or the engine writer; the SPDX header on every file of `packages/remote`).
- **Dependencies and the AGPL.** `ws` 8.23.1 (MIT) is a development dependency, so the npm
  package does not depend on it. `packages/remote` is in no npm entry: `tsconfig.npm.json` does
  not list it and `paidia check --engines` loads it by a computed specifier, so a user of
  the npm package gets a clear message and uses `--remote` instead. The AGPL text is the FSF's
  `agpl-3.0.txt`.

**S3: what was built, and the choices made (2026-12-04).**

- **The jail** (`packages/remote/bubblewrap.ts`): `--unshare-all` with `--disable-userns`, no
  capabilities, `--new-session`, `--die-with-parent`; a read-only tmpfs root holding the
  worker's closure and the build's directory, a fresh `/proc` and `/dev`, tmpfs `/work` (64 MiB)
  and `/tmp` (16 MiB) that count against the memory limit; `prlimit` for file size and open
  files. The options go in through `--args FD` (they carry no command, which stays on the real
  command line); `--size` precedes its `--tmpfs`. The seccomp filter is made at build time by
  `jail/seccomp-gen.c` (libseccomp; `clone3` returns ENOSYS so that glibc falls back, `clone`
  with namespace flags EPERM, a socket of any family but `AF_UNIX` EAFNOSUPPORT) and read by
  bubblewrap's `--seccomp`.
- **Cgroups the supervisor owns** (`cgroup.ts`). cgroup v2's no-internal-process rule means a
  cgroup with processes cannot enable a controller for children, so the supervisor moves
  itself into a `supervisor` leaf (systemd's `DelegateSubgroup=`) and gives each jail a
  sibling `jail-<id>` with `memory.max`, `memory.swap.max=0`, `memory.oom.group=1`,
  `pids.max` and `cpu.max`. A jail is ended with `cgroup.kill`; `memory.events` and
  `pids.events` say which limit did it (4507 `memory`, `processes`). At start the supervisor
  removes `jail-*` cgroups a crashed predecessor left. Admission is sized by the memory budget
  (the delegated cgroup's `memory.max` over the default jail's).
- **Limits from outside** (`server.ts`): output rate (1 MiB/s for 5 s, or 32 MiB in one second),
  CPU seconds and `busyMs` (read from the cgroup every `monitorMs`; `busy` ends as `time`), the
  wall clock and idle. A jail's effective limits are the engine's request held to the caps.
- **The module** (`modules/remote.nix`, `modules/_remote/service.nix`):
  `services.paidia-remote` takes `engines` as any list of directories, so a site brings
  language packages from other flakes. `packages.remote` (Node, `ws`, bubblewrap, the filter)
  and `packages.remote-world` (the hosted world without npm packages: a hosted worker's closure
  is Node and that) are all it needs from this flake. The unit sets what bubblewrap tolerates;
  the module's header lists what it does not: `ProtectKernelTunables`, `ProtectProc`,
  `ProcSubset`, `RestrictNamespaces`, `PrivateUsers`, a `SystemCallFilter` that blocks
  namespace or mount calls, `ProtectControlGroups`, `MemoryDenyWriteExecute`,
  `ProtectHostname`; and `RestrictAddressFamilies` must keep `AF_NETLINK`. `DynamicUser` works
  with a delegated subtree. `extraInstances` makes more instances of the unit (a second site,
  or a test of the fence).
- **`checks.remote-vm`** (`modules/dev/remote-vm.nix`, `packages/remote/vm/`): two NixOS
  machines, `kvm` required. It uses the echo fixture and a hostile test package, never a
  language: a language's own check decides that it runs hosted. It starts a jail first (the
  unit's hardening must leave bubblewrap working), runs the conformance kit through nginx,
  refuses 18 probes and 23 system calls, ends each limit, runs a second instance whose filter
  lets sockets through to show the namespace and `IPAddressDeny=` hold alone, and checks that
  no process or cgroup survives a session or a killed supervisor. The test VMs set
  `vm.panic_on_oom=2`, which a jail's memory-cgroup kill trips: the check sets it to 0, and
  `docs/remote.md` tells operators to leave it there.
- **The kernel is shared.** Namespaces, cgroups and seccomp are fences in one kernel; a kernel
  bug is a way out. `docs/remote.md` says so first and tells the operator to use a machine
  that can be wiped. gVisor (S5) puts a second kernel between.
- **`paidia serve --sandbox bubblewrap`** takes `--seccomp`, `--bwrap`, `--cgroup`,
  `--trusted-proxy`, `--public-url` and `--limits-file`; only `unsafe-process` is refused on a
  non-loopback address. `paidia engines --closure <file>` records a jail's store paths.

**Amendment, 2026-12-06: a jail killed while it starts.** `Jail.kill()` wrote `cgroup.kill`
once and waited for the process to exit. The jail's shell joins the cgroup as its first act, so
a session closed during the jail's start (a queued session admitted and closed at once, under load)
could find the cgroup empty, kill nothing, and leave the jail running with no one to end it:
`checks.remote-vm` then failed at "nothing outlives a session" with a `bwrap` left. `kill()` now
also kills the spawned process and runs the cgroup's `remove` (the kill repeated until the cgroup is
empty and gone); a shell that comes late finds no cgroup and exits. No behaviour of a healthy jail
changes. The VM client had a second race: a connection that opened while the client signed its ticket
missed the "open" event, never sent its hello, and the server closed it with `late-hello` while the
command ended with Node's exit 13 (an unsettled top-level await, seen in "every escape is refused").
The client now checks the socket's state, ends the hello on a close, and a command that has nothing
left to wait for exits 1 with a message.

**Research, read 2026-12-04.** bubblewrap's manual (`github.com/containers/bubblewrap`,
`bwrap.xml`, 0.13: `--args`, `--unshare-all`, `--disable-userns`, `--seccomp`, `--size`,
`--remount-ro`, `--die-with-parent`); the kernel's cgroup v2 guide
(`docs.kernel.org/admin-guide/cgroup-v2.html`: no internal processes, delegation,
`memory.oom.group`, `cgroup.kill`, `pids.events`); systemd's resource-control manual
(`freedesktop.org/software/systemd/man/latest/systemd.resource-control.html`: `Delegate=`,
`DelegateSubgroup=`); the NixOS manual's chapter on tests (`nixos.org/manual/nixos/unstable`).

### D72. Two repositories, and the npm package's name (2026-12-04)

The author decided the split. The framework is the repository `paidia-dev/paidia`, the
languages `paidia-dev/languages`, both in the organisation `paidia-dev`. The project's name,
the organisation's and which names follow them are D104's (2026-12-05).

**The npm package** is unscoped (`paidia`, not a scope), with every entry under it
(`paidia/core`, `/element`, `/element/define`, `/highlight`, `/items`, `/solid`, `/headers`, `/serve`, `/build`, `/astro`, `/precompute`, `/exercises`,
`/worker`, `/testing`, `/protocol`; the list is in `packages/build/npm.ts`). There is no shim
for a former name; `docs/migrating.md` has the rows.

**The split (built 2026-12-04).** Two repositories in the organisation `paidia-dev`:

- `paidia`: the framework. Packages, the frame, the element, the Nix library and
  modules, the conformance kit, the templates and test packages, the docs.
- `languages`: every ready-made language package, its Nix module and checks, and the demo
  site. It starts fresh, with one first commit that names the framework commit it was split
  from. A language may also live in its own upstream project.

**The boundary.** The framework holds nothing that names a real language (D1 now holds for the
whole repository).

- **Stays:** `packages/*`, `modules/` (the library, the frame, the element, the npm package,
  the remote) with `modules/templates/` (the two templates' packages) and `modules/dev/`,
  `templates/`, `tests/` (specs of the sandbox, editor, element and host on the echo fixture,
  the test packages and the templates), `tests/consumer`, `schemas/`, `docs/`.
- **Moves to `languages`:** `languages/`, `modules/languages/`, `modules/ocaml-check.nix`,
  `site/`, the specs of each language, the language lists in the docs, the language inputs
  of `nix/inputs/`.

**Choices.**

- **The flake module takes a registry.** `perSystem.paidia.engines` is an attribute set
  of `pkgs: args: package`, empty by default; `paidia.languages.<name>.engine` looks the
  engine up there, and `package` needs no registry. `flake.engines` and the built-in names are
  gone from the framework. Why: the module stays language-neutral, a site picks engines from
  any flake, and the languages' module fills the registry
  (`flakeModules.default` there imports the framework's and sets `paidia.engines`). The
  options of `paidia.languages.<name>` are unchanged, so a site only changes its input.
- **Language decisions stay in this plan.** Numbers are stable and the decisions explain the
  framework's design as much as the packages; each language decision (D22 to D31, D37, D42 to
  D48, D58, D59, D62) and D36 gains a line saying the package lives in `languages`. The
  `languages` repository's `docs/plan.md` points back by number and records the decisions of
  its own from now on. Why: one history of reasons, with no copy to drift.
- **The npm package carries what the languages need.** `paidia/conformance`
  (`packages/conformance/index.ts`) exports the engine, client, router and node-worker
  helpers a language's checks drive; the languages import `paidia/*` as any site
  does, installed through `lib.npmOverrides` and `file:.paidia` (D35); a language's
  workers are built with `lib.npmWorkersOverrides` (D77). Why: no relative path crosses the
  repositories.
- **The languages' tests drive the framework's harness.** `packages.test-harness` (built by
  `tests/pages/build.ts`, `modules/test-harness.nix`) is the harness page and its script; the
  languages' `tests/prepare.ts` copies it beside `packages.playgrounds` and their specs call
  `window.harness` and the framework's servers (`paidia/testing/serve.js`). Why: the
  page and its API change with the framework and one copy is tested there.
- **The framework's own tests use the echo fixture, the templates and the test packages.**
  `e2e` builds `lambda-template` and `lambda-template-rust` (specs `lambda-template.spec.ts`
  and `narrow.spec.ts`), scopes are tested with echo playgrounds (`scope.spec.ts`), and
  `checks.playgrounds`, `flake-module*`, `rename-package`, `all-systems-eval` and
  `partition-pins` use echo and `lambda-template` with a registry of their own.
  `checks.consumer` builds `tests/consumer` on echo and the framework has no site: the site
  check and the site's specs are the languages'. `docs-languages` and `module-sources` moved;
  `remote-license` replaces `remote-sources` (the SPDX headers and the AGPL licence).
- **The input lock is the framework's own.** `nix/inputs/` keeps `nixpkgs`, `flake-parts`,
  `devshell`, `treefmt-nix`, `rust-overlay` and `crane` (the Rust template needs the last
  two); the languages' inputs moved at the same revisions.
- **The logo generator lives here.** `docs/logo/make.py` draws the three marks
  (`paidia.svg`, `paidia-dev.svg` for the organisation, `languages.svg`), their horizontal
  lockups (`<name>-horizontal.svg`, and `-horizontal-dark.svg` for dark backgrounds) and the
  social previews of the three repositories (`paidia`, `languages`, `paidia-dev.github.io`;
  `--all`), with JetBrains Mono from nixpkgs, run as a flake app (`nix run .#logos`);
  `checks.logos` fails when a committed file differs from what it draws. This repository keeps
  the framework's mark and lockups and the organisation's mark.
- **The mark is a brace riding a skateboard** (palette Navy lime: navy, lime, orange), the
  author's choice of 2026-12-04. The three marks share the three colours, each on a tile of its
  own: navy for the framework, lime for the org, orange for the languages; each is one brace.
  Why: reverse image searches found the earlier `{▶}`, and most marks made of one glyph or
  letter, already in use; this one matched nothing close.

**What couples the two.** The `languages` flake input `paidia` (its lock names a
revision of this repository); `flakeModules.default` and its options (`perSystem.paidia`); the
`file:.paidia` link, an `npm install` of this
repository's `packages.npm` (and `packages.npm-workers`, D77); `packages.test-harness`; the exports `lib.*` (`mkLanguage`,
`checkLanguage`, `checkLanguageInputs`, `mkEngine`, `mkPlaygrounds`, `checkSite`, `npmOverrides`,
`npmWorkersOverrides`, `mkNodeModules`, `renamePackage`, `rustRemapFlags`); and `paidia/conformance`, `/testing`, `/worker`, `/protocol`,
`/core`. A change to any of them in this repository needs the lock there moved.

**What that repository must change at its next lock move** (2026-12-06; the rows are in
`docs/migrating.md`): its site no longer imports `paidia/solid/playground.css` (there is no
such export: the element adopts its sheet, and a theme preset is `paidia/themes/<name>.css`);
its two grammar tests import `Highlighter` from `paidia/highlight`, not `paidia/core` (D121);
and `mkLanguage` takes `nodeModules = inputs.paidia.packages.${system}.node-modules` to write
the compiled grammars (D121).

### D73. Licences by part (2026-12-04)

The author delegated the choice ("look up current best practices about the license and just go
with what you think is best", 2026-12-04). Four licences by part, marked the REUSE way.

| Part | Licence |
|---|---|
| `packages/protocol` (types, validators, items, snapshots, Markdown, ANSI, `composeDocument`, the remote wire types and the token signer), `packages/worker` (`serve()`, `stdioEndpoint()`), `schemas/`, `locales/` (the message catalogues, D103; the author, 2026-12-05) | `MIT OR Apache-2.0` |
| `templates/typescript`, `templates/rust`, `templates/native`, `packages/conformance/fixtures/echo` | `0BSD` |
| `packages/remote` | `AGPL-3.0-or-later` |
| the documentation: `README.md`, `CONTRIBUTING.md`, `llms.txt`, `docs/*.md` | `MIT OR Apache-2.0` |
| everything else (core, frame, front ends, build, tests, the logo, the Nix library) | `GPL-3.0-or-later` (until the amendment of 2026-12-05, below: `MIT OR Apache-2.0`) |

**Why.**

- **The protocol layer is permissive.** A language package bundles it into workers and servers
  beside compilers and runtimes under many licences. The GPL would bind each of them to
  GPL-3.0-compatible terms and exclude a GPLv2-only one. MIT keeps that bundling possible;
  Apache-2.0 adds a patent grant for those who want it. The pair is the Rust ecosystem's
  convention. LSP's `vscode-languageserver` is MIT and the MCP SDKs are moving to Apache-2.0,
  so a protocol layer under these terms is what implementers expect.
- **The documentation is permissive** (added the same day, under the same delegation). Its
  snippets go into sites, server configurations (`docs/hosts.md`) and language packages
  (`docs/guide.md`), whatever their licence. `docs/logo/` keeps the default.
- **The templates are made to be copied.** A copy owes nothing, not even a notice: `0BSD`. Not
  CC0: it grants no patent licence, and the FSF advises against it for code. A copy that
  depends on the protocol package takes that package's licence for the dependency (each
  template's README says so).
- **The rest stays GPL, the remote AGPL** (D71). Both may import the permissive layer; the
  reverse never holds.

**What makes the permissive set.** What imports what: the set imports nothing from another
package of this repository (`packages/worker` imports `packages/protocol` only). Biome's
`noRestrictedImports`, with `overrides` in `biome.json`, fails `lint` on any other import. The
set holds no vendored or copied code (every file is written here); anything vendored later
keeps its own licence and says so in `REUSE.toml`.

**How it is marked.**

- **REUSE 3.3.** `LICENSES/` holds the five texts and nothing else (the GPL and AGPL texts are
  the FSF's, the others SPDX's). `REUSE.toml` gives each path its licence and the copyright
  line, for files that cannot carry a header (JSON, data, lock files, the default). Each source
  file of the permissive and the 0BSD sets also has an SPDX header; `checks.reuse` (`reuse
  lint`) and `checks.license-headers` hold both. `remote-license` stays for the remote.
- **The top-level `LICENSE`** stays the GPL text, which GitHub shows; README says which part is
  under which.
- **The npm package stays one package** (a decision against a second package,
  `paidia-protocol`). Why: `paidia` is installed from the store through a
  `file:` link and `packageSourceOverrides`, and every consuming lock holds that one entry. A
  second package would need a second entry in each lock, which cannot name a registry version
  while nothing is published (rule 2 of AGENTS.md), and the compiled core imports the protocol
  by relative path. One package with per-file licences is what npm supports: its `license` is
  `GPL-3.0-or-later AND (MIT OR Apache-2.0)`, `LICENSES/` is inside, the compiled files keep
  their SPDX headers, and `paidia/protocol` and `paidia/worker` are the
  permissive subpaths. Splitting later is a build step and a new name; the exports stay.
- **Manifests.** The templates' `source.json` says `0BSD AND (MIT OR Apache-2.0)` (the
  TypeScript one bundles the worker library) and `0BSD AND MIT` (the Rust one, with its crates'
  notices, D19); the echo fixture says `0BSD`.
- **Added by D87 (2026-12-05).** The framework wrappers (`packages/adapters/react`, `preact`) and
  the printed element types (`packages/element/generated`) are MIT OR Apache-2.0; they import the
  elements by package name only.
- **Added 2026-12-05 (the author).** The editor data printed from the element description
  (`packages/element/custom-elements.json`, `html-custom-data.json`, `web-types.json`) is
  MIT OR Apache-2.0, like the element types printed from it; `REUSE.toml` lists the paths.
- **Added by D88 (2026-12-05).** The loader (`packages/element/loader.ts`,
  `paidia/loader`) is MIT OR Apache-2.0; it imports nothing of the framework.

- **Amended 2026-12-05 (the author): the framework is MIT OR Apache-2.0.** Every
  GPL-3.0-or-later part (core, frame, front ends, elements, build tools, the Nix library, tests,
  the logos) is `MIT OR Apache-2.0`, which replaces the GPL default and the planned GPLv3
  section 7 permission for pages. `packages/remote` stays `AGPL-3.0-or-later` (and
  `@paidia/remote` out of the `paidia` package); the templates and the echo fixture stay `0BSD`;
  the theme palettes keep their MIT notice. Why: it is the licence of comparable front-end and
  web-component libraries (Lit, Web Awesome, CodeMirror, Solid, Astro, Vite, Sandpack,
  LiveCodes); a standard SPDX expression that scanners and company policies accept, with no
  custom exception to explain. Checked the same day: every commit is the author's, the runtime
  dependencies in `package-lock.json` are 73 MIT and 1 ISC, no file is vendored, and nothing is
  published. Consequences: `REUSE.toml`'s default is the dual licence and its permissive
  overrides are gone; `LICENSES/GPL-3.0-or-later.txt` is removed; the root `LICENSE` (the GPL
  text) is replaced by `LICENSE-MIT` and `LICENSE-APACHE`, the layout GitHub's licence detection
  lists as both licences (Rust's convention) and `reuse lint` takes as ordinary files covered by
  `REUSE.toml`, the texts staying in `LICENSES/`; the `paidia` package's `license` is
  `MIT OR Apache-2.0`; `checks.license-headers` fails any GPL header or GPL `license` value
  outside `packages/remote`. The import boundaries stay for architecture (protocol and worker
  stand alone, D77; wrappers import the elements by package name, D87), not for licence.
  New dependencies of the permissive code are permissive (AGENTS.md rule 7); the remote may take
  GPL-compatible ones. The earlier records above (D77, D87, D88, D103) describe the licences as
  they were then.

**Contributions.** Inbound is outbound per directory: a contribution is under the licence of
the part it changes, with a Developer Certificate of Origin (`Signed-off-by`), in
`CONTRIBUTING.md`. No contributor agreement.

### D74. A built directory references no store path (2026-12-04)

A built directory is static web files. One that names a store path drags that path's whole
closure into whatever copies or substitutes it (a binary cache, a site build): 3.3 GiB of
toolchains and `node_modules` for a 352 MiB directory.

- **Where the paths came from.** Vite's (Rolldown's) unminified bundles carry a comment per
  module with its path, and a linked `node_modules` resolves to its store path; rustc writes
  the path of each source file into a binary for panic messages (the toolchain's, the vendored
  crates').
- **Fixed at the source, never by rewriting the output** (blobs are named by their hash).
  Bundles: `resolve: { preserveSymlinks: true }` in each Vite build, so a module's path stays
  under `node_modules`. Rust: `--remap-path-prefix` for the toolchain and the vendor directory,
  from `lib.rustRemapFlags { toolchain, cargoVendorDir }` in `CARGO_BUILD_RUSTFLAGS`, so the
  dependencies and the crate are built with the same flags.
- **Enforced** by `allowedReferences = [ ]` on `npmTask` (the frame, the element, the npm
  package, the test harness), `lib.mkLanguage`, `lib.mkPlaygrounds`, `lib.renamePackage` (which
  copies instead of linking), and on the Rust template's outputs. A regression fails the
  build. `lib.mkRemoteEngines` is exempt: an engine's hosted workers run from the store.
- **Rule for a language's build.** A Vite build sets `resolve.preserveSymlinks`; a Rust build
  sets `CARGO_BUILD_RUSTFLAGS` from `lib.rustRemapFlags`; a derivation that makes a package
  directory sets `allowedReferences = [ ]`. `docs/guide.md` §5 says so.
- **Its derivation is stable too (D77).** A package built from the same inputs keeps its
  derivation, so its cache entry (`languages` L7) survives a framework change to anything but the
  protocol layer.

### D75. A mode for hosts that send no headers (2026-12-04)

Reported by a static site on GitHub Pages. It ran `verify` as for Cloudflare, then deleted
`_headers` by hand: the host cannot send headers, and the mode that said so did not exist.

- **The mode.** `none` joins the host names (`HOSTS` in `packages/headers`: cloudflare, netlify,
  nginx, caddy, none), the word the test server already used for "no headers" (D68). The
  Astro integration's `host: "none"` writes no header file; `paidia verify --host none`,
  `lib.checkSite { host = "none"; }` and `paidia.host = "none"` check the site for it.
  `paidia headers --for none` is an error: there is nothing to render.
- **What `verify` checks for `none`.** No `_headers`, and no rendered file. Each page that holds
  a playground has its policy as a `<meta http-equiv="Content-Security-Policy">` that is the
  first element of its `<head>` (a `<meta charset>` may precede it), and the policy lists none
  of `frame-ancestors`, `report-uri`, `report-to`, `sandbox`, which a meta policy ignores. The
  page-source check (`frame-src`, `connect-src`) applies as for every host.
- **A check for every host:** each frame document has its own meta policy first in its head,
  with `default-src 'none'` and no network source. It does not depend on headers, and it is
  what keeps a frame without network when none are sent.
- **`frame-ancestors` and `sandbox`.** A meta policy cannot carry them, so with no headers they
  are lost, and `verify` fails a page that claims them in a meta policy. The sandbox still
  holds: the `sandbox` attribute of the iframe puts the frame on an opaque origin, and its meta
  policy (D6, O3) leaves it no network. Another site that frames a frame page directly (without
  the attribute) runs code in it under the site's origin, with no network, able to reach only
  that origin's storage (`browserStorage()`, IndexedDB); the frame answers only a message whose
  `event.source` is its parent. Accepted for such hosts, and stated in `docs/hosts.md`.
- **Why:** one name and one verification for a host the sandbox design already allowed (D6),
  in place of a site deleting a file after the check.

### D76. A native default look, and every part of it restylable (2026-12-04)

Asked for by the author: the playground's input and output look modern, minimal, unopinionated
and slick by default, and a site can restyle all of it. The look and the hooks are in
`packages/solid/playground.css`, `packages/core/tokens.ts`, `packages/core/editor.ts` and
`packages/core/styles.ts`; `docs/styling.md` is the reader's account.

- **Native on any page.** `--pg-font` is the page's font, `--pg-fg` its text colour. The frame
  is transparent: a surface of its own would be wrong on at least one of a white, a tinted and a
  dark page, while a page's own background always fits it. Lines, tints and muted text are
  `color-mix(in oklab, currentColor N%, transparent)` (border 16%, code background 4%, muted
  70%), so they follow the page without configuration. Only what must be opaque has a surface
  (`--pg-surface`: tooltips). A mix of a faded colour fades with it (a tint on an element whose
  colour is already a mix is weaker): the editor's current line number is in full colour for
  that reason.
- **Calm syntax colours.** Seven hues at OKLCH lightness 0.49 (light) and 0.78 (dark), chroma
  0.115 and 0.095, less saturated than the GitHub palette it replaces. Each is at least 4.5:1
  against the worst code background (a cream page with the 4% tint, a dark page with it) in both
  schemes; the ANSI 16 follow, plain and bright, and the greys, with the same check. Keywords are
  purple, strings green, constants orange, functions blue, types cyan, parameters yellow;
  `--pg-red` now means errors and deletions only. A page that sets no `color-scheme` on a dark
  page gets the light scheme's syntax colours; the chrome and Run still read. Why not derive
  the lightness from the text colour with relative colour syntax: it would make the scheme
  unnecessary, but the brief and D11 keep `light-dark()`, and the hues stay explicit values.
- **Minimal chrome.** One hairline (`--pg-border-width`), one radius (`--pg-radius`, 8px; the
  inner, control and small radii are derived), no shadow, no gradient. Buttons are quiet text;
  Run is the one filled button, on `--pg-accent` with `--pg-accent-fg`, a pair that reads on its
  own whatever the page. Tabs are text with a 2px underline over the hairline below. Output is in
  the code font. Focus is a 2px ring in a mix of the accent and the text colour. A hover
  transition (120ms) exists only without `prefers-reduced-motion`.
- **One scale, one edge.** `--pg-space-1`..`-6` (4 to 32px); `--pg-pad` (16px) is the left
  edge of the toolbar's label, the line numbers and the output text, and the right edge mirrors
  it. Line height 1.5. Coarse pointers: 44px controls and 16px code, as D34.
- **Tokens.** Every value of the look is a token, the editor's and tooltips' included
  (`--pg-editor-*`, `--pg-line-height`, `--pg-font-size-code`, `--pg-tooltip-*`, which were
  outside the table). `Token.from` generalises `hue`: a token that is another by default. Every
  existing name still works; new: `surface`, `hover`, `gutter`, `focus`, `selection`, `pad`,
  `space-1..6`, `border-width`, `radius-inner`, `radius-control`, `radius-small`,
  `control-height`, `font-size-ui`, `font-size-code`, `line-height`, `editor-*`, `tooltip-*`.
  `font`'s default is `inherit` (no `--pgd-font`-style value can hold a CSS-wide keyword, so the
  rule reads it through the root, and only items get the code font).
- **Parts.** Every structural element has a `part` (listed per element in `api.ts`, which
  generates `docs/elements.md` and the manifest's `cssParts` and `cssProperties`; a test holds
  the documented names equal to the markup's). `root` is the outer container of all three
  elements. The editor's insides (`editor-view`, `-scroller`, `-content`, `-gutters`,
  `-line-numbers`, `-tooltip`, `prelude-toggle`) are set by CodeMirror's attribute facets where
  they exist and by a small `MutationObserver` where not, and the editor's host exports them with
  `exportparts`, so `::part()` reaches them from the page (one level suffices: the host sits in
  the element's own root). Item kinds are `item-<kind>`; `item` is each item's container.
- **A layer.** The default sheet is wrapped in `@layer paidia`, so a page's unlayered
  rule wins without specificity. CodeMirror's base theme is not in a layer and cannot be put in
  one, so the editor rules that must beat it are unlayered at its own specificity
  (`.cm-editor .cm-x`), ordered after it; a page's added sheet comes later still.
  **Containment is outside the layer.** Static code (Solid's `pre.pg-static`, the copy a build
  writes beside `<paidia-playground>`) and items sit in the page's own DOM, and an unlayered rule of
  the page beats a layer whatever its specificity: a reset's `pre { white-space: pre }` made the
  code push a 320px page sideways. `.pg` (`min-width: 0`, `max-width: 100%`, `overflow: clip`),
  `.pg-static` and `.pg-item` (`min-width: 0`, `max-width: 100%`, `overflow-x: auto`; not the
  graph, which may be wider than its box) are therefore repeated unlayered at the end of
  `playground.css`, with one class each: nothing of the page loses to them by layer, a reset's
  element selector (`pre`, `div`) loses to them, and a page's own class rule wins when it comes
  later (the item rule's `:not()` sits in `:where()` to weigh one class). Chosen over
  `!important` (the page could not undo it on purpose) and over setting them from script
  (the code is shown with scripts off). Only what keeps the page from scrolling sideways is
  there; `white-space`, colour and spacing stay layered. `tests/narrow.spec.ts` loads a reset page
  at 320px, with scripts on and off, for the element and for Solid.
- **A whole stylesheet.** `addStyleSheet(sheet: CSSStyleSheet | string): () => void` and
  `setDefaultStyles(on: boolean)`, in `packages/core/styles.ts`, exported by
  `paidia/element`, `/solid` and `/core`; the `unstyled` attribute (and property) on each
  element. Every shadow root (an element's, and the editor's nested one) adopts, in order, what
  function needs (`required`: `:host { display: block }` and `.pg-sr`, cut from the marked block
  of `playground.css` and the editor's own), the default look unless dropped, then the page's
  sheets. A sheet added later reaches roots that exist. The registry lives under
  `Symbol.for("paidia.styles")`, so two copies of the library share it; roots are held
  by `WeakRef`. CodeMirror's own sheet, which it prepends, is left alone. Why constructed sheets:
  no `<style>` element and no `style` attribute, so D6's policy holds. Solid's rest renders in
  the light DOM, where the page's own CSS (and the layer) applies; the editor's root gets the
  same registry. A page without a bundler imports `addStyleSheet`, `setDefaultStyles` and
  `configure` from `define.js` (a static method on the class was the other option: these are not
  about one element and Solid has them too). A browser test puts a second copy of the module (the
  harness bundle's) on a page that loads the built elements, and the added sheet reaches them in
  Chromium, Firefox and WebKit: the registry is shared, so a failure on a site is a different
  version of the module on one side (before the symbol key) or a sheet added before the
  element's root exists, which `addStyleSheet` also handles.
- **Contrast.** Every default text colour is at least 4.5:1 on the default editor ground (the
  code background's 4% tint) and, for syntax, muted text and line numbers, on the current line's
  tint too: on a white page with `#111` text, a cream one, and two dark ones. Muted text and the
  placeholder went from 62% to 70% of the text colour, line numbers from 50% to 66%, comments
  from 60% to 66% (50% gave 3.5:1 on white). `tokens.test.ts` computes the ratios from
  `tokens.ts`, compositing a `color-mix` of `currentColor` over the ground. A hue that passes on
  the plain ground was not enough: the cream page needs 65% on the current line.
- **Width.** No default rule depends on the viewport; only `(pointer: coarse)` is queried. A rule
  that depends on width must be a container query on the playground's own root, never a
  viewport media query. The default does not set `container-type` (inline-size containment makes
  an auto-sized flex or grid item collapse); a page sets it on the element, and a container
  query then reaches `::part()` rules (`tests/styles.spec.ts`).
- **Not changed:** class names, the markup's structure, language packages (the built `lua`
  package is byte-identical with and without this change, and since D77 its derivation is too),
  the security baseline.

### D77. A language package depends on the protocol layer and nothing else (2026-12-04)

Every language package's derivation changed with any file under `packages/`, a stylesheet
included, although the built package was byte-identical (checked for `lua`). Each framework
bump then rebuilt every language's workers and pushed all of them to the binary cache again
(D70, D74; `languages` L6, L7). Two things carried the framework into a language's derivation.

- **The workers' npm package.** A language's `-workers` derivation runs in a `node_modules`
  that installs the whole `paidia` package, though workers import only
  `paidia/worker` and `/protocol`. `packages.npm-workers` is the same package name
  with `protocol/` and `worker/` only: `tsc -p tsconfig.npm-workers.json` over those two
  directories, finished by `packages/build/npm-workers.ts` (its own `package.json`,
  MIT OR Apache-2.0, its two licence texts). Its JavaScript is the full package's, byte for
  byte; its declaration files list the same members in another order (the type checker's order
  depends on the files in the program), which no language's output carries. Its
  `package.json` says `sideEffects: false`, as the full one does for these files: without it
  the bundler keeps unused modules and a language's bundle grows. `lib.npmWorkersOverrides pkgs`
  is `lib.npmOverrides` for it. A project builds two `node_modules` from one lock: the whole
  package for its checks, tests, site and dev shell, the workers' for the builds that make part
  of a package (the languages' `npmTask` takes `full = true` for the first). The lock is not
  edited: it names the whole package, and the install reads the replacement's files only.
  Chosen over a parameter of `packages.npm`: the two have different sources, scripts and
  manifests, so they share nothing but a name. Why not the second one only: the conformance
  kit, `playgrounds` and the site need the rest.
- **The builder's sources.** `lib.mkLanguage` ran `assemble.ts` from a copy of `packages/core`,
  `build`, `protocol`, the frame's world and the conformance kit, which the builder does not
  import. The copy is now `importClosure [ assemble.ts ]` (`modules/language-lib.nix`): the
  files reached through relative imports, read from the sources at evaluation, so the list is
  the imports and cannot rot (the builder reaches `packages/build/assemble.ts` and the 15 files
  of `packages/protocol`). A comment that quotes an import counts as one: the closure errs
  wide. Bare specifiers are not followed; the builder imports no npm package. The kit's own
  copy (`checkLanguage`, a check, not a package) is unchanged.
- **Held by a check.** `lib.checkLanguageInputs pkgs [ package… ]` reads the derivation files
  of the packages and everything they name, down to the source trees copied at evaluation,
  and fails if a copy of this repository among them holds a file under `packages/` other than
  `protocol/`, `worker/`, `build/assemble.ts` and `build/npm-workers.ts`. Nothing is built.
  `checks.language-inputs` runs it on the echo fixture, both templates and `packages.npm-workers`;
  the `languages` repository runs it on every package it builds. A tree is a copy of this
  repository when it holds `packages/protocol/index.ts`.
- **What still moves a language.** The protocol layer, `packages/worker`, the builder,
  `package.json`, `package-lock.json` and `tsconfig.json` (the compiler and the node modules
  come from the lock: a dependency update rebuilds the workers' package and with it every
  language's workers; narrowing the lock needs a `node_modules` of `typescript` and
  `@types/node` alone, which is open) and the licence texts in the workers' package.
- **Verified** with throwaway changes to `packages/solid/playground.css`, every file in
  `packages/element` and `packages/core/index.ts`: of the 88 packages of the `languages` flake
  only `playgrounds`, `site`, `test-harness` and the whole `node-modules` change derivation;
  every language package keeps its derivation path. `lua`, `lambda-template` and
  `lambda-template-rust` are byte-identical (`diff -r`) with and without D77.

### D78. The next API: one model, elements everywhere, published (2026-12-05)

The next version keeps every current name and adds to the API. This decision records the
whole design; each work package (WP) records its own part as D(78 + n), and a later record
refines this one. The author decides the open calls at the end.

**Layers.** A headless model; three elements with Solid 2 inside; generated wrappers for other
frameworks; scoped protocol packages. The model imports no CodeMirror and no DOM; the editor,
Lezer and Solid stay in the elements' chunks, so a site never holds two copies of
`@codemirror/state`.

| Package | Holds | Licence | Depends on |
|---|---|---|---|
| `@paidia/protocol` | `packages/protocol`: manifest, JSON-RPC, `playground/*`, items, snapshots, `composeDocument`, `parseFence`, `resolveMarkers`, `itemsToHtml`, `Messages` | MIT OR Apache-2.0 | nothing |
| `@paidia/worker` | `packages/worker` | MIT OR Apache-2.0 | protocol |
| `paidia` | the model, elements, view, wrappers, pipelines, static view, themes, locales, build tools, the `paidia` command, `cdn/` | MIT OR Apache-2.0 (D73, amended) | protocol |
| `@paidia/remote` | `packages/remote` | AGPL-3.0-or-later | protocol, `ws` |

Why: a language package needs only the protocol layer (D77), and a scoped package says so.
`paidia/protocol` and `/worker` stay as re-exports of the two scoped packages through
the release candidates. Adapter files take the `GPL-3.0-or-later` header until the author
decides their licence (call 1; settled by D73's amendment).

**Elements and wrappers.** `packages/element/api.ts` is the one description. It already prints
`docs/elements.md` and `custom-elements.json`; the same generator prints each wrapper (React,
Preact, Vue, Svelte, Angular), the JSX and framework types, `html-custom-data.json` and
`web-types.json`. The output is checked in and compared by `check`. Hand-written parts: a
hook of about 40 lines per framework. Why: one source cannot drift from five wrappers.

**The reactive contract.** `subscribe(listener)` keeps today's meaning: a stable function,
called with no argument after each change. New: `getSnapshot()` (immutable; the same object
until something changes), `snapshot` (a getter for it), `select(pick)` (a part kept identical
while it does not change), notifications batched to one a microtask. `run()` returns a `Run`:
awaitable as today, an async iterable of item updates, with `cancel()`. This fits
`useSyncExternalStore`, Vue's `shallowRef`, Svelte's `createSubscriber`, Solid signals and
Angular signals in a few lines each. `paidia/svelte` also exports
`playgroundStore(pg)`, a Svelte `Readable`. No `onChange`: one method, one meaning. Why not
change `subscribe`: no break for the sites and the languages repository.

**Lifecycle.** `phase` is `static`, `mounted`, `active`, `running` or `ended`; `load` is
`visible` (default), `idle`, `click` or `eager`. Loading mounts a view; it never starts an
engine.

**Protocol additions and negotiation.** All are additions within version 1; `manifest`
stays `1`. Each side lists its `features` inside `experimental.playground`; a host sends nothing
the worker did not name, and a worker asks nothing the host did not name. `docs/protocol.md`
holds one table of all additions: shape, negotiated by, what an old host does, what an old
package does.

| Addition | Name |
|---|---|
| output options | `OutputDecl.options`, `produce.options` |
| follow the cursor | `OutputDecl.follow: "cursor"` |
| stepping | request `playground/step`; worker feature `steps` |
| progress | notification `playground/fileProgress` (worker to host; host feature `fileProgress`); `playground/viewRange` (host to worker; worker feature `viewRange`) |
| tags and detail | `tags` on items; request `playground/inspect`; worker feature `inspect` |
| input up front | `OutputDecl.takes`, `produce.stdin`, `produce.argv` |
| interactive input | request `playground/input` (worker to host); host feature `input`; manifest `variants[].features: ["input"]` |
| sessions | `OutputDecl.session`, `produce.session`, `reset { session? }`, `release { sessions? }` |
| files | `produce.files`; worker feature `files` |
| project, translations | manifest `project`, `l10n` |
| snapshots | worker feature `snapshots`; the world's `saveSnapshot(buffer)` and `snapshot` |
| the page's language | LSP's own `initialize.locale` |
| compiled grammar | manifest `grammar.compiled` (D121); an older host ignores it and translates the grammar |

A hidden suffix (text after the code, before hidden tests) is a part of `composeDocument`, with
no message. `tags` are UTF-16 offsets of an item's `text`: nested or apart, at most 5000, an
`id` required. `playground/inspect` is cancellable with a five-second limit; its Markdown goes
through the sanitiser. A structured goals kind waits for a language that produces tagged goals.
`---cut-start---` spans are not built. A new addition that cannot be optional is version 2.

**Frame forms.** The frame is `sandbox="allow-scripts"` in both forms, and refuses to run
unless `self.origin` is `"null"`. `frames: "auto"` uses the URL frame when the elements' files
come from the page's own origin. Otherwise it makes an inline `srcdoc` frame (its document is a
string in `embed.js`, covered by that script's `integrity`; its own `<meta>` policy is the one
in `packages/headers`) and waits 2 s for the frame's `hello`. No hello: the frame is removed
and `PlaygroundError` code `frame-policy` names the two fixes (copy the frame files and add
`frame-src`, or relax `script-src` and `default-src`) and prints `paidia headers --cdn`.
Why detect: a policy of `default-src 'self'` restricts scripts through the fallback, so an
inline frame cannot be assumed. The escape tests (origin, cookies, storage, network, `parent`,
`top`) run for each form in three browsers, plus: `about:srcdoc` is not blocked by `frame-src`,
a worker in an inline frame cannot fetch, a served frame URL opened directly does nothing.

**Configuration sources.** `upgrade()` and `data-upgrade` read the `<pre><code>` text, its
`language-x` class and these `data-pg-*` attributes only: `id`, `depends-on`, `markers` (lines
and plain text), `argv`, `title`, `label`, `tabs`; never `src`, `integrity`, `remote`, `base`,
`scope`, `storage`, `storage-key`, `share`, `load`. Why: Markdown on a page can hold untrusted
authors. A `/regex/` marker is ignored on an upgraded `<pre>` and in any string from a share
link, storage or `data-pg-*`; elsewhere it is the page author's, at most 200 characters on at
most 1 MiB of text (a synchronous regex cannot be time-limited in a page). `<link
rel="paidia">` is read once at load, from `document.head`, with `integrity` required.
`src` is read from the element's own attribute written by the site, never from a share link, a
fragment or `data-pg-*`; the fetch is under the page's CSP, 1 MiB at most, and fetching text
is not running.

**The remote.** A page, an element or a manifest never names a remote. `remote="off"`
or `remote="<name>"`, a key of `configure({ remotes })`; a URL is the error state
`remote-unknown`; `configure({ remote })` is the short form (name `default`). The consent value
is `consent: "site"`; `"ask"` is the default. The page's core opens a remote after `activate()`
or `run()` on the reader's action. Wire `paidia-remote.2` is offered beside `.1`;
`hello.limits` each `max(floor, min(page, engine, cap))`; a floor above its cap fails at start;
`welcome.limits` echoes what applies. `maintenance = true` or `paidia remote drain` refuses
new hellos with 4503 and `retry=<s>`; the control socket is a Unix socket in the service's
runtime directory, mode 0600, owned by the service user. Step engines: `command` is a list,
never a shell line; `{entry}` is the only substitution and comes from the engine's
configuration; the reader's `argv` goes only to a step that declares `argv: true`, never to a
build step; `problems` names a built-in matcher (`gcc`, `rustc`, `ghc`), no custom patterns
(a reader's program output is hostile input), reading at most 64 KiB and 4 KiB a line.

**Static view.** `itemsToHtml` renders only text, ANSI (classes, no `style` attribute),
code, table, diagnostics, verdicts and tree, as escaped text built with the DOM or escaped
strings, never `innerHTML` of item data. `text/html`, SVG, graph and custom kinds need a
renderer frame (D13); the static view shows nothing or a text alternative. An element never
changes the page's nodes except `upgrade()`'s wrap.

**Styling.** D76 stays: tokens, parts, states, `addStyleSheet`, `setDefaultStyles`,
`unstyled`. Layers: `paidia.static` (the static view), `paidia` (the
elements), `paidia.themes` (presets); a site's unlayered CSS wins over all three. A
preset sets `--pgd-*` and never `--pg-*`; the elements read `var(--pg-x, var(--pgd-x,
built-in))`, so a page's token wins over a theme, and a theme over the built-in look.
`paidia theme` and the builder refuse a value that is not a colour, length, number or
font-family name. Presets are generated from `tokens.ts`; a test asserts that every token has
a value in every preset and that text reaches 4.5:1. Twelve presets first; `themes/all.css`
scopes them under `[data-pg-theme="<name>"]` for a page that switches.

**Translation.** `Messages` is a typed flat record of about 80 keys with `{name}`
placeholders; plurals are `key_one` and `key_other` chosen by `Intl.PluralRules`; numbers go
through `Intl.NumberFormat`; there is no parser. The language is the element's own `lang`, else
an ancestor's across shadow roots, else the watched `<html lang>`, else `en`; never
`navigator.language`. `registerLocale`, `el.messages`, the manifest `l10n` and LSP
`initialize.locale` carry it; catalogues load from `messages/<locale>.js` in the built
directory (listed in `index.json`) or `paidia/locales/*` for bundlers. A
right-to-left test catalogue is in the tests, unpublished. `Intl.DurationFormat` only behind a
feature test, with a seconds fallback. A catalogue ships only after a review (D103 as
amended: an independent agent's check).

**Exports.** Every current subpath stays. Added: `.` (the model; `./core` stays an alias
for good), `./loader`, `./static` (`renderStatic`, `itemsToHtml`: pure, no DOM), `./i18n`,
`./locales/*`, `./themes/*.css`, `./styles/static.css`, `./react`, `./react/server` (a
`react-server` condition), `./preact`, `./vue`, `./svelte` (source), `./angular`, `./remark`,
`./rehype`, `./markdown-it`, `./vite`, `./embed`, `./embed-client`, `./custom-elements.json`,
`./html-custom-data.json`, `./web-types.json`. The breaks: the scoped protocol and worker
packages (shim) and the `outputs` attribute (shim, D69). The elements' built files exist once:
`cdn/element/*` is the package's chunk directory and the exports point into it.

**Migration.** `docs/migrating.md` has a table of `sed` lines; there is no `paidia
migrate` command. Why: the only consumers are the languages repository and one site.

**The framed embed.** `embed.html` is written into every built directory;
`embed(selector, { host, language, code })` puts the code in the URL fragment, which no server
sees. The rules: `embed.html` ignores any remote and runs local variants only (a framing page
could otherwise make a click send code to the operator's remote); it runs nothing until its
reader acts or the parent calls `run()`. The inner page accepts messages only from
`window.parent`; the outer client only from its iframe's `contentWindow`, and after the first
message only from that origin. Messages carry an id and a `type` from a closed set (`ready`,
`run`, `setCode`, `getCode`, `event`, `result`, `error`), strictly validated both ways; calls
time out after 10 s; no `eval`, `Function` or dynamic import from a message. `paidia
headers` gains `--embed-ancestors <origins>` (`frame-ancestors` for `embed.html`); under host
mode `none` a `<meta>` cannot restrict framing, so a host that wants that needs headers. The
outer iframe has no `sandbox` attribute (it is a cross-origin page holding the real frame);
the bundle check for `allow-same-origin` must pass on `embed-client.js`.

**The session.** The model's `LspSession` owns the language-server document; the editor
is a client of it; `@codemirror/lsp-client` goes. Built beside the client behind a flag; the
editor's browser tests and the kit's LSP checks run against both; the client is deleted only
when they pass on the session in three browsers and the languages' own checks pass.
`core/lsp-session.ts` imports no CodeMirror and no DOM. Budget 45 kB; above 60 kB, stop and
report. Model methods are flat (no `query` namespace); `hover` and `inlayHints` keep their
names.

**Input.** `ctx.input()` always exists in `serve()` and answers from `stdin` where the
host or variant lacks input. The frame accepts `playground/input` only while a produce runs,
with that produce's request id; one pending request per produce; answers at most 64 KiB; the
step timer (D57) pauses while pending, the wall watchdog (D50) does not; ten minutes ends the
run; Stop answers `RequestCancelled`. Focus moves to the input only when the reader started
the run from this playground.

**Snapshot seam.** `saveSnapshot` is accepted only before the frame has passed that
worker its first `produce` or `action`; at most 256 MiB per frame; the bytes never go to the
page; behind `configure({ experimental: { snapshots: true } })`; the last wave.

**Release and tooling.** Two version trains: `paidia` and
`@paidia/remote` share a number (they share the wire); `@paidia/protocol`
and `/worker` share another whose major is the protocol's version. The first is `1.0.0-rc.N`
under the `next` tag; the author decides `1.0.0`. Publishing stays the author's act.
`checks.npm` gains `publint` and `attw`; `checks.api-diff` compares `custom-elements.json`, the
exports and the token list with the last release's. Each change adds `changes/<slug>.md`
(`changes/README.md`); the release folds them into `CHANGES.md` and the release text. Angular
directives are not generated. The hash chain of the CDN's chunks (each loaded as a
`<script type="module" integrity>` before `import()`) is tested by `checks.embed` in three
browsers; import-map `integrity` is not used yet.

**Rules.** Another framework's code lives only in `packages/adapters/<name>`, with a
Biome `noRestrictedImports` rule per adapter (its framework, `paidia/loader`,
generated types; nothing else); React is allowed there, and nowhere else. The rules for
TypeScript, the protocol, containment and writing changed with this record.

**Work packages.** WP n records D(78 + n). Old names keep working until the last wave. Each
package adds its own size-budget rows. Waves run in order; a wave's packages run in parallel.

| Wave | WP, decision | Does |
|---|---|---|
| 0 | WP0, D78 | this record, the rules, `changes/`, the migration skeleton |
| 1 | WP1, D79 | model state: `snapshot`, `select`, `Run`, `load` modes |
| 1 | WP2, D80 | static view: wrap, `attach`, `upgrade()`, `data-upgrade`, the attribute allowlist |
| 1 | WP3, D81 | toolbar split per item; `Messages` and `core/i18n.ts` |
| 1 | WP4, D82 | npm packaging: the four tarballs, `cdn/`, shims, `checks.npm`, the release workflow |
| 1 | WP5, D83 | themes: presets, `paidia theme`, the builder, `core/contrast.ts` |
| 2 | WP6, D84 | negotiation and the first additions: `features`, `takes`, `options`, `follow`, `project`, `l10n` |
| 2 | WP7, D85 | `LspSession` and its staging |
| 2 | WP8, D86 | Markdown and server rendering: `fence.ts`, `itemsToHtml`, `./static`, the pipelines |
| 2 | WP9, D87 | generators, React, Preact |
| 2 | WP10, D88 | CDN and embed: chunk hashes, the inline frame, `headers --cdn` |
| 3 | WP11, D89 | Vue, Svelte, Angular |
| 3 | WP12, D90 | markers, diff, bands, compare |
| 3 | WP13, D91 | input up front, download, copy |
| 3 | WP14, D92 | cells that build on earlier cells |
| 3 | WP15, D93 | the remote's page side: `remotes`, consent, wire `.2`, drain |
| 3 | WP16, D94 | format, rename and the other requests over the session; degradations |
| 4 | WP17, D95 | follow, options, stepping, progress, tags, `inspect` |
| 4 | WP18, D96 | notes at build time; `files` and the hidden suffix |
| 4 | WP19, D97 | interactive input |
| 4 | WP20, D98 | sessions kept between runs |
| 4 | WP21, D99 | step engines for the remote |
| 5 | WP22, D100 | the snapshot seam |
| 5 | WP23, D101 | the framed embed |
| 5 | WP24, D102 | release: the docs sweep, `api-diff` baseline, `1.0.0-rc.1`, the languages' lock |

The languages repository follows in steps of its own: its imports move to the scoped packages
after WP4 (one `sed`; nothing else is required of an existing language), `lib.mkLanguageNpm`
after WP10, then `takes`, input, sessions and the Rocq mappings as their packages land.

**Open calls (the author's).** 1. The licence of sites that bundle the elements' chunks (settled by D73's amendment of
2026-12-05: the framework is MIT OR Apache-2.0; the recommendation had been a GPLv3 section 7 permission for pages using the unchanged
elements through their documented interface, and MIT OR Apache-2.0 for the wrappers, `/loader`,
the embed client and the types, decided before the first publish and before outside
contributions). 2. npm names: `paidia` was free on the registry on 2026-12-05;
scopes need their organisations first. 3. The first version and when `1.0.0` follows. 4. A
public frame host: none. 5. The remote's consent default stays `ask`. 6. Which catalogues
ship, and who reviews each.

**Risks watched.** WP7 is the critical path: flag-staged, both clients tested. The hash chain
relies on browsers' module-map behaviour: `checks.embed` tamper tests on each browser update.
Facts about versions of other projects (React, Next, Angular, Firefox and Safari JSPI) are
re-checked by each package that depends on them, with the date.

**Amended 2026-12-05 (the author: breaking changes are allowed, no shims).** Every
compatibility path this decision and D69, D77 and D82 kept is gone: the `./protocol` and
`./worker` exports of `paidia` (import `@paidia/protocol` and `@paidia/worker`), `packages.npm-workers`
with `packages/build/npm-workers.ts` and `lib.npmWorkersOverrides` (`checks.language-inputs` now
builds the scoped packages), the `outputs` attribute, `storage="browser"`, the `seed(output,
items)` and `run(output, args)` forms with their console warnings, `legacyStorageKeys`
(a storage key from before `<pathname><search>` is not moved), the old `mkPlaygrounds { pkgs; … }`
form and `paidia.custom`. Kept because the languages repository still uses them:
`paidia/core` (the alias `.` has), the engine arguments `modules` and `packages` of
`paidia.languages.<id>`, and the `{ output: items }` record of `<template data-outputs>`, which
`precompute` writes. `docs/migrating.md` has the rows.

**Amended 2026-12-05 (D108, D109).** The rule "WP n records D(78 + n)" ends. D108 numbers the
work packages of the modular architecture W0 to W28: the reserved numbers D90, D91 and D94 to
D102 keep their meaning, and the new packages take D110 to D125 (D126 and D127 since W9's
split, D128 for W28, 2026-12-06). A package's size rows are rows
of `packages/element/modules.ts`. Open call 5 is reversed with the author's approval: the
remote's consent defaults to `notice` (D109 row 22); `ask` and `site` stay.

### D79. The model's state is a snapshot, a run is a handle (2026-12-05)

The headless model (`packages/core`) gains the reactive contract that every framework binding
needs. Today's methods and events stay.

- **`core/store.ts`:** a small store, no DOM. `get()` returns one immutable object until a
  commit differs; `commit()` shares every part equal to the same part before (arrays and plain
  objects by content, class instances such as `PlaygroundError` by identity), so an unchanged
  part keeps its identity and `version` counts the changes. Chosen over a proxy or signals:
  `useSyncExternalStore`, a Vue `shallowRef`, a Svelte `Readable` and a Solid signal all need
  exactly `subscribe` and `getSnapshot` (TC39 signals are Stage 1; no dependency).
- **The model:** `snapshot` (getter), `getSnapshot()`, `select(pick)` (a part identical until
  it changes, with its own `subscribe`, called only when that part changed), `phase`, `load`.
  The methods stay flat (`hover`, `inlayHints` keep their names). `subscribe` is a stable
  property and keeps its meaning: the listener gets no argument.
- **Batched notification:** one call per microtask however many changes. It also fires for a
  change the snapshot does not carry (`label`, `readOnly`), as before. Solid's
  `trackPlayground` already batched the same way. Events (`playground-*`) stay synchronous.
- **The snapshot** holds what exists: `version`, `phase`, `code`, `setup`, `prelude`, `tests`,
  `state`, `outputs` (one `OutputSnapshot` per output), `progress` (the running step, for a status
  line), `diagnostics`, `selection`, `marked`, `linked`. `capabilities`, `checked`, `input`,
  `session` and `degraded` arrive with the packages that make them. `selection` is as of the
  last change: the editor reports no caret moves yet (open).
- **`phase`:** `static` (no host), `mounted` (a host is attached), `active` (the engine loads or
  is ready), `running` (an output is produced), `ended` (disposed, or the engine ended after
  use, D63). Computed from the model, so a run in a model with no editor is `running`.
- **`Run`:** `run()` returns the promise it always did, with `id`, `cancel()` and an async
  iterator over the `playground-items` batches of that run (full snapshots of the output, as
  the event). Batches are kept from the start, so an iteration that begins late sees them; once
  the run has settled with no iterator, only the last batch per output is kept. `cancel()`
  aborts a signal joined with the caller's `signal`; outputs not yet started resolve
  `cancelled`. The iteration throws the run's error. The handle observes the promise, so a run
  nobody awaits no longer raises an unhandled rejection. `answer()` (interactive input) comes
  with that feature.
- **`load`:** `eager` (default at the model: `attach()` makes the editor at once, as before),
  `visible` (an `IntersectionObserver` on the host; at once where there is none), `idle`
  (`requestIdleCallback`, else a timer), `click` (first `pointerdown` or `focusin` in the host).
  `focus()`, a run that needs the editor and `attach(host, { defer: true })` are unchanged.
  The elements choose `visible` themselves today; wiring their attribute to the option is the
  elements' work.
- **Not done:** `paidia/svelte`'s `playgroundStore(pg)` (built on `pg.subscribe`, which
  it needs to call at once with the value: the model's `subscribe` does not, by design).

### D80. The static view: a page's own `<pre>`, `attach`, `upgrade()` (2026-12-05)

A playground is readable before any script runs. Its code is the page's `<pre><code>`; the
element reads it and draws its UI in the shadow root, and the `<pre>` is hidden by the shadow
root having no slot.

- **Three forms.** Wrap (`<paidia-playground><pre><code>…`), `attach` (the `<pre>` just before an
  empty element; the element never moves or edits it, `static.css` hides it once mounted) and
  `upgrade(selector?, { language?, base?, known?, root? })` or `data-upgrade` on the script of
  `define.js`. `<template data-code>` and plain text still work. A `language-x` class of the
  `<code>` (or `<pre>`) names the language when `language` is absent (`languageOf`, `early.ts`).
  A `<pre>` is exact text, minus the one newline a generator ends it with; plain text is still
  dedented. Plain text and `<template data-code>` have no static view: `static.css` draws a
  `<pre>` child and an `attach`ed `<pre>` only, and CSS cannot draw plain text as the editor will
  (the element dedents it) (2026-12-06).
- **The `<pre>` ends with one line feed (2026-12-06).** Every static `<pre><code>` the framework
  writes (the wrappers, `StaticCode`, `renderStatic`, so the Markdown fences; the view's own box
  while the editor loads) is the code and one line feed, the convention `codeOf` reads: `"x"`
  is written `"x\n"`, `"x\n"` is written `"x\n\n"`. Written as it was, code ending in a line
  feed lost its last line until the editor mounted, and the element read a value that React and
  Preact had not recorded. `renderStatic` puts the feed through `codeHtml`, so a marked last line
  keeps it inside its mark (a feed after a block mark draws an extra line).
- **Cascade order.** A reset in a later layer (Tailwind v4's preflight, layer `base`) beats
  `paidia.static` when it is declared first; a site declares
  `@layer theme, base, paidia, components, utilities;` before both (`docs/styling.md`).
- **Light DOM rule.** An element never changes the page's nodes. The one exception is
  `upgrade()`, which builds the element whole (the `<pre>` inside it) and inserts it where the
  `<pre>` was, so the element reads its code when it connects. Test: the wrap's `innerHTML` is
  equal after typing in the editor.
- **What `upgrade()` takes (an allowlist).** Text, the class, and `data-pg-*`: `id`,
  `depends-on`, `markers`, `argv`, `title`, `label`, `tabs`; nothing else is copied, so `src`,
  `integrity`, `remote`, `base`, `scope`, `storage`, `storage-key`, `share` and `load` cannot
  come from a block. Why: Markdown output can hold untrusted authors. Values are checked: an
  `id` must be a plain name that is not a property of `window` or `document` and not in use (no
  DOM clobbering); `depends-on` and `tabs` are lists of names; `markers` keeps `{lines}`,
  `ins=`/`del=` forms and quoted text and drops every `/regex/` (a regular expression cannot be
  time-limited in the page); values are cut at 1000 characters. Only a language that the base's
  index lists is upgraded, so a site's other code fences stay plain.
- **`static.css`** in the layer `paidia.static` (a site's unlayered CSS wins): the
  frame, the toolbar's reserved height (`2 x space-2 + control-height + border`, 44 px controls
  on a coarse pointer) and the code's padding, font and line height, from the same tokens as
  `playground.css` with its defaults as fallbacks. It applies until the element is
  `:state(mounted)`; new states `static` and `mounted` say which. `chrome="none"` reserves no
  toolbar. Budget: 1 kB brotli (the `static-sheet` row of `modules.ts`, D108); in the npm package as
  `paidia/static.css`.
- **Layout shift.** Tests (Chromium, Firefox, WebKit) watch the position of the paragraph after
  each playground in every frame from first paint to the mounted editor: one position, for
  wrap, `attach`, the class form and `chrome="none"`. Chromium's layout-shift score stays under
  0.001: the code text starts a few pixels further right where the gutter is. Not covered: the
  tabs row, which appears when the package's outputs are known (use `tabs="none"` or reserve
  it), and the input fields (D91), which a page gets only with `inputs` and which then appear below
  the code the same way. `upgrade()` itself adds the toolbar's height when it runs.
- **Height, amended 2026-12-07.** Four places made a playground taller with scripts off than once
  mounted; each is fixed and held by `tests/static.spec.ts` (heights within 1 px, three browsers):
  (1) the static code wraps only where the loaded editor does: `white-space: pre` (a line wider
  than the box scrolls inside it, as CodeMirror's does) except for `editor="none"` and
  `editor="plain"`, which wrap (`pre-wrap`) in both views; a site that sets the rung only through
  `configure({ defaults: { editor } })` sets the attribute too, or its static code does not know the
  rung; (2) a `<pre>` of an item whose text starts with a line feed gets one more (the parser drops the
  first), so an item that is only a line feed keeps its line; (3) only the first output's copy is
  drawn (below, D86); (4) the default toolbar stays on one row in a narrow column (D106).
  Round 2: the static tab row and pane read the loaded ones' tokens (a tab is `control-height`
  tall, or its line plus its 2 px border if taller, in the interface font and size; the pane pads by
  `space-3` and `pad`, at least `control-height + space-6`), and the code's padding and `pad` follow
  `space-3` and `space-4` where the page sets only those. `tests/static.spec.ts` holds it on a page
  with its own tokens. A tab line taller than `control-height` and an output shorter than the pane's
  minimum differ by that excess. Plain text and a
  `<template data-code>` still have no static view.
- **Not here.** Static outputs (`itemsToHtml`), `renderStatic` and the Markdown plugins; the
  attributes `markers`, `depends-on`, `argv` and `inputs` are carried to the element, which does not yet
  read them (`depends-on` is read since D92).

### D81. Translation, and the toolbar in a file per item (2026-12-05)

Every word the view said was written in its components: buttons, the status line, tooltips,
what a screen reader hears. A site in another language could change none of it.

- **A catalogue is a flat record** (`Messages`, `packages/protocol/messages.ts`, with the
  English texts and a note for translators above each key): about 60 keys, `{name}`
  placeholders, plurals as `key_one`/`key_other` (and `_zero`, `_two`, `_few`, `_many` where a
  language needs them) chosen by `Intl.PluralRules`, numbers through `Intl.NumberFormat`, lists
  through `Intl.ListFormat`. No parser: ICU MessageFormat 1 needs one, MessageFormat 2
  (`Intl.MessageFormat`) is in no browser (checked 2026-12-05), and plural suffixes are what
  translation tools already know. Texts are text, never markup. A key a catalogue lacks is
  English. `checkCatalogue()` (also in `packages/protocol`, so a catalogue can be checked
  without the framework) names an unknown key and placeholders that differ from English's.
- **Durations** go through `Intl.DurationFormat` only where the browser has it and the
  catalogue has no `durationSeconds`/`durationMinutes` of its own; the English catalogue has,
  so English reads "1 min 5 s" in every browser. Else seconds in the catalogue's words.
- **Which language** (`packages/core/i18n.ts`): the element's own `lang`, else the nearest
  ancestor's across shadow roots, else `<html lang>`, else `en`; watched, so a page that
  switches language re-renders. Never `navigator.language`: the page decides, so a server and
  a browser say the same words. `pt-BR` falls back to `pt`, then English. The component props
  `lang` and `messages`, and the elements' `messages` property, override for one view. The
  view does not set `dir`: it follows the page's, with logical properties; code, editors and
  program output stay left to right and isolated (`unicode-bidi: isolate`).
- **Catalogues are page-wide** (`registerLocale`, `configure({ messages })`), kept under
  `Symbol.for("paidia.messages")` so two copies of the library share them (D76).
- **From the built directory.** `index.json` may list `messages: { <tag>: { path, hash } }`
  (optional, version 2 unchanged); `assembleSite({ messages })` and
  `site.ts --messages <dir>` write `messages/<tag>.js` as `export default <JSON>;`. The page
  fetches one when its language has no catalogue and reads it **as text**: it checks the hash
  and parses the JSON, never runs it, so a policy that allows only the page's own scripts
  needs no change and a tampered file is refused (`Catalog.messages`). `verify` checks each
  listed file. For bundlers: `paidia/i18n` and `paidia/locales/<tag>`
  (English now; a catalogue ships once it has been reviewed (D103 as amended), by adding
  `packages/locales/<tag>.json`, which every check then holds complete).
- **Tests.** Vitest for the format, plurals, resolution, fallback, durations and the catalogue
  checks. `core/testing-locales.ts` (not published) has a few German texts and a pseudo
  right-to-left locale, `ar-XB`: English in Arabic letters, all six Arabic plural categories.
  `tests/i18n.spec.ts` shows the elements in both, a switch of `<html lang>`, `messages`, and
  that the browser's language is not read, in the three browsers.
- **No literal text in the view.** Two Biome plugins (`biome-plugins/`, GritQL) fail literal
  JSX text and literal `aria-label`, `title`, `placeholder` and `alt`. The strings table in
  `docs/styling.md` is generated from `messages.ts` (`packages/core/strings-gen.ts`).
- **The toolbar is a file per item** (`packages/solid/toolbar/`: `Run`, `Stop`, `Reset`,
  `Examples`, `Keymap`, each taking one `ToolbarContext`; `index.tsx` maps names to items), so a
  later item is a file and a line. `formatBytes`, `formatSeconds`, `playgroundStatus`,
  `runningStatus` and `failureText` take an optional translator, last; without one they speak
  the page's language. Old names keep working.
- **Not translated yet,** because the files belong to other work: the model's own error
  messages (`packages/core/playground.ts`), the example labels the element reads from
  templates (`packages/element/early.ts`, "Example 1"), and the text a renderer frame shows
  when it cannot draw (`packages/frame/render.ts`; a sandboxed frame is not given the page's
  catalogue). The editor reads its language once, when it is made; a language switch reaches
  it with the next attach.
- **Cost.** `packages/protocol` gained `messages.ts`, so the workers' npm package
  (D77) changes once, and every language package rebuilds once.

### D82. Packages for the npm registry and a CDN (2026-12-05)

Four packages, one tarball each, built by Nix and published by a workflow the author starts.
Extends D35 (the full package), D73 (licences by part) and D77 (the workers' part).

| Package | Output | Licence | Holds |
|---|---|---|---|
| `paidia` | `packages.npm` | MIT OR Apache-2.0 (D73, amended) | the framework, the elements, `cdn/`; depends on the two below |
| `@paidia/protocol` | `packages.npm-protocol` | MIT OR Apache-2.0 | `packages/protocol`; each module is a subpath (`/text`, `/schema`, …), `schemas/*.json` |
| `@paidia/worker` | `packages.npm-worker` | MIT OR Apache-2.0 | `packages/worker`; depends on the protocol |
| `@paidia/remote` | `packages.npm-remote` | AGPL-3.0-or-later | `packages/remote`, `jail/seccomp-gen.c`; for operators, never a dependency of another package |

Also `packages.cdn` (`cdn/` of the full package, to self-host), `packages.npm-tarballs` (every
package through `npm pack`, with `SHA512SUMS`) and `packages.npm-workers`, kept in its D77
shape (`paidia` with `protocol/` and `worker/` only) until the languages import the
scoped names.

- **One physical copy of the element.** The elements' built files are `cdn/element/*`; the exports
  `./element`, `./element/define`, `./highlight` and `./items` point into it, their types
  are in `element/`. A CDN serves the same files at `paidia@<v>/cdn/element/…`. Chunks
  bundle the protocol layer's code; the compiled modules import it by name (`packages/build/npm-common.ts`
  rewrites `../protocol/x.js` to `@paidia/protocol/x`), so a site that loads both holds the
  small pure parts twice but never CodeMirror twice.
- **Exports.** Every export of D35 stays, and `.` is new, an alias of `./core` (which stays for
  good: the languages and sites use it), plus `./custom-elements.json`. `./protocol` and
  `./worker` re-export the scoped packages for one release-candidate series. The table is
  data in `packages/build/npm.ts`: a package that lands later adds one line. `sideEffects` is
  `["*.css", "./cdn/element/define.js"]`; ESM only; `engines.node >=22.12` (tested on 24).
- **Two version trains.** `paidia.version` of the root `package.json` is the number of
  `paidia` and `@paidia/remote`; `paidia.protocolVersion` that of
  `@paidia/protocol` and `/worker` (its major is the protocol's version, so a language
  pins `^1`). Both start at `1.0.0-rc.0`; the root `version` stays internal. `rc` versions go under
  the `next` dist-tag, `1.0.0` is the author's call. `package.json` moves every language's
  workers once (D77 lists it among what moves them).
- **Checks.** `checks.npm`: `publint --strict` on each package, are-the-types-wrong
  (`esm-only` profile) on each tarball, two `npm pack` runs with equal bytes, and
  `packages/build/npm-check.ts`: a golden file list per tarball (`packages/build/npm-golden/`,
  declarations left out, chunk hashes as `HASH`), the `license` field, the dependencies a
  package may have, no file under another part's licence, `reuse lint` on the unpacked tarball
  (each carries `LICENSES/` and a `REUSE.toml`), no `/nix/store` string, size budgets
  (`npm-budget.json`: measured plus ten percent), and a consumer that resolves every export
  from one `node_modules` and imports those Node can load (the elements and the Solid components
  need a browser or JSX). After a change to a package's files:
  `nix build .#npm-tarballs -o .cache/tb`, `nix build .#node-modules -o .cache/nm`, then
  `node packages/build/npm-check.ts .cache/tb .cache/nm/node_modules --update`, and read the diff.
- **Sites' locks.** `lib.npmOverrides` also overrides `node_modules/@paidia/protocol`
  and `/worker` (ignored where a lock lacks them); `tests/consumer`'s lock lists them as
  `file:` entries until they are published. `lib.npmWorkerOverrides` installs the two scoped
  packages alone, for a language's workers. `lib.npmWorkersOverrides` is unchanged.
- **Release.** `.github/workflows/release.yml`, written and never run: a tag `v<version>`
  publishes the framework train, `protocol-v<version>` the protocol train; it builds
  `.#npm-tarballs`, runs `checks.npm`, stages each package with `npm stage publish` (a
  maintainer approves it with two-factor authentication) and makes the GitHub release from the
  change fragments (`changes/<slug>.md`, `packages/build/release-notes.ts`). Publishing stays
  the author's act: npm sets a trusted publisher on a package that exists, so the first
  version of each name is published by hand, then trusted publishing and "require two-factor
  authentication and disallow tokens" are set on each.
- **Facts relied on (checked 2026-12-05).** npm trusted publishing: GitHub-hosted runners only,
  npm CLI 11.5.1 or later, Node 22.14 or later, `id-token: write`, the workflow file's name
  entered on npmjs.com, `repository.url` equal to the repository, provenance attached
  automatically from a public repository; a new configuration must complete its first publish
  within two days; `npm stage publish` needs no two-factor authentication, approval
  (`npm stage approve`) does (docs.npmjs.com, trusted-publishers and npm-stage). Latest
  `publint` 0.3.25 and `@arethetypeswrong/cli` 0.18.5, the versions locked here. jsDelivr: packages over
  150 MB are refused by default (an issue asks for more); its documentation gives 20 MB per
  file for GitHub and states no per-file limit for npm; its API documents have disagreed (100 MB
  for npm in one, 150 MB in another), so confirm with a real publish; HTML is served as
  `text/plain`. unpkg states no size limit; exact-version URLs are permanent.
- **Not here.** The languages' import rewrite to the scoped names; the CDN loader and
  `embed.js` (they add their files to `cdn/`, a golden row and a budget row each).

### D83. Theme presets and a builder (2026-12-05)

Twelve presets (`native`, `paper`, `ink`, `contrast`, `mono`, `solarized`, `nord`, `dracula`,
`gruvbox`, `catppuccin`, `tokyo-night`, `one`), each light and dark, as CSS files a page links,
and a builder page that writes the same CSS. Part of D78.

- **A preset sets `--pgt-<name>`, not `--pgd-<name>`.** D76's defaults are `--pgd-*` declared on
  `.pg` and `.pg-code` inside the shadow root. A custom property set on the host or an ancestor
  is inherited, and the `.pg` declaration overrides it, so a preset on the elements (or on
  `[data-pg-theme]` in the page) would change nothing. Each default is now
  `--pgd-x: var(--pgt-x, <built-in>)` (generated by `tokens-gen.ts`; `fallback()` for the
  editor outside a `.pg` ends the same way). A preset sets only `--pgt-*`, so a page's `--pg-*`
  still wins over every preset, and a token that is another by default (`accent` from `blue`)
  keeps following it. Chosen over putting the preset into the shadow roots only: that reaches
  nothing from a page's `<link>` and cannot switch with an attribute on an ancestor.
- **What a preset sets** (`THEMED`): the seven hues, `bg`, `fg`, `surface`, `accent-fg`, `muted`,
  `gutter`, `token-comment`, the ANSI greys and bright colours, `radius`, `font-mono`. Every
  preset sets all of them (so `.pg-theme-native` resets a subtree); the derived tokens follow.
  Input per preset: a ground, a text colour and seven hues for each scheme (`presets.ts`).
  Colours move toward the text colour until they reach the preset's contrast (4.5:1; 7:1 for
  `contrast`); a text colour too weak for it (Solarized's) moves toward black or white.
  Muted text, line numbers and comments are the text colour at the least share that reads.
- **Nord and Solarized are tuned by hand (2026-12-05).** The generator's nudging toward the
  text colour left both palettes muddy (desaturated accents). A scheme may now be `exact`
  (`presets.ts`): text and hues are written as given and the test holds them to the contrast.
  Both schemes of `nord` and `solarized` use canonical grounds (Solarized light's text is
  base01 a little darker, 4.47:1 to 4.65:1 on the current line); each accent that missed 4.5:1
  keeps its OKLCH hue and chroma and moves in lightness only, by the least that reaches it.
  Chosen over moving the grounds: no ground reaches 4.5:1 for Nord's red or Solarized's
  yellow, and a changed ground changes the palette's character more than a darker accent.
- **Files.** `packages/themes/css/<name>.css` (the elements and `.pg`, `.pg-code`, `.pg-static`,
  and `.pg-theme-<name>`) and `css/all.css` (`[data-pg-theme="<name>"], .pg-theme-<name>`), in
  the layer `paidia.themes`, generated by `node packages/themes/generate.ts --write`
  from `core/tokens.ts` and `presets.ts` and held equal by a test. npm exports
  `./themes/*.css`. Palettes follow public MIT colour schemes (`REUSE.toml`).
- **`core/contrast.ts`** holds the WCAG functions that were in `tokens.test.ts`. Tests: every
  token has a value in every preset in both schemes; every text colour reaches the preset's
  contrast on the editor's ground; every written value passes the check below.
- **The value check** (`packages/themes/values.ts`): a colour (hex, a name, `rgb()`, `hsl()`,
  `oklch()`, `color-mix()`, `light-dark()` and the like), a length, a number or a font-family
  list, by the token's kind; a function outside that list, a quote or `;{}@\` in a colour, and
  CSS-wide keywords are refused. Tokens that hold shorthands (`editor-border`,
  `editor-padding-*`, `editor-gutters`, `tooltip-border`) are not set by a theme.
- **`paidia theme [<preset>] [--set token=value] [--values file.json] [--name n]`** writes a
  preset's CSS with tokens changed; the same check refuses a bad value (exit 1, nothing written).
  Not built: converting a TextMate or Shiki theme.
- **The builder** (`packages.theme-builder`, `packages/themes/builder`): `index.html`,
  `builder.js`, `builder.css`, `playground.css`; no inline script, `<style>` or `style`
  attribute; the preview takes the theme through one constructed sheet. It edits ground, text,
  hues, radius and code font, shows the lowest contrast per scheme, and writes the CSS. It uses
  buttons, not `<select>`: WebKit reports a `select` against `style-src 'self'`. The preview
  uses fixture markup, not every item kind.
- **Tests:** `tests/themes.spec.ts` renders a playground under three presets in both schemes,
  switches with `data-pg-theme`, scopes with `.pg-theme-<name>`, shows a page's `--pg-*` winning,
  and runs the builder under the full headers in three browsers.

### D84. Protocol negotiation and the first additions (2026-12-05)

`features` lists on both sides of `initialize`, and the first additions that use them or need
none. All are optional within version 1; `manifest` stays `1`. Part of D78. Types and
validators in `packages/protocol/features.ts`, `outputs.ts` and `manifest.ts`; prose in
`docs/protocol.md` §4.1 and the table of §7.1; `schemas/` regenerated (`l10n.v1.json` is new).

- **Negotiation.** `experimental.playground.features?: string[]` in the host's params and the
  worker's result: names of letters and digits, each once, at most 64. A side sends nothing whose
  feature the other did not name; an unknown name is ignored; an invalid list counts as none
  (the engine reports it through `onMalformed`). The names reserved are D78's (host `input`,
  `fileProgress`; worker `steps`, `viewRange`, `inspect`, `files`, `snapshots`); a side names a
  feature only when it implements it, so the host names none yet and `serve()` names only what
  `Server.features` lists. Chosen over a protocol version bump: lists are how later additions
  stay non-breaking after 1.0, as in LSP.
- **No compatibility with the past (the author, 2026-12-05).** No language package exists
  outside `paidia-dev/languages` and a few the author will port, so a break is allowed and
  the clean design wins: this package writes no fallback path, shim or alias for a package or
  host from before it, and no test for one. `manifest` stays `1`. Nothing is removed or renamed
  here, so `docs/migrating.md` has no row for it. What stays is the negotiation itself: absent
  `features` means none, which is the rule for every later addition.
- **Declared additions need no feature.** `OutputDecl.takes` (`stdin`, `argv`), `options`,
  `follow: "cursor"` (refused without `needs`), manifest `project` and `l10n`, and
  `variants[].features`: the declaration is the offer, and a host that does not know a key
  ignores it (the manifest's rule). `produce` gains `stdin` (at most 1 MiB), `argv` (at most 64
  of 4 KiB, already split: no shell line is ever parsed) and `options` (option id to value id),
  sized in UTF-8 bytes. The names are those of D78's table (`produce.stdin`, `produce.argv`,
  `produce.options`), not a nested `program` object.
- **Options.** An option has two to sixteen values and an optional default (default: the first);
  at most 8 options per output. The worker always receives every declared option: the host's
  value, else the default (`optionValues`).
- **Validation.** The validators ignore unknown keys, as the rest of the protocol does, so a
  later addition does not break an older reader; what they refuse is a wrong type, a limit
  exceeded and a cross-field rule (a default that is no value, `follow` without `needs`,
  a locale key that is no language tag). `checkRunInputs(decl, params)` holds a run's inputs
  against its output: `stdin` and `argv` only if taken, `options` only declared ids and values.
  The page's engine runs it and the `produceParams` schema before sending (failure: a
  `PlaygroundError` of code `protocol`, naming the output), and `serve()` runs it on receiving
  (`InvalidParams`). The frame stays a relay of strings and parses nothing (D6): validation sits
  on the page for what a worker says, and in `serve()` for what the host says.
- **The page's language.** LSP's `initialize.locale` carries the language the element resolved
  (D81), only if it is a language tag. `PlaygroundOptions.locale` sets it; the elements pass
  `resolveLanguage(host)`; the playground that starts a language's client decides, since one
  connection serves all of that language's playgrounds (`withLocale` rewrites the `initialize`
  request, so the editor's client needs no change and a restart replays it). The session (D85)
  puts it in its own `initialize`.
- **The model.** `RunOptions.stdin`, `argv`, `options` go only to the outputs that declare them
  (`run()` over several outputs must not fail for one that takes nothing); `workerFeatures`
  lists what the worker named; `Engine.negotiated` holds both sides' features and the locale,
  read from the `initialize` request and its answer (and again after a restart). The outputs'
  declarations are already on `outputs`. No view is built: the stdin drawer, the option
  controls and follow mode are later packages'.
- **`serve()`.** `ProduceContext` gains `stdin`, `argv`, `options` (defaults filled) and `host`
  (`features`, `locale`); `Server.features` lists the worker's own. The echo fixture is still
  written by hand, without the library, and declares `takes`, `options`, `follow`, `project`
  and `l10n` on its own; the kit checks each declaration it finds.
- **`l10n` files** are JSON, `{ name?, description?, outputs?, examples? }` keyed by output id,
  option id and value id, example name; a missing string stays English. `hash` is optional in
  the schema and `assemble` writes it for `l10n` files and project sources. The host does not
  yet read these files: showing them is a later package's.
- **Every language package rebuilds** (D77): the protocol layer changed, and `packages.npm-workers`
  and each package's lock take the new files.

### D85. The language-server session (2026-12-05)

`core/lsp-session.ts`: the model's own client for an engine's language server, built beside
`@codemirror/lsp-client` and chosen by a flag. Part of D78. The old client stays until the session
passes every check, the languages' own included; a later package deletes it.

- **Policy (the author, 2026-12-05).** Breaking changes are allowed: the only users are the
  author's own projects, which they port. The design is the clean one, with no shim or alias for
  an old name; each removal or rename is a row in `docs/migrating.md`. The library client stays
  behind the flag until the session passes the same tests in three browsers, the languages' own
  checks included. Here that removed one name: `sanitize` is no longer exported from `core/lsp.ts`.
- **The flag.** `createPlayground({ lsp: "session" })`, `configure({ lsp: "session" })` for a
  page (the URL's `?pg-lsp=session` was removed in D105). Default
  `client`. The browser tests and the conformance kit run both.
- **Two classes, no CodeMirror, no DOM.** `LspConnection` (one per engine connection: `initialize`,
  capabilities, `publishDiagnostics` routed by uri, answers to the server's own requests) and
  `LspSession` (one per document: `didOpen`, `didChange` full or ranged as the server asks,
  `didClose`; diagnostics with their version; the queries). The registry's `Language.connection()`
  makes the connection after activation, loading the module on first use. After a restart the
  engine replays `initialize` and the open documents from what passed through its channel, so the
  session sends nothing again; diagnostics for a version it has not sent are ignored.
- **Negotiation (D84; added when D84 and D85 were merged, 2026-12-05).** The session's
  `initialize` carries what the library client's does: `experimental.playground.features` (the
  host's, `HOST_FEATURES_NAMED`) and LSP's `locale` (`ConnectionOptions.locale`, sent only if it is
  a language tag). `Language.connection({ locale })` and the model pass the page's locale as
  `client({ locale })` does. The kit's session checks run on workers of their own, started once the
  kit's have stopped (a remote may run one jail at a time), which the session initializes: a
  package meets the session's own `initialize`, and `session initialize` fails one that names
  other features to the session than to the kit's client.
- **Text and versions.** The editor (or the model, without one) gives the session the text as it
  changes (`update`); it is sent after 100 ms or before the next query. The version is that of the
  last text sent. A query that edits (format, rename, a code action) applies only if the document
  is still the one the server saw.
- **`diagnosticsSettled()`** resolves when the server publishes for the current version, or one
  second after the last change for a server that gives no version (the echo fixture). Pull
  diagnostics (`textDocument/diagnostic`) are not used.
- **Validated answers** (`core/queries/shape.ts`): ranges outside LSP's shape, over-long lists and
  unknown forms are dropped; snippets are reduced to their text (the host says it takes none).
  Markdown becomes HTML with `marked` (loaded on first use; now a direct dependency, 15.0.12, the
  version already locked) and `sanitize` (moved to `core/sanitize.ts`); without a DOM the HTML is
  the escaped text.
- **Flat model methods** (no `query` namespace): `hover`, `inlayHints` (names kept), `complete`,
  `signatureHelp`, `definition`, `references`, `highlights`, `foldingRanges`, `codeActions`,
  `applyCodeAction`, `format`, `rename`, `diagnosticsSettled`, and `capabilities` (also in the
  snapshot). Positions and ranges are in the reader's code (D69); edits are `TextChange`s
  applied as the reader's own (`applyChanges(…, { as: "reader" })`). Edits in hidden code
  refuse the whole; `workspace/applyEdit` for any other document is answered `applied: false`; a
  code action that only runs a command is not offered. A query answers nothing before the engine is
  ready (it does not start it), as `hover()` did.
- **The editor as a client** (`core/editor/`): a link plugin that tells the session the text and
  places answers made for an older version over what was typed since; diagnostics, hover,
  completion (a source in the editor's own `autocompletion()`), signature help (trigger
  characters and Mod-Shift-Space), semantic tokens and inlay hints (the old drawing code), F12 and
  Shift-Alt-F. Not yet in the session's editor: the rename and find-references keys, which the
  old client binds; D85's successors put the UI for the new requests there.
- **Size (measured 2026-12-05 by `packages/element/sizes.ts` on the built `element/` directory,
  brotli).** The session's chunk (`lsp-session`: connection, session, `queries/`) is 5.0 kB alone
  (5.5 kB gzip); the tool lists it as 116 kB because it also counts `common`, `protocol` and
  `snapshot`, which the editor and the model load anyway. The editor's extensions (`core/editor/`)
  are part of the editor chunk (250.9 kB, under its budget). Together the new code is about 10 kB,
  under the 45 kB estimate and far from the 60 kB stop. `marked` (11.6 kB) and `sanitize` are
  lazy chunks as before. Budget rows: `lsp-session` 120000, `marked.esm` 12500, `sanitize` 1000
  (the tool's own measure, with the shared files counted in the first chunk that needs them).
- **Facts relied on (2026-12-05).** LSP 3.17: `publishDiagnostics.version`, `textDocumentSync`
  change kinds, `positionEncodings` (UTF-16 announced), `codeAction/resolve`, `prepareRename`.
- **Not done:** pull diagnostics, dynamic registration, progress, `$/progress` partial results,
  and the UI for format, rename, references, highlights, folding and code actions.

### D86. Markdown and static rendering: one fence notation, `./static`, the pipelines (2026-12-05)

One notation for a fenced block's info string, one HTML for a playground without a script, and
the Markdown processors that write it. Part of D78.

- **The notation** (`packages/protocol/fence.ts`, specified in `docs/fences.md`): `fenceInfo`
  splits the language from the meta; `parseFence(meta, { regex? })` reads the words `playground`,
  `readonly`, `precompute`, `twoslash`, the roles `prelude`, `setup`, `tests`, `stdin`, other
  flags, `name=value` attributes (value bare or quoted) and markers (`{3,5-7}`, `ins={3}`,
  `del={2}`, `{"A":6-10}`, `"text"`, `/regex/`); `printFence` writes it back (a parse prints
  back to the same fence: a property test); `resolveMarkers(text, markers)` gives line ranges
  clipped to the text and word columns per line. Everything is bounded (4000 characters of meta,
  100 markers, 1000 characters per value, 2000 word marks, no regex on a text over 1 MiB) and
  never throws. The old `label="…"`-first-regex of the Astro plugin is gone: `label` is an
  ordinary attribute, trimmed.
- **Trust.** A fence's author may be a stranger. A `/regex/` is read only with `regex: true`,
  which no pipeline passes (a synchronous regular expression cannot be time-limited). Only
  `FENCE_ATTRIBUTES` (`id`, `depends-on`, `argv`, `title`, `label`, `tabs`) reach the element,
  checked by `cleanFenceAttribute` (names for `id`, `depends-on`, `tabs`; control characters out
  of text), plus the flags `readonly` and `precompute`; `src`, `integrity`, `remote`, `base`,
  `scope`, `storage`, `storage-key`, `share`, `load` and anything else are dropped, as `upgrade()`
  drops them (D80). `scope=`, `live=` and `session=` are read by `parseFence` but not passed on.
  `upgrade()`'s own `plainMarkers` keeps its text-preserving filter; folding it into
  `parseFence` is left to the work package that draws marks in the editor.
- **`itemsToHtml(items, { tokens?, words? })`** (`packages/protocol/items-html.ts`): applies the
  ops, checks each item (`checkItem`), and draws text, ANSI (classes), code, table,
  diagnostics, verdicts and tree with the classes the output pane uses (`pg-item pg-item-text`,
  …). A graph is its `itemsToText`; `text/html`, SVG and a package's own kinds draw nothing (they
  need a renderer frame, D13). Strings are escaped; a class name or attribute value that item
  data reaches (a tree's `kind`, a code item's language, a token's classes) is cut to
  `[A-Za-z0-9_-]`; no `style`, no `innerHTML` of item data. `codeHtml` is the code half: tokens
  as `<span class>` (byte-equal to the highlighter's `toHtml` when nothing is marked), a marked
  line as `<mark class="pg-line-mark">` (`<ins class="pg-line-ins">`, `<del class="pg-line-del">`)
  holding its line feed, a label as `data-pg-label`, a word as `<mark class="pg-word-mark">`;
  the text of the result is the code, so the element still reads its code from the `<pre>`.
- **`paidia/static`** (`packages/static`): `renderStatic(input, options)` writes the
  wrap form: `<paidia-playground language … ><pre class="pg-static"><code>…</code></pre>`, the
  part templates, `<template data-outputs>` (JSON with `<`, `>`, `&` escaped; snapshots
  validated with `validateSnapshot`) and a `<div slot="output-<id>" class="pg-static-output">` per output.
  Departure from the sketch: it is **synchronous** and takes the colours as `highlight(language,
  code) → tokens`, not a directory; reading grammars from disk is the Markdown package's job,
  so `./static` stays pure (no DOM, no files) for edge runtimes. The output pane has a named
  slot `output-<id>` that shows the page's copy while the pane is empty (and hides it when items
  arrive), so what a reader saw before the element mounted does not vanish or move (D80's no
  layout shift); while the package that declares the outputs loads, a tab-row skeleton and the
  pane hold the copy in its place; "Press Run" is not shown while a copy is there. `static.css` draws the marks and
  the copy's box until the element mounts.
- **`paidia precompute` writes the copy too (2026-12-06).** It wrote only the template, so the
  element drew the items when it mounted and a precomputed playground grew (203 to 231 px on a
  hero with a one-line output). It now writes each output's `<div slot="output-<id>"
  class="pg-static-output">` with `itemsToHtml` beside the template, unless the page has a copy of
  that slot. The copy's tab row already equals the mounted one at the default tokens, which the
  layout test shows (one position, layout-shift score under 0.001).
- **`packages/markdown`**: `fences.ts` (the directory's languages, one
  highlighter, `Fences`, one `Document` per page: the element's script once, part fences handed
  to the next playground of their language) and the shells `remark`, `rehype` (a `raw` node; reads
  `code.data.meta`, `data-meta` and the allowlisted `data-pg-*`), `markdown-it` and `vite` (the
  built directory served in development and copied, with its header rules, into the output;
  `copyInto` moved to `packages/build/copy-site.ts`). Sätteri's plugin stays in `packages/astro`
  and uses the same `Fences`. All are typed structurally: `unified`, `markdown-it` and `vite`
  are not dependencies, and `astro`, `markdown-it` and `vite` are optional peers of the npm
  package. A test runs one Markdown file through remark, rehype and markdown-it and compares
  the elements: equal. `unified`, `remark-parse`, `remark-rehype`, `rehype-parse`,
  `rehype-stringify`, `markdown-it` and their types are development dependencies (all MIT; `markdown-it`'s
  `argparse` is Python-2.0, development only).
- **No shims (the author, 2026-12-05).** Breaking changes are allowed: the packages and sites
  outside the author's own do not exist. The Astro plugin's `remark.ts` and its exports
  (`remarkPlaygrounds`, `satteriPlaygrounds`, `copyInto`, `joinBase`, `RemarkOptions`,
  `playgroundHtml`, `partOf`, `PartsByLanguage`) are gone from `paidia/astro` with no
  alias; each is a row of `docs/migrating.md`.
- **The Astro component** (`paidia/astro/Playground.astro`): `language`, `code`,
  `markers`, the allowlisted attributes and `outputs`, rendered at build time by `Fences.render`;
  the integration registers `virtual:paidia` (directory and base). No island.
- **Not here:** the `diff` fence and `lang="python"` (read, not drawn: a later package), notes,
  and the editor drawing the marks (a `markers` attribute is written for it).
- **Tests:** fast-check properties for the grammar (a parse prints back; resolved ranges stay in
  the text; a word mark is the word; the HTML's text is the code under any marks); escape tests
  of `itemsToHtml` in Vitest and in three browsers (`tests/static.spec.ts`); the three pipelines
  on one fixture; `renderStatic`'s allowlist.

**Amended 2026-12-07 (D80's height rule).** A loaded playground shows one pane, so with scripts off
`static.css` draws only the first `.pg-static-output` of an element (`~` hides the later ones until
`:state(mounted)`): the first is the copy the pane slots while the package loads and, after it,
the first tab's. The others stay in the document (a crawler reads them, and the pane slots each
when its tab is selected) and in the `data-outputs` template. A reader with scripts off sees one
output. `itemsToHtml` writes a line feed more after `<pre>` when an item's text starts with one.

### D87. Generators, and the React and Preact wrappers (2026-12-05)

One description of the elements, `packages/element/api.ts`, prints everything a framework needs.
Part of D78.

- **One writer.** `node packages/adapters/gen/write.ts --write` prints `docs/elements.md`,
  `custom-elements.json`, `html-custom-data.json` (VS Code), `web-types.json` (JetBrains),
  `packages/element/generated/{elements.ts,solid.d.ts,vue.d.ts,svelte.d.ts}`, and
  `packages/adapters/{react,preact}/generated/{components.ts,jsx.ts}`. `gen.test.ts` holds each
  committed file equal to the print, so a change to the API that is not followed by the command fails
  `tests`. The command replaces `node packages/element/api.ts --write`: `api.ts` stays data and
  functions, because a module that imports the generators and is also the entry that runs them
  deadlocks on its own top-level `await`. The printed files are excluded from Biome and treefmt (the
  printer's text is the format), and `tsc` checks them.
- **The elements' interfaces** (`generated/elements.ts`) give each element a TypeScript interface
  (`PaidiaPlaygroundElement`, typed `addEventListener`), an attribute interface, an event map and the
  `HTMLElementTagNameMap` entry, and re-export every type they use (`PlaygroundModel` is the model's
  `Playground`, whose name the component takes). The documented types are mapped to the real ones in
  `gen/model.ts`; an unmapped name prints as `unknown`. `insertText` is documented as returning
  `Promise<boolean>`, which it does.
- **A wrapper** is one component per element (`Playground`, `PlaygroundOutput`, `PlaygroundItems`):
  - Attributes render as attributes (camelCase props: `storageKey`, `readOnly`, `htmlFor`), so the
    server's HTML has them. `style` is not a prop: the page's policy refuses it. `className`, `id`,
    `hidden`, `title`, `lang`, `dir`, `slot`, `data-*` and `aria-*` pass through.
  - `code` renders as `<pre><code class="language-x">` (the static view D80 reads) unless children
    are given (`<StaticCode>`); `defaultCode` is the uncontrolled form. `setup`, `prelude`, `tests` and
    `examples` render as `<template data-…>` children whose text is set with `dangerouslySetInnerHTML`
    from escaped text (React and Preact do not put template children into the template's content).
  - Properties that are not text (`messages`, `playground`, `snapshot`, `items`) and the listeners are
    set in a layout effect, which also runs after hydration, when React sets neither on a custom
    element (facebook/react#35446, open on 19.3). A property set before the element is defined is
    taken over by the shell (D69), so no ordering is needed. A value is rewritten only when it
    differs, by identity or equal JSON of a plain object, so an inline `messages={{ … }}` costs nothing.
  - Controlled code: the wrapper writes `el.code` only when it differs from the prop; the model's
    write is a host write (`by: "host"`), which `onCodeChange` does not report, so there is no echo.
    `onCodeChange(code, detail)` is the one handler with another shape; the rest are
    `onState`, `onItems`, `onDiagnostics`, `onLink`, `onBind`, `onRender`, each `(detail, event)`.
    After mounting, `onState` and `onDiagnostics` are called once with the current values when the
    element's model exists already (state reached before the listeners).
  - The wrapper loads `element/define` itself, in the browser only (`defineElements()`); importing
    it while rendering on a server would extend `HTMLElement`, which a server lacks. A page need not
    import the definition.
  - React: `forwardRef`, `"use client"` at the top of each client module, React 18 and 19. Preact 11
    passes `ref` as a prop to a function component (checked in its source), so there is no
    `forwardRef`; booleans are passed as `true` (Preact writes a property when the element has one,
    and `precompute=""` would turn the boolean off).
  - Hooks: `usePlaygroundState(model, pick?)` (React: `useSyncExternalStore` over `model.select`;
    Preact: a subscription) and `useElementPlayground(ref)`. Not built: `usePlayground(options)`: it
    must import the model, which an adapter may not (below); the loader (D88) is what makes it possible.
- **`StaticCode`** (`paidia/react/server`) is a server component: `<pre><code>` with an
  optional `html` prop of already highlighted markup. Departure from the plan's "highlights while
  rendering": highlighting needs the model's catalogue, which an adapter may not import; the
  build's output (`renderStatic`, `highlight()`) comes in through `html`.
- **Licence and breaks (the author, 2026-12-05).** The wrappers (`packages/adapters/react`,
  `preact`, their printed components), and the printed element types (`packages/element/generated`)
  are `MIT OR Apache-2.0`, so a site of any licence may use them: each file has the SPDX header
  (the generator prints it), `REUSE.toml` lists the paths, and the npm package's `REUSE.toml`
  gives them the same licence. They import the element only by package name
  (`paidia/element/define`; types from `paidia/core` and `/i18n`, resolved in the
  repository by `paths` in `tsconfig.json`; `@paidia/protocol` by relative path as the
  permissive layer does), never the elements' files by relative path: one copy of the elements.
  The generators (`packages/adapters/gen`) read the element description; a tool's output takes the
  licence the header says. The editor data printed from the same description (`packages/element/custom-elements.json`,
  `html-custom-data.json`, `web-types.json`) is `MIT OR Apache-2.0` too (the author, 2026-12-05).
    Breaking changes are allowed (no site or package outside the author's own): this package
  keeps no shim or alias, and removes no name; `outputs`, the deprecated attribute, is not a wrapper
  prop.
- **The rule per adapter.** Biome's `noRestrictedImports`, per adapter directory: its framework, the
  element's generated types, `element/define` and `paidia/loader`; no other framework, no
  `solid-js`, CodeMirror, Lezer, scoped package or other path of this repository. The root rule now
  bans every framework outside `packages/adapters` (`.claude/rules/typescript.md`, D78 already says so).
- **The package.** Exports `./react`, `./react/server` (conditions `react-server` and `default`, the
  same file), `./preact`, `./types/solid`, `./types/vue`, `./types/svelte` (types only),
  `./html-custom-data.json`, `./web-types.json`. `react` (>=18) and `preact` (>=11) are optional peers.
  The wrappers' `import("paidia/element/define")` is the package's own export, the one
  built copy in `cdn/element/` (D82); the compiled sources of the element that the compiler follows
  from it are removed: only their declarations stay in `element/`, except `modules.js`, `sizes.js` and `chunks.js`, which
  `build/module-report.js` (`paidia check --modules`, D124) imports. `npm-check` skips types-only exports when it loads them, runs
  `paidia --help` from the installed package and imports every file of `build/`.
- **JSX and template types.** React (`declare module "react"`), Preact (`"preact"`) and Solid
  (`"@solidjs/web"`, checked: augmenting its `JSX.IntrinsicElements` works) are type-checked by
  `*.check.tsx` files with `@ts-expect-error` cases. Vue's `GlobalComponents` and Svelte's
  `SvelteHTMLElements` are printed but not compiled here (no Vue or Svelte in the lock); the Vue and
  Svelte adapters compile them in their consumers.
- **The consumer** (`tests/consumers/vite`, `packages.frameworks-site`, `checks.frameworks`): a Vite
  build of one React and one Preact page whose HTML Node renders (`react-dom/server`,
  `preact-render-to-string`), under a strict policy in a `<meta>` element, with the package from the
  store. `tests/frameworks.spec.ts` (three browsers) holds: the server's HTML has the code, the setup
  and the example; hydration logs no warning, error or policy report; a message set as a property
  reaches the toolbar; the controlled code round-trips from the page and from the reader; each event
  arrives; the output element follows. **Next.js was not used**: its prebuilt native binaries (SWC,
  Turbopack) are dynamically linked and would need patching in the sandbox; this was not tried
  (no time was spent on a patched build), so the `react-server` condition is covered only by the
  export's shape and a unit test of `StaticCode`. A later change may add it.
- **Facts relied on (checked 2026-12-05).** React 19.3.1, `@types/react` 19.3.3, Preact 11.3.0,
  `preact-render-to-string` 6.8.3, Vite 8.3.8, Next.js 16.5.0 (npm). React sets the properties of a
  custom element only if it is defined at commit and does not apply them while hydrating
  (facebook/react#35446).
- **Tests:** `gen.test.ts` (files equal, names, editor data), `react.test.ts` (server rendering of the
  wrapper, `StaticCode`), the type checks, `tests/frameworks.spec.ts`.

### D88. Files from a CDN: the hash chain, the one-script embed, the inline frame (2026-12-05)

A page with no build adds one script from a CDN that mirrors npm. Extends D82 (the packages and
the CDN layout) and D6 (the frame); D78 records the whole design.

- **One hash pins everything.** The page's `integrity` pins `cdn/embed.js`. It holds the
  SHA-384 of every module of `cdn/element/` and of the frame documents, theme sheets and message
  catalogues of its release (`element/chunks.json` is the same table: `{ chunks: { file: { hash,
  imports } }, frames, styles, locales }`, written by `packages/element/build.ts` and completed by
  `embed-build.ts`). Modules load as `<script type="module" integrity crossorigin>`, an import
  before its importer (each awaited, so the first refusal stops the chain), then `import()`, which
  the module map answers without a second fetch. Chromium, Firefox and WebKit all do this
  (`tests/embed.spec.ts` holds it as a check; a tampered chunk runs nothing).
- **Lazy chunks are checked too.** The build rewrites each `import("./x.js")` of the elements
  into `Promise.resolve(globalThis[Symbol.for("paidia.guard")]?.("./x.js",
  import.meta.url)).then(() => import("./x.js"))` (`chunks.ts`). The loader installs the guard,
  which loads that chunk's graph with its hashes first; with no loader the guard is absent and the
  import is as it was. Why a rewrite and not a preload: `<link rel=modulepreload>` can carry
  `integrity` too, but nothing would tell the page when the editor is first needed.
- **`paidia/loader`** (`loader.ts`, one module that imports nothing of the framework):
  `defineFrom(base, { integrity })` fetches `chunks.json` with the given hash and loads `define.js`
  from the table; `defineWith(base, table)` is the same with a table in hand (`embed.js` holds
  one). It returns `define.js`'s exports and `theme(name)`, `language(tag)` and `entry(file)`. A
  catalogue is read as text (`export default <JSON>;`), never run.
- **`paidia/embed`** (`embed.ts`, 5.2 kB brotli, budget 8 kB) reads its own `data-*`:
  `sources` (`<url> [<SRI of index.json>]`, repeated), `upgrade`, `frames`, `lang`, `theme`.
  Several sources are merged by `Catalog` (the first is the page's base; an id or alias two
  have is the first's; each package's blobs come from the index that lists it, its frames never: amended below).
  No language name is in it. `configure({ integrity })` pins `index.json`; an `index.json` entry's
  optional `hash` (sha256 of its manifest) pins the manifest, which pins every file (D51).
- **The frame, when the files come from a CDN.** `configure({ frames })`: `"auto"` (default),
  `"inline"` or a URL. `auto` serves the document by URL when that URL is on the page's origin,
  else makes the frame inline (the decision's rule says "when the elements' files come from the
  page's own origin"; the document's own URL is what decides whether a served frame can work, so
  that is what is compared). The inline frame is `<iframe sandbox="allow-scripts" srcdoc>` with the
  frame document's text, which `defineFrom` fetches with its hash (`frameDocument`, an option of
  `configure`). Departure: the text is not a string inside `embed.js` (four documents of about
  16 kB each would be most of it) but the files `cdn/frames/<policy>/<hash>.html`, each pinned by
  `embed.js`, so the page's `integrity` covers them all the same. The frame must say
  `listening` (its hello) within 2 s: else it is removed and the error is `frame-policy`, which
  names the fixes (copy the frames with `paidia frames` and add `frame-src`, or relax
  `script-src`/`default-src`) and points to `paidia headers --cdn`. The renderer frame takes
  the same two forms (`renderInFrame({ frame })`), without the hello probe. A frame still refuses
  to run unless `self.origin` is `"null"`.
- **Nothing is assumed of a CDN.** jsDelivr serves `.html` as `text/plain` (so a served frame
  fails there), and its CORS header is open, which `fetch(url, { integrity })` needs. Tested in
  `tests/embed.spec.ts` with a local origin that does the same: the escape tests (origin, cookies,
  storage, network, `parent`, `top`) for the served and the inline frame in three browsers,
  `about:srcdoc` under `frame-src 'none'`, a worker in an inline frame that cannot fetch (the escape
  package's attempts), a served frame document opened by itself that does nothing, and a tampered
  chunk, lazy chunk, index and frame document. The fixture builds the elements, the frames and two
  languages as npm packages (`tests/embed-prepare.ts`); `checks.embed` runs it, the dev shell's
  `embed` too.
- **Languages as npm packages.** `lib.mkLanguageNpm pkgs { package, name?, version? }`
  (`packages/build/npm-language.ts`): `package.json` (name default `@paidia/lang-<id>`, version
  and licence from the manifest) and `cdn/`, a one-package built directory with the framework's
  frame documents. `paidia site <out> <package>…` (new in the command; `site.ts` already
  did it as a script) takes such a directory beside built package directories, and by default the
  framework's own `cdn/` for frames and elements. `paidia frames <dir>` copies the frame
  documents; `paidia headers --cdn <url>…` prints `script-src` and `connect-src` for the
  prefixes (`--connect`, `--styles`, `--served-frames` add the rest): never `'unsafe-eval'`,
  `'wasm-unsafe-eval'` or `blob:`.
- **Parts.** `assemble --part-bytes <size>` (`mkLanguage`'s `partBytes`): a file over that size is
  stored as parts of at most that size; default 16 MiB, so no part nears a CDN's file limit
  (before: parts of 24 MiB over 25 MiB). A site still serves no file over 25 MiB (`verify`). A
  package with a file between 16 and 25 MiB gets a new manifest, so the languages repository's lock
  moves with this change.
- **Facts relied on (2026-12-05).** The module map is keyed by URL: a module script and a later
  `import()` of the same URL fetch once (the hash chain's premise; the browser tests hold it). An
  inline frame inherits the page's policy and a policy of `script-src 'self'` stops its script,
  so `hello` is the only sign. jsDelivr limits and its content types: D82.
- **Licence and breaks (the author, 2026-12-05).** `loader.ts` and its types are MIT OR Apache-2.0
  (the protocol layer's SPDX header; `REUSE.toml`, the tarball's `REUSE.toml` and
  `checks.license-headers` say so), and import nothing of the framework by relative path: it
  declares the table and `define.js`'s shape itself, and `chunks.ts` imports the table's
  types from it. `embed.js` bundles the elements (MIT OR Apache-2.0, D73). Breaking changes are
  allowed (no site or package outside the author's own): no shim or alias is kept for an old name,
  and each removal or rename is a row of `docs/migrating.md`. This package removes none; the part
  size default changes (a row).
- **Not here.** `embed-client.js` and `embed.html` (the framed embed);
  a languages embed with its table; publishing. `static.css` stays linked by the page (the author, 2026-12-05): it must arrive before first
  paint, and a `<link integrity>` beside the script does that.
- **Amended 2026-12-05: a served frame only from the page's own origin.** With
  `frames: "auto"` a page opens a frame by URL only when the elements' own directory (D68) is
  on its origin. From any other origin the frame is inline, from the pinned document; with no
  pinned document (`frameDocument`) the error is `frame-blocked`, naming the fixes. Before, a
  page with no pinned document served the frame by URL from any origin.
  `configure({ frames: <url> })` stays the site's way to serve copies from a host it names.
  Several sources still merge, and each package's blobs come from the index that lists it; its
  frames never do (D68). A language's npm package keeps the framework's documents, which a page
  opens only when that directory is its own default base on its own origin. Why: a page cannot
  check a document on another origin, since a fetch and the navigation are two requests and a
  hostile server answers them differently.
- **Amended 2026-12-05: `embed.js` reads one tag, in `<head>`.** It reads its `data-*` only when
  exactly one script in the document has its `src` and that script is in `document.head`;
  otherwise it configures nothing and logs why (`embedSettings` in `embed.ts`, tested with
  `embed.test.ts` and `tests/embed.spec.ts`). `data-frames` takes `inline` or `auto`; a URL is
  logged and left out, and a site that serves copies of the frame documents sets
  `configure({ frames })` from its own script (with no build, through `defineFrom()`).
  `data-sources` resolve against `location.href`, never `document.baseURI`. Before, the first
  matching tag in document order was read, its frames URL was passed on, and sources resolved
  against the base URL. Why: content placed in a page (Markdown, a comment) can add a tag with
  the same `src` to the body, or a `<base>` element, and the module map runs the script once
  whichever tag asked; a tag in the head is the site's own.
- **Amended 2026-12-05: the hash chain fails closed.** With a loader installed, the guard
  refuses a lazy import of a URL no chunk table lists, unless it is on the page's own origin
  (`ChunkError`, code `integrity`); before, it let the import go ahead unchecked. The checks sit
  on a global slot (`Symbol.for("paidia.checks")`), one map for every copy of the loader; the
  first table to list a URL keeps it. `defineFrom()` loads every module from the URL
  `chunks.json` came from after redirects, and `define.js` exports its own `import.meta.url`
  (`paidiaModuleUrl`, added by `chunks.ts`), which the loader compares with the table's
  directory and refuses on a difference. A `<link rel="modulepreload">` of a listed chunk
  without the table's `integrity` stops the load; the loader writes no preload itself, and
  `docs/hosts.md` says never to preload or import a chunk URL yourself. The build
  (`writeChunkTable`) fails on an `import(` not behind the guard (`loader.js` aside) and on an
  import of a file the table does not list. The guard wraps an `import(` whose specifier is a
  literal in `"`, `'` or a template literal without `${` (which minifiers write); a computed or
  interpolated specifier is left unwrapped and fails the build. Static imports are read
  wherever they sit on a line, since minified code is one line. Why: the module map is keyed by
  the requested URL and a module's lazy imports resolve against its response URL, so a redirect
  or a second loader copy made the guard miss, and the map answers a second load of a URL
  without reading `integrity`. Measured (2026-12-05, `tests/embed.spec.ts`): after a
  `modulepreload` without `integrity` of a changed chunk, a `<script type="module" integrity>`
  of the same URL runs the changed bytes in Chromium and Firefox; WebKit refuses it. Not
  closed: a CDN that redirects a module's request makes that module's static imports resolve
  under the redirect's directory, fetched without `integrity`; the `define.js` check sees it for
  `define.js` only, after it ran. Import maps with `integrity` would close it.

### D89. Vue, Svelte and Angular (2026-12-05)

The wrappers of D87 for the three frameworks left, from the same description of the elements
(`packages/element/api.ts`), each in the way its framework is written. Part of D78. Breaks nothing:
the exports are new.

- **One writer, three shapes.** `node packages/adapters/gen/write.ts --write` also prints
  `packages/adapters/vue/generated/components.ts` and `packages/adapters/svelte/generated/`
  (`Playground.svelte`, `PlaygroundOutput.svelte`, `PlaygroundItems.svelte`, a `.svelte.d.ts` for
  each, and `props.ts`); `gen.test.ts` holds each equal to the print, as for React. Angular prints
  nothing: it has no component (below). The printed files are `MIT OR Apache-2.0` with the
  generator's header; `REUSE.toml` lists `packages/adapters/{vue,svelte,angular}/**`. Biome's
  `noRestrictedImports` has an override per new directory (its own framework, the generated types,
  `paidia/element/define`, `paidia/loader`; no other framework, no `rxjs` outside Angular), and the
  React and Preact overrides now also refuse `vue/**`, `svelte/**` and `rxjs`.
- **Props keep the attributes' names, camelCased, in Vue and Svelte** (`readonly`, `storageKey`,
  `for`, `runTimeout`), not React's `readOnly` and `htmlFor`: that is how a Vue template and a Svelte
  element spell them, and neither framework has React's clash with `for` or `readonly`. In Svelte
  `for` is destructured as `htmlFor`, since `for` is reserved. An event `playground-x` is Vue's
  `@x` and Svelte's prop `onx`; `playground-change` is `@code-change(code, detail)` with
  `update:code`, and `oncodechange(code, detail)`. The other rules are D87's: the code is a
  `<pre><code class="language-x">` child unless the default slot or `children` is given (that is the
  static view, D80), `defaultCode` is the uncontrolled form, `code` is controlled (`v-model:code`,
  `bind:code`) with the page's own write not coming back as an edit (`by: "host"`), properties that
  are not text (`messages`, `playground`, `snapshot`, `items`) and the listeners are set after
  mounting, a state reached before the listeners is told once, no `style` (a `style` passed is
  dropped), `class`, `id`, `data-*` and `aria-*` pass through, and the definition is loaded in the
  browser only.
- **Vue.** Plain `defineComponent` with `h()`, so no template compiler runs in the package and a
  site needs no `isCustomElement`. `inheritAttrs: false`; props are declared (so text attributes
  render on the server) with `default: undefined`, which keeps an absent `Boolean` from becoming
  `false`. The component exposes `element`. `usePlaygroundState(model, pick?)` is a `ShallowRef`
  updated by `model.select()` and released with the scope; `useElementPlayground(ref)` takes a
  template ref of the component or of the bare element. **The templates are one static node.**
  `h("template")` cannot hydrate: Vue reads a real `<template>` element's content as the children
  of a conditional (`hydrateElement` takes `el.content.firstChild`), so hydrating the first
  version threw `Cannot read properties of undefined (reading 'includes')`. The `setup`, `prelude`,
  `tests` and `examples` markup is made with `createStaticVNode`, keyed by its text so that a change
  replaces it.
- **Svelte 5.** The components ship as source (the site's build compiles them; the export has the
  `svelte` condition), with a printed `.svelte.d.ts` each, because no `svelte-package` runs here;
  the generated imports of `.svelte` files end in `.js` (a shipped `.svelte` is not rewritten by
  `tsc`). `$bindable` `code` and `element`, `$props()` with a rest spread to the element, a
  `children` snippet as the static view. A boolean attribute is passed as `true` or not at all
  (Svelte sets a property that the element has, and `""` would switch it off). The templates are
  `{@html}` of escaped text: a `<template>` child made with text interpolation does not hydrate.
  `scope` carries `svelte-ignore a11y_misplaced_scope`. `state.ts` is plain TypeScript (no rune, so
  `tsc` compiles it): `playgroundState(getModel)` is a proxy of the snapshot whose reads make an
  effect or template follow it (`createSubscriber`, one per model), `elementPlayground(getElement)`
  gives the model once the element has made it, and `playgroundStore(model)` is a `Readable` whose
  `subscribe` calls `run` at once.
- **Angular: no component.** `[prop]` and `(event)` on the bare element with
  `CUSTOM_ELEMENTS_SCHEMA` do what a wrapper would, so `paidia/angular` is `index.ts` over
  `signal`, `effect` and `ElementRef`, compiled by `tsc`: `playgroundSignal(source, pick?)`,
  `elementPlayground(source)` (a signal of the model), `defineElements()` and the elements' types
  with their event maps (Angular types an element's events as `Event`; `event as
  PaidiaPlaygroundEventMap["playground-change"]` types a handler). **A getter of the model alone is not enough:**
  `playgroundSignal(() => pg()?.nativeElement.playground)` reads a property that is `undefined`
  until the element is defined and has made its model, and nothing would read it again; so `source`
  may be the model, the element or the `ElementRef`, and an element is waited for (`whenDefined`,
  `ready`). On a server there is no registry, and the effect returns at once. Generated standalone
  directives (`input()`, `output()`, for template type checking) are not built, as decided.
  Angular's template compiler gives a `<template>` child its children as child nodes, not as
  content, so the consumer binds `setup` and `examples` as properties; the code is the element's
  `<pre><code>` child.
- **The package.** Exports `./vue`, `./svelte` and `./angular` (`./svelte` with `types`, `svelte`
  and `default` conditions); `vue` (>=3.5), `svelte` (>=5) and `@angular/core` (>=20) are optional
  peers beside React and Preact. `npm.ts` copies the `.svelte` and `.svelte.d.ts` files, which `tsc`
  does not emit. `npm-check` reads an SPDX line that ends in `-->` (an HTML comment), lists
  `./svelte` as resolved but not loaded under Node, and the golden list and budget moved (main:
  813056 to 828416 bytes packed). `attw` skips `./svelte`, like the Astro component: Node16
  resolution has no extension for `.svelte`. The repository's dev dependencies gain `vue`, `svelte`,
  `@angular/core` and `rxjs`, which the adapters compile against (`tsc` and the npm build need
  them; none ships).
- **The consumers.** `tests/consumers/vite` has a Vue page (a single-file component) and a Svelte
  page beside React and Preact: Vite builds the clients and a server build of `src/server.ts`
  (what a framework's own build does), Node prints the HTML, `vue-tsc` and `svelte-check
  --fail-on-warnings` check the pages as a site's type check sees them. Vue and Svelte clients are
  built in development mode (the production build of neither reports a hydration mismatch, and the
  page's test fails on any console warning). `tests/consumers/angular` is an Angular project
  (`@angular/build:application`, zoneless, `outputMode: "static"`) that prerenders the page with the
  server renderer and hydrates it; Angular's build runs in the Nix sandbox. `packages.frameworks-site`
  joins both under `/react/`, `/preact/`, `/vue/`, `/svelte/` and `/angular/`;
  `tests/frameworks.spec.ts` runs the same four tests on each page in three browsers (the server's
  HTML has the code; hydration logs no warning, error or policy report and the properties are set;
  the controlled code round-trips from the page and from the reader; each event arrives and the
  output element follows). The Angular page needs `withNoIncrementalHydration()`: the default
  hydration writes an inline `<script>` (the event contract), which the page's policy refuses; and
  its bindings need the effect not to throw while rendering on a server (it did, on `customElements`,
  and left the page's text empty). Each page sets its own policy in a `<meta>` element, with no
  `style` attribute and no inline script, which `checks.frameworks` greps for.
- **Not built.** Nuxt, SvelteKit and Angular's server (not only prerender) were not run: a
  framework's server entry calls the same renderer the consumers do, but their routers and adapters
  are not exercised. Directives for Angular; `usePlayground(options)` (as in D87).
- **Facts relied on (checked 2026-12-05).** Vue 3.5.47, Svelte 5.60.2 (`createSubscriber` since
  5.7), `@sveltejs/vite-plugin-svelte` 7.3.3 (it forces `compilerOptions.dev` off while `NODE_ENV` is
  `production`, which Vite sets once for the process), `@vitejs/plugin-vue` 6.1.1, `vue-tsc` 3.4.0,
  `svelte-check` 4.7.9, Angular 22.3.2 with `@angular/build` and the CLI 22.3.0 (needs TypeScript
  `>=6.0 <6.1`), Vite 8.3.8; Svelte 5 `{@html}` hydrates when the server's hash matches. Each is a
  dependency of the consumers or a dev dependency of the repository, all MIT (`rxjs` is Apache-2.0),
  within the `.npmrc` gate's exception for releases before 2027; none is in the package's
  `dependencies`.
- **Tests:** `vue.test.ts` (server rendering of each component, the escaping, the slot, no
  handler or object prop in the HTML), `svelte.test.ts` (each printed component compiles for the
  client and the server with no warning, `playgroundStore`), `gen.test.ts` (the new files equal the
  print), `tests/frameworks.spec.ts` (60 runs: five pages, four tests, three browsers).

### D90. Marks, bands and compare (W11, 2026-12-06)

- **Notation** (`docs/fences.md`): the markers the fence grammar already resolved are now drawn by
  the editor too. `diff` and `bands` are fence flags and attributes (`<paidia-playground diff
  bands markers>`, also properties); a `diff` text's signs are stripped by `splitDiff`
  (`packages/protocol/diff-fence.ts`): `+` inserted, `-` deleted, a space kept, any other first
  character leaves the line whole. The element runs the after text; the static view keeps the
  signed text, so the page reads the same before and after the upgrade.
- **Editor**: `core/editor/markers.ts`, a lazy chunk (`editor-markers`) loaded only when marks,
  bands or removed lines are declared, over `EditorAdapter.decorate`. One field holds line marks,
  word marks, band marks and the deleted lines (block widgets that are no part of the document); a
  span maps through edits and a word mark is dropped when its text is gone. A gutter column of
  fixed width carries the labels, band numbers and signs, so the code's box never moves. A label is
  read before its line. The `plain` rung draws nothing.
- **Bands**: the `marks` feature (`bandsOf`) numbers the distinct source ranges of the outputs'
  items, in code coordinates, eight colours round; an output part (a code span, a graph node, a
  frame) matching a range takes the same class and number (`showBand`). Graph nodes take the
  colour only.
- **Compare**: `diff` feature (`core/diff.ts`, a Myers line diff capped at 1500 lines, beyond
  which the whole text is one change); `pg.diff(a, b)` and `pg.pin(output)`; the Pin control;
  `<paidia-output compare="pinned" | "<output id>" layout="unified" | "split">` over
  `view/compare.ts`. `previous` is not offered: a pinned result is explicit and costs no history.
- **Tokens**: `mark`, `ins`, `del` and `band-1` to `band-8` are tints of the hues, so every
  preset follows; forced colours draw outlines and signs. Catalogue keys for Pin and the compare
  texts are new.
- **Pay for use**: `marks` (with the fence reader), `editor-markers`, `diff` and `compare` are
  chunks of their own; no configuration without these features changes its files.
- **Weight on a page that uses none** (measured against the same tool on the base): the marks'
  tokens and rules (`marks.css`), the editor's marks controller and sheet, the bands' mapping
  (`view/bands.ts`), a `diff` host's after text (`element/diff-host.ts`) and the compare pane load
  on use, and the tokens of marks sit in `tokens-marks.ts` out of the editor's table. What stays
  eager is the attribute and property names with their checks, the model's and facade's
  marks/pin/diff API (loaders, empty snapshot keys), the Pin control's definition, the pane's
  calls that paint a band, the static sheet's word rules (they must precede the scripts), and the
  catalogue's seven texts: about 0.8 to 1.0 kB brotli per configuration, 1.4 kB with the embed and 1.7 kB with the wrappers (their extra shells), 75 B on the headless one.
- **Deviations from the brief**: regex markers are refused in Markdown and `upgrade()` as before;
  they pass only through the attribute. The removed lines have no syntax colour.

### D91. Input up front, copy and download (W12, 2026-12-06; amended 2026-12-06)

A playground can show fields for the input an output asks for, and two controls act on the code.

- **Amended (the author, 2026-12-06): the fields are opt-in.** They are the site's choice, and a
  playground keeps its look and height unless the page asks. The element's `inputs` attribute
  (present and empty: every field the selected output declares; or a list of `stdin`, `argv`,
  `options`), the model option `inputs` (`true` or that list), a fence's `inputs` flag and a block's
  `data-pg-inputs` (the one new Markdown name) ask. Without it: no field is drawn, `input` and
  `input-fields` never load, a run sends only the page's own `argv` (an `argv` feature of a few
  lines supplies it), and a stored or shared `Program.input` is neither applied nor written. With
  `inputs` and an output that declares none of the kinds asked: nothing is drawn.

- **Fields.** With `inputs`, an output that `takes` `stdin` or `argv`, or declares `options`, shows a
  text area, a line and a radio group per option, below the code (D106: never above it), for the
  selected output. `core/features/input.ts` holds the values (the snapshot's `input`, by output
  id, with the `kinds` the page asked for); the model loads it when a connection binds, `inputs` is
  set and an output declares input. There is no `setInput` on the `Playground`: the fields write
  through the feature. The view's fields are a lazy chunk (`view/input-fields.ts`, with their
  layout sheet, adopted by the root they are in), drawn once the feature holds values. Every run of the output (Run, a live output, Refresh) sends
  the values through a new hook of the engine clients, `inputs(output)`; a value the call of `run()`
  names wins; the model still sends only what the output declares (D84), so a step that does not
  declare `argv` never gets the reader's. `stdin` is sent when not empty, `argv` when it has a word,
  `options` only the choices made.
- **argv.** The field is one command line, split by `splitArgv` as a shell without expansion would
  (spaces, `'…'`, `"…"`, backslash; `core/argv.ts`); the worker gets the list. It starts as the page's own text:
  `argv` on the element, a fence's `argv` or a block's `data-pg-argv` (both already reach the element
  as that attribute; the model option is `argv`). It is never stored and never in a share link, and a
  program loaded from either leaves it as the page wrote it: no link or store can pass arguments.
- **Stored and shared.** `stdin` and the chosen options travel with the code as `Program.input`, by
  output id (the storage backends keep it as they keep `files`), and are written like an edit of the
  code. A program from a link or an adapter is cut to what a run may take (`cleanInput`: 16 outputs,
  8 options, protocol ids, `stdin` under 1 MiB of characters). `reset()` puts the page's `argv` back
  and clears the rest.
- **Copy.** `copy` copies the code (an output's text is not copied: the protocol's text form would load
  with the control and, in a bundler's graph, into every page). **Download.** `download` builds a store-only ZIP in the page (`core/zip.ts`:
  CRC-32, UTF-8 names, no compression, no dependency, names checked to be relative paths): the
  reader's code as the manifest's `project.main` (default `main` and the first extension) and each of
  `project.files`, fetched from the package's directory on the press and checked against their
  hashes. The file is named after the element's `title`, else its `label`, else the package id. It is
  hidden for a package from outside the site's sources (`LanguageInfo.foreign`, D109 row 9), for an
  output's own control, and does nothing without a press. Both act only on a trusted click, Enter,
  Space or `command` younger than 5 s (`controls/press.ts`); a call with no event, a script's event,
  or a test's synthetic one does nothing. They reach no worker and no remote.
- **Loading.** Both are lazy built-in controls: `control.ts` holds their names and `loadControl()`;
  the toolbar, `<paidia-control name="copy">` and `commandfor` buttons with `--copy` or `--download`
  load the chunk first. `modules.ts` rows `input`, `input-fields`, `control-copy`,
  `control-download`. The toolbar names them (`toolbar="run copy download"`); the default toolbar is
  unchanged.
- **Test.** `tests/input.spec.ts` (three browsers; the clipboard step only in Chromium, which grants
  the permission): fields below the code, `argv` from the attribute, stdin, argv and an option
  reaching the run of `echo`, `echo` without `inputs` (no field, no `input` or `input-fields` request, no stored input sent), the list form, Copy by a press and by `command="--copy"`, Download's file, a foreign
  package without Download, one axe scan over the fields and controls. Unit tests: the ZIP read back,
  `splitArgv`, the sources of each value, a stored program's input ignored without the feature,
  the controls' state.
- **Deviations from the brief.** Download fetches the package's project files on the press (the
  files are the package's, not in the page); Copy's acknowledgement ("Copied") is not drawn; the
  `<paidia-output>` pane has no fields yet (the playground's pane does); `--copy` did not exist
  and is added with `--download`.
- **What a language needs** (D84, no feature to negotiate): declare `takes` on the outputs that read
  input and `options` for the choices. An interpreter or a REPL-like runtime (a script language, a
  functional language with a toplevel) takes `stdin` and `argv`; a compiled language that builds and
  runs a program takes both on its run step; a checker or a proof assistant takes neither.
- **Size.** The brief's ceiling of 300 B per configuration for a page that uses none of it is not
  met. Measured with `configurations` (the same tool; main `c0a025d2` against this change; the echo
  fixture served whole, no page asks for fields): below-fold +535 B, upgrade +601, readonly-none
  +577, run +565, parts +603, plain +571, basic +524, full +539, headless +116, embed +853, wrappers
  +571 (React +730). The fields' sheet moved into the `input-fields` chunk, `setInput` went, the
  page's `argv` has a feature of its own, `cleanInput` is in the `input` chunk, and the goldens are
  main's. What stays eager, in brotli (element build, the same tool, about 20 B of noise between
  builds): `playground` +264 to +334, `control` +38, `messages` +33 (four keys), `shells` +12 (the
  attribute names `argv` and `inputs`), `controls` +11, `common` -19, `define` +1: 340 to 410 B.
  In `playground`: the view's path to a lazy control (`ready`, the drawn names) and its mount of
  the fields, the element's `argv` and `inputs` options and its `--copy`/`--download` commands and
  `title`, the model's trigger for the `input` feature, its `inputs` hook of a run, the load of a
  stored program's input and `foreign`, and the facade's loader rows and snapshot key: about 18 to
  50 B each, none larger. `control` is `<paidia-control>`'s lazy rebind and `title`. A page with
  `inputs` also loads `input` (1.0 kB) and `input-fields` (1.1 kB with the sheet); one with `argv`
  and no `inputs` loads `argv` (0.3 kB). Rows and ceilings: `controls` and `share` are back at
  main's, the wrappers' ceiling stays at 2100 (Preact's wrapper is 2008 B); new rows `input` 1100,
  `input-fields` 1100, `argv` 400, `control-copy` 300, `control-download` 1500.
- **Layout.** With `inputs` the fields appear below the code when the manifest arrives, as the tabs
  row does; they never move the code, and what follows them moves once (D80's "Not covered",
  D106's table). The echo fixture declares input and is served whole: no layout test moved, since
  none of their pages asks.

### D92. Cells that build on earlier cells (2026-12-05)

A page with several playgrounds of one language often means one program told in parts: the
second block uses what the first defines. Until now each playground was a program of its own.

- **The notation, one name in every layer.** The attribute `depends-on="a b"` (ids of
  playgrounds in the same root, as `for` looks them up), the element property `dependsOn`
  (the same string), the model's `dependsOn: (Playground | string)[]` (models, or ids looked up
  in `cells`), the option `id` and the Markdown fence word `depends-on=a`. The fence and
  `upgrade()` already carried it (D80, D86); the element reads it now.
- **The document is a chain** (`composeChain` and `dependencyOrder` in `packages/protocol/
  chain.ts`, MIT OR Apache-2.0, pure): the documents of the cells it builds on, in dependency
  order (a depth-first walk in the order they are listed), each once, then its own. Each is
  composed as its own document (setup, prelude, code, terminators) and closed by the manifest's
  terminator like a hidden part. `firstLine` counts them. Chosen over sending each dependency as
  a `context` file: a package then sees one ordinary document, so its diagnostics, hover and
  definitions know the definitions with no protocol change (the protocol stays as it is; `manifest`
  stays `1`). The editor, `precompute` (by the ids of a page's elements), the exercises harness
  and the model all call these two functions, so their line numbers agree.
- **The registry of cells** (`core/cells.ts`): a playground with an `id` is a cell in the
  `Cells` of its root, a `Document` or a `ShadowRoot` (`cellsOf(root)`; the element passes its
  own root, a model made by code gets the page's, or its `cells` option). The last playground
  to take an id holds it; a playground that goes lets go only of its own entry. Why per root:
  ids are unique per root, and `for` already resolves that way.
- **Errors.** A cycle, a dependency in another language (compared by the package's id, so an
  alias is its package, and only once both are loaded) and an id with no cell fail a run with
  `PlaygroundError` `dependency-cycle`, `dependency-language` or `dependency-missing` (the last
  is added to the first two: a missing id is not a cycle, and a cell that comes
  later is the usual case on a page). The message names the cells. `snapshot.usesError` carries
  it too and the view shows it below the code, where an output goes (`role="alert"`), so a reader
  sees it before pressing Run and nothing above the code moves. The cell that arrives later
  repairs it by itself.
- **Nothing runs by itself.** Running a cell runs its composed document once; the cells it
  builds on are text in it, not runs. A dependency's change marks the cell's outputs stale
  (`documentHash` covers the whole document) and a live `change` output follows, as for its own
  edit, nothing more. A cell that builds on foreign code (D105) is refused the site's `run()`
  until the reader presses Run on it, for the document as it is then.
- **In the editor.** The cells' documents are the prefix's new first part (`Prefix.uses`,
  `usesEnd`, `usesLines`): read-only, folded behind the prelude's one toggle (its count is
  both), the cursor stepping over them, line numbers counted from the code. The setup between
  them and the prelude stays hidden. The editor holds the prefix in its document and the server
  reads the document from it, so after 300 ms of quiet a change in a dependency is written into
  the dependents' editors in place (`Editor.setPrefix`): one transaction that replaces the used
  cells' range, outside the undo history (`Transaction.addToHistory.of(false)`), with the
  selection, scroll, folds and the toggle's state kept; a run waits for it. Hover and marks in
  the dependencies' text count as the setup's first line (they are not the cell's own).
  Alternative not taken: making the editor again, which loses the reader's undo history,
  selection, scroll and folds, and can flash.
- **Nothing shifts the code** (the rule of D106: nothing that appears, changes or leaves moves
  the code view). "Uses:" and its links (`snapshot.uses`; `part="uses"` and `part="uses-link"`)
  sit in the toolbar's own line beside the language, on one line, cut with an ellipsis if long,
  never wrapped; the static view reserves that line as it reserves the toolbar (D80), so a mounted
  view and a static one lay it out the same, whenever `snapshot.uses` resolves. Following a link
  scrolls to the cell and focuses it. Alternative not taken: a line of its own above the code
  reserved from the `depends-on` attribute; the toolbar needs no reserving. The fold's toggle
  line is the one case that needed it (2026-12-05, merged with D106): with `depends-on` set,
  known at first paint, the static view (`static.css`, `1lh` of padding), the Solid static code
  and the editor (`reserve`: a hidden block widget in the toggle's box, replaced by the toggle)
  keep that line free, so the code stays where it was when the first dependency resolves.
  Chain errors put the indicator in its problem state with the words of the line below the
  code (`playgroundActivity`).
- **Exercises harness.** A file `<cell>.depends-on` beside a cell, or `depends-on` in an
  exercise's directory, lists cell paths under `src`; the harness composes the chain as the
  host does. Why files: cells there are files with no markup of their own.
- **Not here.** The conformance kit's own examples (`examples[]` with `setup`, `prelude`) are
  one language package's checks and name no cells; `<paidia-output for>` shows an output of one
  model and needs nothing.
- **Tests.** Vitest: the pure functions (order, cycle, language, missing, terminators, layout
  agreement), the model (order, `firstLine`, staleness through two levels, every error and its
  repair, the foreign-code refusal, ids held and let go), code ranges, `precompute` and the
  harness; Playwright in Chromium, Firefox and WebKit (`tests/cells.spec.ts`: the fold and
  the read-only prefix, the document the echo package printed, staleness and a rerun, the
  errors and a cell arriving later, outputs computed at build time, the code box that does not
  move when "Uses" or an error shows or goes, and a dependent's undo, fold and box kept when a
  dependency changes).

### D93. The remote's page side (2026-12-05)

The page connects a playground to a remote the site operates (S2 of D71). Wire `.2` and the
supervisor's half (floors, maintenance, the control socket) are in D71's remote and
`docs/protocol.md` §8.4; this records the page.

- **The site names its remotes; nothing else does.** `configure({ remotes: { name: { url, ticket?,
  limits?, prefer? } } })`, or the one-remote form `configure({ remote: { … } })` (the remote named
  `default`; both naming `default` is a `TypeError`). `url` is `wss://`, or `ws://` to a loopback
  host; no credentials, query or fragment (a ticket goes in the hello, never a URL). `ticket` is a
  function that returns a fresh ticket per worker. `limits` lowers a jail's memory, CPU, wall and
  idle time (`hello.limits`, wire `.2` only; the remote takes the lower of this and its own, never
  below its floor). `prefer` is `"local"` (default: browser variants first, the remote for a worker
  that has none and after a browser failure) or `"remote"` (every worker there, the browser's
  variants as the fallback). The call is validated before anything changes and frozen with the
  sandbox (`sandbox-frozen` for another set). A name is lowercase letters, digits and `-`; `off` is
  taken.
- **The `remote` attribute is a name.** `off`, or a key of `remotes`; absent, the site's `default`
  if it has one. A URL, or a name the site lacks, is the error `remote-unknown` at the first run: it
  connects to nothing. `upgrade()`, `data-pg-*`, fences, `embed.js`'s `data-*`, a manifest, an
  index, a message and the URL cannot set it. A manifest's `workers[].remote` says only that a
  worker needs one and under which build; the page picks the place. No frame and no worker opens a
  socket: only the page's own `launch-remote.ts` does, at a run the reader asked for.
- **Consent is the reader's, once per playground.** `sandbox.consent` (default `"ask"`; `"site"`
  for a site that has told its readers elsewhere, D105). While a worker would run on the remote and
  the reader has not agreed, a press of Run is held back (`state.remote = { status: "consent", asks }`
  and the view's notice, below) and nothing is sent. The agreement is a run with `{ by: "reader",
  remote: true }`, which only the notice's button makes; a host's call (`run()` or `by: "host"`)
  with or without `remote: true` gets `remote-consent`, and an output that follows the code never
  starts the remote by itself. The agreement holds for that playground's engine until the page
  unloads (`pagehide` closes the sockets for the back/forward cache; the next press connects
  again without asking). The notice is in the output pane of the run that asked, never above the code (D106: nothing
  that appears or leaves above the code moves it); it names the host, moves focus to its button,
  and closes on Escape or Cancel. The e2e holds that the code's box does not move. (D125: where
  only the language server is on the remote, the question is its own, to check the code, and Run is
  not held.)
- **Placement is per worker** (`Engine.#placement`): a worker without a browser variant is on the
  remote, the others by `prefer`. The download counts the workers that run here. A remote that
  refuses or goes away (maintenance, full, a build it lacks, a closed socket) falls back to the
  browser's variants for the rest of the page's life where every worker has one, and says why
  (`fallbackInfo`); where one has none the run fails with the remote's error. Engines are
  per base, scope and remote name (`registry(base, scope, remote)`), so playgrounds that send
  code to different places share none.
- **The launcher** (`core/launch-remote.ts`, one socket per worker): offers `paidia-remote.2`
  then `.1`; hello with the package id, the manifest's build (sha256 of `manifest.json` as read, or
  `index.json`'s hash), the worker, the ticket, and the limits on `.2`; `queued` frames become
  `state.remote.status = "queued"`; ready at the welcome; binary frames, a welcome of another
  version than the handshake's and a message over the welcome's `up` limit end the worker.
  Close codes map to `RemoteRefusal` (`remote-refused`, `closeCode`, `word`, `retrySeconds`) and,
  for a connection that never opened, `remote-failed`; a reason outside the wire's word list is
  never shown. A page without `crypto.subtle` and an `index.json` that pins no hash has no build to
  name: `remote-unavailable`. Start timeout 30 s, or the worker's `remote.startMs`.
- **Loaded on demand.** `launch-remote.ts` is a lazy chunk (6.0 kB, budget 6100), fetched when the
  first worker goes to a remote (`EngineRemote.launcher()` is async); a page with no remote never
  loads it, and the model tells a refusal's `retrySeconds` by shape, not by importing its class.
  What `define` and `index` still carry is `configure`'s validation of `remotes` (it must throw at
  the call): measured 2026-12-05, `define.js` 5177 B (budget 4250 to 5200), `index.js` 14283 B
  (13500 to 14300), `lsp-session` 120643 B (120000 to 120700; it holds shared modules).
- **Codes.** `remote-unknown`, `remote-unavailable`, `remote-consent`, `remote-refused`,
  `remote-failed` join `ErrorCodes`.
- **Operators.** `docs/remote.md` (limits a page may lower, maintenance and drain),
  `docs/hosts.md` (`connect-src` for the remote, `paidia headers --connect`), `docs/sandbox.md`
  (consent, `remotes`). `checks.remote-vm` gains the lowered limit, the refused raise, the floor
  and drain, each wait a poll with a deadline instead of a sleep.
- **Departures.** The brief's `RunOptions.connection` is not built: the state carries `remote`
  instead. The launcher is chosen by the registry, not by `Engine` options alone, so a test
  injects one with `EngineOptions.remote`.
- **Facts (2026-12-05).** `WebSocket` takes the subprotocol list in preference order and the
  server's pick is `ws.protocol`; Chromium, Firefox and WebKit give the same close codes (the e2e
  runs the three). A `ws://127.0.0.1` socket from an `http://127.0.0.1` page is not mixed content.
- **Tests.** `launch-remote.test.ts`, the config, engine and model tests; `tests/remote.spec.ts`
  on the host with no headers in three browsers (consent, Cancel, one socket, `remote-unknown`,
  no socket without a name, maintenance, the code's box fixed while the notice shows and leaves);
  `tests/embed.spec.ts` (the embed, with a `remote` attribute, `data-remote`/`data-remotes` on its
  script, `data-pg-remote`, the URL and a message, opens no socket in three browsers, A1);
  `checks.remote-vm`.

**Amended 2026-12-05 (D109 row 22, the author's approval).** `consent` defaults to `notice`:
the framework's Run reads "Run on {host}" until the reader has sent to that host from the page,
and a trusted press through an element that shows the host sends; any other press gets the
question; foreign code always does. `by: "reader"` and `remote: true` on `run()` give way to the
reader's event. `ask` and `site` stay. Built by W6 and W9 (D108); until then `ask` is the default.

### D94. The server's requests as keys and controls; degradations (2026-12-06)

The language-server session already answered hover, completion, definition and diagnostics.
It now carries the other editor requests, each gated by what the server declared.

- **Keys and controls.** F12 definition, Shift-Alt-F format (the selection through range
  formatting where the server has it), F2 rename, Shift-F12 references, Mod-. code actions,
  Ctrl-Shift-[ and ] fold and unfold. The toolbar has `format`, `rename` and `code-actions`
  (`paidia/controls`, `serverControl`): hidden with no server or without the capability,
  disabled while the server is not ready or the document is read-only. Hiding and showing
  never moves the toolbar's line (D106).
- **Resting requests.** Document highlights (read and write kinds, two tokens) after 250 ms at
  rest, folding ranges after 500 ms; there is no fold gutter, so nothing shifts the code.
- **Rename** asks the prepare step first, so the input opens on the server's placeholder, and
  a refusal says so. Rename, references and code actions are panels over the cursor
  (a text input and listboxes), keyboard-first, in the lazy `refactor` chunk, loaded on use.
  Their words are the editor's phrases, translated.
- **Edits** from a server go through one path (`applyEdits`) with the event `input.rename`,
  `input.fix` or `input.format`; provenance is unchanged by them: foreign stays foreign.
- **Degradations.** `lackedFeatures(manifest, variantIndex)` (protocol) names the host
  features the first variant declares and the running one lacks. The `degradations` feature
  loads only when something is lacking; the pane says it once above its output, and the
  snapshot's `degraded` lists the names. `docs/browsers.md` records, dated, what each of the
  three browsers passes; in the builds measured none degrades, so the test removes JSPI.
- **Conformance kit.** The session's diagnostics check waited a fixed time and failed under
  load on a slow server (the Rust template, run in parallel). It now waits for the first
  non-empty diagnostics at the session's version, up to its patience; a test with a server
  that answers late holds it.
- **Cost.** `editor-refactor` and `degradations` are rows of `modules.ts`; `editor-lsp` grew
  (highlights, folding, keys). A page without a server downloads none of them.

### D103. The translation rework (2026-12-05)

Amends D81. A review of the comparable libraries (Shoelace and Web Awesome, Video.js 10, Lit
Localize, Vaadin, CodeMirror; the Unicode, Weblate, MDN and TC39 pages named below, all read on
2026-12-05) kept D81's design and found these gaps: the translators' notes lived in comments only
a developer reads; a catalogue was found by cutting subtags off (`zh-TW` never reached
`zh-Hant`); the generated text carried no `lang` or `dir` of its own; the editor read its
language once; the renderer frame's one sentence was English; nothing checked a translation
beyond its keys and placeholders.

**Kept from D81.** A flat typed record, `{name}` placeholders, plural suffixes chosen by
`Intl.PluralRules`, no parser, English built in, catalogues as hash-checked JSON read as data,
key-by-key fallback to English, the page's language and never the browser's. Why no MessageFormat 2
runtime: the specification is stable (UTS #35 part 9, CLDR 49, 2026-10-21), but the TC39
`Intl.MessageFormat` proposal is at Stage 1 (last change 2024-02), so no browser has it; the
reference runtime is a library of tens of kilobytes; Weblate, Crowdin, Lokalise, Phrase and Pontoon
list no MF2 format; plural suffixes are what every tool reads. The door stays open: the translator
makes text through one internal function `(key, params) => string` (`Formatter` in
`core/i18n.ts`), so a catalogue that declares another syntax later can select another formatter
without a change of keys. Revisit when `Intl.MessageFormat` reaches Stage 2.7 and Weblate or
Crowdin lists MF2.

**Translator files are generated** (`packages/core/locales-gen.ts`, `--write`, a test holds them
equal, like the themes and the schemas), into `locales/` at the repository root:

- `en.json`: the English catalogue as flat JSON, plurals as `_one`/`_other` (the i18next v4 layout;
  Weblate, Crowdin and most tools read it), with the metadata `$lang`, `@name`, `@dir` first. A
  translation is a copy named `<tag>.json`.
- `en.notes.json`: for each key its note, its longest text, its `{names}` (a plural's `{count}` may
  be said in words, so it is not required) and the Weblate flags that follow (`max-length:N`,
  `placeholders:"{a}":"{b}"`).
- `en.po`: the same as monolingual gettext: `#.` notes, `#,` flags, plural families as `msgid_plural`
  with `Plural-Forms` for English. A translator may use either file.

The notes are the comments above the keys of `Messages`; `@max N` at the end of one sets the limit
(the toolbar's buttons, which have room for little); any other key may be about twice the English
text, at least 40 characters. Weblate reads flags from the translation file itself (its
documentation, checked 2026-12-05); native per-key descriptions it has for gettext PO but not for
flat JSON, which is why the notes file and the PO export exist beside the JSON. The directory: the
files are data a person edits and a tool reads, not code of a package, so `locales/` at the root
(i18next's and Weblate's usual place), replacing the `packages/locales` D81 named; `paidia/locales/<tag>`
still builds from it, and `en.notes.json` is never a catalogue.

**The catalogue is found by CLDR's rules** (`localeChain` in `core/i18n.ts`):
`new Intl.Locale(tag).maximize()` supplies the script, then language-script-region,
language-script, language-region, CLDR's parent, the language, then English. The tags that CLDR
connects without a script are a small table: an `es-` region other than `ES` to `es-419`;
`pt-AO`, `-CH`, `-CV`, `-FR`, `-GQ`, `-GW`, `-LU`, `-MO`, `-MZ`, `-ST`, `-TL` to `pt-PT`; `zh-HK`
and `zh-MO` to `zh-Hant`; the language `no` to `nb`, `iw` to `he`. A page that says `zh` reads
`zh-Hans`; a script already in the tag is kept (`sr-Latn`). The script comes from the tag's
own language and region, not from a catalogue found, so `pt` does not pick up a `pt-BR` file.
Ship `zh-Hans`, `zh-Hant`, `pt-BR` and `pt-PT` as files of their own. RFC 4647 "lookup" (truncation,
what D81 did and Shoelace and Video.js do) lacks the script step; there is no
`Intl.LocaleMatcher` in the platform, and `Intl.Locale.maximize()` is in every browser.

**`lang` and `dir` of the view.** A catalogue names its direction (`@dir`, else what CLDR says of the
language) and its own name (`@name`, for a language switcher). A translator reports `lang`, the
language its texts are in (the closest catalogue's, else `en`), and `dir` for it. The view's root
(`<Playground>`, `<PlaygroundOutput>`, `<PlaygroundItems>`) sets `lang` and `dir` only when that
language differs from the page's (same language and script is the same: `pt` and `pt-BR`). A
page with `lang="fr"` and no French catalogue shows English, and says `lang="en"`: a screen reader
then reads English with an English voice. The view reads the page's language from its
parent, never from itself, since its own `lang` would feed back.

**Formatting.** Every `Intl` formatter (numbers, lists, plural rules, durations) takes one tag,
`Translator.locale`: the tag asked for when a catalogue speaks that language (so `de-CH` formats Swiss
numbers with German words), else the texts' (English words get English numbers; D81 formatted
them in the asked language, so a French page without a French catalogue read "2,8 MB"). Durations
use `Intl.DurationFormat` where the browser has it and the catalogue has no `durationSeconds` or
`durationMinutes` of its own; English keeps its own texts so that it reads "1 min 5 s" in every
browser. `Intl.DurationFormat` is Baseline newly available since March 2025 (MDN, 2026-12-05); the
two catalogue keys stay as the fallback until Baseline calls it widely available, thirty months
later, **September 2027**, and go then (or sooner if the author moves the browser floor).

**Checks.** `checkCatalogue(c, { maxLength })` names: an unknown key, a text that is no string,
markup (a tag or a character reference), placeholders that differ from English's, a text over its
key's limit (in code points, from `en.notes.json`), a `$lang` that is no tag, a `@dir` that is not
`ltr` or `rtl`, and a plural family that lacks a category its language uses
(`Intl.PluralRules(tag).resolvedOptions().pluralCategories`: Arabic has six, Japanese one).
`catalogueWarnings(c)` reports what does not stop a locale shipping: a missing key, a text equal to
English's in another language (a text of placeholders and signs only is exempt), no `@name`. D81's
`complete` option is gone: a partial locale ships, falling back key by key. The pseudo-locales are
generated by `core/testing-locales.ts` and are never files (a test holds `locales/` to that): `en-XA`
(accented letters, vowels repeated for about 40 % more length, in brackets) and `ar-XB`
(English in Arabic letters, right to left, six plural categories). `tests/i18n.spec.ts` shows a
playground with every toolbar item in each, at 1100 and 420 pixels, and fails when a toolbar or status
text is cut off or sticks out of the playground or the page, in the three browsers.

**The editor and the frame.** The editor's own words are CodeMirror's "phrases" (the English text
of each, `EditorState.phrases`); seven can be reached in our editor (`Control character`,
`Completions`, `Selection deleted`, `close`, `New name`, `rename`, `Reference list`), now message keys
(`phrase…`) mapped in `core/editor/phrases.ts`. They sit in a compartment together with the
field's accessible name, and the editor follows its host's language and the page's catalogues (a
`watchLanguage` and an `onLocales` listener), so a switch of `<html lang>` or a fetched catalogue
applies at once; the editor's host was read once before, at its creation. A caller that
passes its own translator (`text`) keeps it and may replace it with `setTranslator()`. The renderer
frame, which has no catalogue and fetches nothing, gets its one sentence (`couldNotDraw`, with a
`{message}`), its `lang` and its `dir` in the `render` message (`frameTexts` in
`frame/messages.ts`, strict), in the language of the view that shows the output; a switch draws the
frame again.

**Size.** The runtime in the element's first chunk (`localeChain`, the metadata, the formatter seam,
the editor's phrases follow) grew by a little: see `packages/element/modules.ts`. The checks
(`catalogueWarnings`, `categoriesOf`) are not imported by the page.

**Licence (the author, 2026-12-05).** `locales/**` is `MIT OR Apache-2.0` (D73 amended): the
catalogues mirror the permissive `packages/protocol/messages.ts`, so another host or a language
package may reuse the translations. `REUSE.toml` covers the JSON files; the generated `en.po`
says it in an SPDX header; the npm package's own `REUSE.toml` marks `locales/**` the same. A
translation is contributed under it. The permissive layer's rule of importing no other package
does not apply to data. The generator `core/locales-gen.ts` is MIT OR Apache-2.0 like the rest.

**Not done here.** The real translations (`zh-Hans`, `ja`, and the rest): each is its own task, checked
by a reader of that language. Lazy catalogue files and a language switcher are D69's open items.
`Intl.RelativeTimeFormat` is not used: no output shows an elapsed time ("5 minutes ago").

**Facts relied on (checked 2026-12-05).** UTS #35 part 9 (MessageFormat 2) stable in CLDR 49
(2026-10-21); TC39 `proposal-intl-messageformat` Stage 1, last update 2024-02; Weblate: native
descriptions for PO, XLIFF 1.x, ARB and a few more, not for flat JSON; its `max-length`,
`placeholders`, `plurals` and `same-plurals` checks; flags may be set in the translation file;
`Intl.DurationFormat` Baseline 2025; `Intl.Locale.prototype.maximize()` in every browser;
CodeMirror's `EditorState.phrases` is an object from the English phrase to its translation, and
a missing entry means the original; Shoelace requires `lang` on the component and shows the
fallback `es-PE`, `es`, `en`; Video.js 10 derives `dir` from `lang` unless set and falls back the
same way.

**Amended 2026-12-06 (the author: "you can ship the translations if you have an independent
subagent verify correctness").** A catalogue ships once an agent other than its translator has
checked every message: meaning, tone, the `@max` limit and the placeholders, from the English
text and its note alone, never the translator's reasoning. This replaces a native reader's
review. `checkCatalogue` still holds every shipped catalogue complete.

### D104. The name Paidia (2026-12-05) *(the author's)*

The project is **Paidia** (Greek for play), the author's choice of 2026-12-05. It replaces the
names `code-playgrounds` (the project and the npm package), `playgroundkit` (the GitHub
organisation) and `playgrounds` where that named the product. Amends D72; the other decisions
now use the new names.

- **Where it lives.** The GitHub organisation is `paidia-dev`, since `paidia` is held by another
  account: `paidia-dev/paidia` (the framework, was `playgroundkit/code-playgrounds`),
  `paidia-dev/languages` (was `playgroundkit/languages`) and `paidia-dev/paidia-dev.github.io`
  (the site, https://paidia-dev.github.io). GitHub redirects the old addresses only until someone
  claims the old organisation's name, so every reference moved at once.
- **npm.** The package `paidia` (entries `paidia/…`, was `code-playgrounds/…`), the scope
  `@paidia` (`@paidia/protocol`, `/worker`, `/remote`, was `@code-playgrounds/…`), and a
  language's package `@paidia/lang-<id>` by default (`lib.mkLanguageNpm`, was
  `@playgroundkit/<id>`). Both names were free on 2026-12-05; the author creates the npm
  organisation `paidia` before the first publish. Why `lang-`: the framework's packages and the
  languages' share one scope, and the prefix keeps a language's id from meeting a package of the
  framework.
- **Cachix.** The cache is `paidia` (organisation `paidia-dev`, public, signed by Cachix), key
  `paidia.cachix.org-1:8nN9nLJeh2GZU7xmBZT16aSqcBaI2wGMNZHVew72TIM=`; the cache `playgroundkit`
  is deleted. This repository names no cache; the languages' and the site's CI do.
- **The elements are `<paidia-playground>`, `<paidia-output>` and `<paidia-items>`** (were
  `<code-playground>`, `<code-playground-output>`, `<code-playground-items>`), their classes
  `PaidiaPlayground`, `PaidiaOutput`, `PaidiaItems`, their types `PaidiaPlaygroundElement`,
  `…Attributes`, `…EventMap`, `…Properties`. Why: a custom element's name is global to the page,
  and a library prefixes its elements with its own name (Polymer's advice: the prefix names the
  vendor; NVIDIA's `nve-`, Vivid's `vwc-`, PatternFly's `pf-`). `<code-playground>` is already
  defined by two public npm packages (`@ui-js/code-playground`, `@profpowell/code-playground`;
  the author's search, 2026-12-05), and beside either the shell's `if (!customElements.get(tag))`
  would leave ours unregistered, with no error. The output and items elements drop the word
  playground: the prefix says whose they are. The React and Preact components keep `Playground`,
  `PlaygroundOutput` and `PlaygroundItems` (a module's exports, not global names). The
  implementation chunk is `playground.tsx`, beside `output.tsx` and `items.tsx`;
  `element/code-playground.js`, the one-file alias of the old script tag, is removed, not renamed.
- **"playgrounds", case by case.** Where it named the product, it is `paidia`; where it is the
  plain noun for the thing, it stays.
  - Renamed: the command `paidia` (was `playgrounds`: the npm `bin`, the dev shell, the kit's
    wrapper); the default base a site serves the directory at, `/paidia/` (Pagefind's `/pagefind/`
    is the precedent); the flake module's options `perSystem.paidia.*` and its keys
    `paidia/flakeModules.default`, `paidia/language/<id>`; the consuming flake's input, `paidia`
    in every example; `services.paidia-remote`, its units, the binary `paidia-remote` and the
    derivations `paidia-remote`, `paidia-remote-world`, `paidia-seccomp.bpf`, `paidia-kit`,
    `paidia-engines`; the formats' identifying members, `index.json`'s `"paidia": 2`, the remote
    wire's `paidia: 1`, its subprotocol `paidia-remote.1` and `GET info`'s `"paidia-remote"`; the
    schemas' `$id` base `https://paidia.invalid/schemas/`; the root `package.json`'s
    `paidia.version` and `paidia.protocolVersion`; a site's npm link directory `.paidia`
    (`file:.paidia`); `PAIDIA_SECCOMP` and `PAIDIA_BWRAP`; the reader's store (the IndexedDB
    database `paidia`, the key prefix `paidia:`); the names of the Astro integration, the Vite
    plugin and the Sätteri plugin; the Caddy matchers `@paidia<n>`, the `_headers` section comment and
    the console's prefix `paidia:`.
  - Renamed with the package: the cascade layer `paidia` (`paidia.static`, `paidia.themes`),
    `virtual:paidia`, and the global registries' keys `Symbol.for("paidia.styles")`,
    `"paidia.messages"`, `"paidia.guard"`.
  - Kept: `lib.mkPlaygrounds`, `lib.checkPlaygrounds`, `packages.playgrounds`,
    `checks.playgrounds*` and the derivations `playgrounds` and `check-playgrounds` (a flake
    output keeps its name unless the name is an old one; these say what they build, a directory
    of playgrounds); "a playgrounds directory" in prose, `PLAYGROUNDS_DIR`,
    `PLAYGROUND_PACKAGES`, `remarkPlaygrounds`, `rehypePlaygrounds`, `satteriPlaygrounds`,
    `playgroundsPlugin`; the `playground-*` events, the protocol's `playground/*` methods and
    `<Playground>`; the generic `pg-` prefixes (`data-pg-*`, the `pg-` classes, `--pg-*`,
    `?pg-*`); the files `modules/playgrounds.nix` and `modules/dev/playgrounds.nix`.
  - Why the formats' members too: each names its format, as `jsonrpc` names JSON-RPC's, and a
    member named after a former name reads as a leftover. Nothing outside the author's projects
    reads them yet, so the version numbers stay.
- **The marks** draw the name `paidia` and the organisation line `paidia-dev/`; the files are
  `paidia.svg`, `paidia-horizontal.svg`, `-horizontal-dark.svg` and `paidia-dev.svg`, and
  `--all` adds the site's social preview to the framework's and the languages' (D72).
- **Breaks.** Every name changes at once and no alias is kept (no site or package outside the
  author's own; D88). Edits a reader saved under the old store names are not read.
  `docs/migrating.md` has the sed lines for a language package, a site and an operator. The old
  names appear only in this decision, in `docs/migrating.md` and in `changes/rename-paidia.md`.
- **Not here.** Git history keeps the old names: rewriting it needs a force-push, which only the
  author decides. The languages repository and the site follow in changes of their own, with
  their locks moved to this repository's.

### D105. Sandbox levels (2026-12-05) *(the author's request; waves 1 and 2 built)*

A site may opt out of part of the sandboxing, in levels, while the default gets no worse. The
default stays the only level built; `network` and `renderers` are switches on it (wave 2); the rest is designed here and not built. Amends D5 to D7
(the default is what they say, unchanged) and D71 (`consent` moves under `sandbox`).

**The design.**

- **One setting, from the site's own script only:**
  `configure({ sandbox: { level, network, autorun, consent } })`, plus the same values as build
  flags so the headers match. Unset is the default, byte for byte.
- **Three levels, by where code runs,** strictest first: `cross-site` (the frame served from a
  host on another site), `frame` (the default: `<iframe sandbox="allow-scripts">`, opaque
  origin, `blob:` workers, served or inline), `page-origin` (no frame: dedicated workers on the
  page's origin from `worker/<policy>/<hash>.js`, each under a policy of its own response
  header; frames remain for foreign code and renderers).
- **Two switches beside the level.** `network` lists the origins programs may reach (default
  none): exact origins, `https://…`, `wss://…`, `http://localhost` and `http://127.0.0.1`; the
  value refuses `*`, a bare scheme, `'self'`, `data:`, `blob:`, a path, a query and credentials.
  It adds `connect-src <list>` to the frame's policy (meta and header) or the worker's header;
  the world's `fetch` passes a listed origin to the browser's with `credentials: "omit"` and no
  referrer; a listed origin can also supply code, so docs say to list only hosts trusted to
  serve code. `autorun` lets the page's own code run once when shown, only while the code is
  the page's original (not stored, linked or edited), never when `saveData` is on; an attribute
  alone does nothing and fences and `upgrade()` drop it.
- **`network: ["*"]` is not offered.** A list is reviewable and verifiable; `https: wss:` can be
  added later if the author wants it.
- **Foreign code always runs at the default.** A share link, another user's stored program, a
  collaborator's `applyChanges` and `embed.html` run in a `frame` engine of its own, with no
  network and no autorun, whatever the page's level. On a default page it runs as today. That one
  rule removes self-XSS through prefilled links at every level, and share links keep working.
- **The site's `run()` of foreign code waits for the reader, at every level.** It was the one
  gap in the default: `run()` is `by: "host"` and a page that called it on load ran a link's
  program with no reader action. Wave 1 closes it.
- **Never, at any level:** `allow-same-origin` on any frame, `'unsafe-eval'` or
  `'wasm-unsafe-eval'` in a page's policy, code on the main thread, a level from content, a
  manifest, an index or the URL, a `SharedArrayBuffer` requirement.
- **The names** are `level` (`cross-site`, `frame`, `page-origin`), `network`, `autorun`, and
  `consent` (the remote's waiver, moved from `configure({ consent })` so that every switch that
  lowers a protection sits under one key a reviewer can search for).
- **Interlocks at run time,** each beside the frame's `self.origin === "null"`: the frame sends
  its document's policy in `listening` and the page refuses another (`sandbox-mismatch`, built);
  `page-origin` fetches the worker script and requires its `Content-Security-Policy` header to
  equal the expected one (`sandbox-headers`); `cross-site` requires a frame host on another
  registrable domain, refuses `frames: "inline"` and the `auto` fallback (`sandbox-site`), and
  `verify` checks the exact domain against the Public Suffix List. `index.json` records the
  build's `sandbox` as data; the core compares it with `configure`, raises `sandbox-mismatch`
  on a difference and never adopts it (a page merges indexes from third parties, D88).
- **A manifest may ask, never grant** (optional, later): `variants[].network`, intersected with
  the site's list. A package must still work, degraded, without it.
- **What each level changes:**

| | `cross-site` | `frame` (default) | `page-origin` |
|---|---|---|---|
| Workers run | `blob:` workers in a sandboxed frame served from another site | the same, frame from the site or inline | dedicated workers from the page's origin; no frame |
| Origin of the code | opaque | opaque | the page's |
| Storage | none | none | the origin's IndexedDB, Cache Storage, BroadcastChannel, Web Locks; no cookies |
| Network | `network` only | `network` only | `network` only |
| The page's policy gains | `frame-src <frame host>` | nothing | `worker-src 'self'`, never an eval source |
| Host with no headers | allowed | allowed | refused: a worker's policy comes only from its header |
| Needs | a second registrable domain serving `frame/` | nothing | a host that sends headers |

- **Threat model, in short.** At the default and at `cross-site` a program is contained: it can
  neither send nor store. With `network` the reader's own code, and a third-party package's, can
  send what it sees to a listed host (do not lower on pages that show strangers' Markdown). At
  `page-origin` a pasted program reads and changes the origin's IndexedDB and Cache Storage (so
  what a service worker serves) and messages the site's tabs; use it only on pages whose code is
  all the site's. Residual risks the docs state: self-XSS by pasting at `page-origin`; a listed
  origin that serves code anyone can upload; renderer side channels (below); Spectre in the
  page's process at `page-origin` on a cross-origin-isolated page.
- **Rejected:** `allow-same-origin` on any frame (the pair lets the frame remove its own sandbox;
  from another site it trades the opaque origin for storage shared by every program run there);
  code on the main thread; a level per element, scope or fence (attributes and fences can come
  from strangers, and engines are shared by language and scope); the level in `index.json`, a
  manifest, `embed.js`'s `data-*` or the URL; a confirmation before foreign code runs with more
  (a dialog is social-engineerable); credentialless frames (Chromium only, no gain); storage as
  a level (a store the page brokers, namespaced and capped, is a separate decision).
- **Stricter than today, decided.** A deny-all `Permissions-Policy` on frame documents (built);
  policy report and interlocks (built); an integrity pin on every package source, required at
  lowered levels and a warning at the default; Trusted Types on the page is the site's to turn on
  in its own policy; COOP is a line in `docs/hosts.md`, cross-origin isolation only for
  `page-origin`. `shared-memory`, a probe for `SharedArrayBuffer` that changes D7, comes only with
  `page-origin` on a cross-origin-isolated page and always with a fallback variant, and only when
  the author approves it.
- **Build order:** wave 1 groundwork and default hardening (built); wave 2 `network` (policies
  with a list, the world's pass-through, inline composition, headers, `site`, `verify`,
  `headers --cdn --network`, integrity, the build flags in the Astro and Vite integrations and
  `mkPlaygrounds`; `sandbox.renderers`); wave 3 `autorun`; wave 4 `cross-site`; wave 5 `page-origin`, last and behind
  its own approval. Each wave adds its escape table in three browsers.

**Wave 1, built.**

- **Provenance** (`core/playground.ts`, `core/storage.ts`): `page`, `reader` or `foreign`, a field
  of the snapshot. The site's `code` and `reset()` make it `page`; the reader's typing makes it
  `reader`; a share link, a storage entry marked foreign and a non-empty host change
  (`applyChanges`) make it `foreign`, which stays until `reset()`, the site's `code` or the
  reader's edit. A host `run()` of foreign code is refused with `foreign-code` until the reader
  has run the same code text. A storage entry carries the mark.
- **`configure({ sandbox })`** accepts only the default and `consent` (`"ask"` or `"site"`); a
  `level`, `network` or `autorun` is a `TypeError` naming the value. It is read from nothing
  else: unit tests (`core/config.test.ts`) hold a fence, `data-pg-*`, element attributes,
  `embed.js`, `index.json`, a manifest, a message, the URL and storage. Frozen when the first
  engine starts: a later change throws `sandbox-frozen`. `?pg-lsp=session` is removed; tests
  call `configure({ lsp: "session" })`.
- **The frame reports its policy.** `listening` carries a `policy` string, the document's own
  `<meta>` policy; the page compares it with its kind's (`frame/policy.ts`, the policies moved
  out of `build.ts`), exactly but for the script's one hash, and refuses another with
  `sandbox-mismatch`. The renderer frame reports it the same way and the host removes a
  mismatching one.
- **Error codes** moved to `packages/protocol/error.ts` (`PlaygroundError`, `ERROR_CODES`), with
  `foreign-code`, `sandbox-frozen` and `sandbox-mismatch` added; `snapshot.ts` re-exports them.
- **The escape suite as tables.** `tests/packages/escape/expected/<level>.json` says what each
  attempt comes to (`blocked`, or `frame-only` for IndexedDB and Cache Storage, which WebKit
  opens inside the frame's own opaque origin and the page never sees). `frame.json` is the
  assertions as they were, and changes only with the author. `tests/sandbox.spec.ts` runs every
  level; `tests/embed.spec.ts` reads the same table.
- **Renderer frames, measured** with a hostile renderer package (`tests/packages/escape-renderer`)
  and a UDP and a TCP listener on the machine's external address, with full headers and with
  none. Result (2026-12-05, Chromium, Firefox and WebKit as the dev shell's Playwright ships
  them): the frame is a document, and CSP does not govern WebRTC in any of the three, so a
  renderer could send STUN requests to any address; fetch, WebSocket, images, `window.open`, top
  navigation and nested frames were blocked by the policy in all three; `rel=prefetch` showed
  nothing; **WebKit opens a TCP connection for `rel=preconnect` whatever the policy says.**
  Mitigations: the renderer frame deletes `RTCPeerConnection` and its relatives before the module
  runs (its policy already refuses nested frames, the other way to a fresh realm); the built-in
  `text/html` renderer drops `<link>` through a template. Adding `connect-src 'none'` and
  `X-DNS-Prefetch-Control` did not stop WebKit's preconnect and were not kept. **Open:** a
  package's own renderer in WebKit can still cause one TCP connection (a host and an address, no
  data) with `<link rel=preconnect>`; nothing in a header or meta tag closes it. A site that
  cannot accept that sets `sandbox.renderers: "built-in"` (built in wave 2). `rel=dns-prefetch` cannot be seen from a test server, so it is
  unmeasured.
- **A deny-all `Permissions-Policy`** on frame rules (`packages/headers`, 38 features, only names every tested engine accepts: an unknown one is a console warning on each frame load; the goldens
  of `packages/headers/golden/` moved in a commit of their own).
- **`checks.sandbox-default`** (`tests/sandbox-default.ts`): the default build's frame documents
  (script and hash normalised, the hash checked to be the script's) and the header files for the
  base `/paidia/` equal `tests/golden/sandbox-default/`, and no bundle names `allow-same-origin`.
  `--update` rewrites the goldens, only with the author's approval.
- **Rules and docs.** AGENTS.md rule 5 and `.claude/rules/sandbox.md` are rewritten for the
  levels; `docs/sandbox.md` is the page for a site's author; `docs/migrating.md` has a row each
  for `?pg-lsp=session`, `consent` and the host `run()` refusal.
- **Facts relied on (2026-12-05).** WebRTC sits outside CSP in every engine (the `webrtc`
  directive is unimplemented; W3C webappsec-csp #92, Mozilla bug 1783489, WebKit bug 255651).
  Chromium isolates sandboxed frames in their own process on desktop since 127; Firefox's bug
  961689 is open. Chromium refuses a `blob:` module worker from an opaque origin (D23). A worker
  takes its policy from its own response, not its creator's (HTML, workers).

- **The author's calls (2026-12-05).** WebKit opens a TCP connection for `<link rel=preconnect>`
  in a package's own renderer, and no header or meta tag stops it. A site may set
  `sandbox.renderers: "built-in"`, which is stricter than the default: package renderers then
  show their text alternative. The switch is built (wave 2); a page that does not set it keeps the leak
  as a residual risk, documented in `docs/sandbox.md` ("Residual risks"). The author also approved the first
  versions of `tests/packages/escape/expected/frame.json` and of the default-sandbox goldens
  (`tests/golden/sandbox-default/`, `packages/headers/golden/`).

**Wave 2, built (2026-12-05): `network` and `renderers`.** No new number.

- **Validation** (`frame/policy.ts` `validateNetwork`, used by `configure`, the build and the CLI):
  exact origins as the design says. `http` and `ws` only for `localhost`, `127.0.0.1` and
  `[::1]`; the value must equal `new URL(value).origin`, so a default port, a path, an upper-case
  host or a trailing slash is refused. The list is sorted and de-duplicated, so the same set
  gives the same documents. CSP matches schemes exactly (`http://x` does not allow `ws://x`), so
  a WebSocket needs its own entry.
- **Policies with a list.** `policies(hash, { network })` adds `connect-src <list>` after
  `worker-src blob:`; the frame's `blob:` workers inherit the frame's policy (they have no
  response of their own), so one directive governs fetch, XHR, WebSocket and EventSource there.
  The page's `expectedPolicy` and `policyMatches` take the list; the frame reads its list back
  from its own meta policy (`networkOf`) and sends it in `boot`, so the world's `fetch` cannot
  be given a list the policy does not carry. A listed `fetch` goes to the platform's with
  `credentials: "omit"` and `referrerPolicy: "no-referrer"`.
- **Documents per policy.** The default's documents are unchanged (`checks.sandbox-default`
  and the goldens did not move). A build with a list adds `frame/network/<kind>/<hash>.html`
  (`index.json` `sandbox.frames`) and header rules `network/<kind>`; the default frames stay,
  because foreign code runs in them. An inline frame's text is composed from the pinned default
  document by `withNetwork`, so the CDN hash chain is unchanged.
- **Foreign code runs at the default in an engine of its own.** On a page with a non-empty list,
  a playground whose provenance is `foreign` uses a sibling registry (`Registry.foreign()`)
  whose engines launch with no list and the default documents; the model swaps engines when
  provenance changes. A page of the default never builds it.
- **One set of values.** The build writes `element/sandbox.js` (`import "./define.js"` and
  `configure({ sandbox })`), `index.json` records `sandbox: { network, renderers, frames }`, and
  the core raises `sandbox-mismatch` when a recorded sandbox differs from `configure`
  (an index with none is the default's); it never adopts the record (D88). The Astro
  integration, the Vite plugin and `mkPlaygrounds` take `sandbox`; the first two assert that the
  directory was built for the same values rather than building it, since the directory comes
  from `paidia site` or Nix.
- **Integrity.** With a non-empty list, `configure` refuses a package source or `base` on
  another origin that has no `integrity` (`TypeError`); at the default it warns. The check runs
  before anything is committed, so a refused call changes nothing.
- **`renderers: "built-in"`** makes the catalogue return no renderer, so the existing
  "needs a renderer" text shows; `text/html` keeps the framework's own renderer, which drops
  `<link>`. `index.json` records it and `verify` checks the record. It closes the WebKit
  preconnect leak (the author's call above).
- **`verify` and `headers`.** `sandboxRecordCheck`; network frames must carry exactly the
  recorded list in document and header, never `*`; `headers --cdn --network` adds the list to
  `connect-src` only when the site serves no frames; `paidia frames --network`.
- **Escape tables.** `expected/frame-network.json` (the page's own program, with a CORS test
  server on a second origin and one unlisted name for the same server) and the unchanged
  `frame.json` for foreign code, in three browsers, with headers and without, and in the
  harness. The CORS server records Host, cookie and referrer: none carries a cookie or referrer.
  Worth knowing: a listed origin can supply code (`eval` of fetched text runs; `importScripts`
  stays blocked, as `script-src` is not widened), which is why the docs say to list only hosts
  trusted to serve code.
- **Not built:** the manifest's `network` request; the conformance kit's network option.
- **Facts relied on (2026-12-05).** CSP scheme matching as above; a `blob:` worker takes the
  policy of its creator's document, not a response (HTML, workers); the world's `fetch` list is
  read from the policy, not configured twice.

**Not built (waves 3 to 5).** The levels `cross-site` and `page-origin`; `autorun`; the build
flag `--sandbox` for them; `sandbox-headers` and `sandbox-site`; `core/page-launcher.ts`;
`worker/` rules; `verify`'s checks for each level; the `shared-memory` probe.

**Amended 2026-12-05: what the frame's report proves.** The policy a frame reports in
`listening` is sent by the document it describes. Comparing it catches a host that serves the
wrong file or strips the frame's header; it cannot catch a hostile document, which reports
whatever it likes. What keeps a hostile document out is where documents come from: only the
elements' own release (D68, D88). Foreign code and packages from a directory the site did not
list run in those documents, at the default.

**Amended 2026-12-05: what freezes with the sandbox, and how hard.** At the first engine,
`sources`, `base`, `frames`, `frameDocument` and `integrity` freeze with `sandbox` and
`remotes`: a later call may repeat a value, and a change is `sandbox-frozen`, the call setting
nothing. `configure()` copies its argument (each getter read once); `sandboxSettings()` and
`frameSettings()` return frozen snapshots, replaced at each change, never changed in place.
`catalog(base)` matches a listed source by its resolved directory URL (never a string compare
with the first source alone, never a prefix) and fetches its index with that source's own pin;
a directory no source lists keeps `configure({ integrity })`, as before. No host is exempt from
a pin for being loopback: `checkIntegrity` exempts only the page's own origin, on any host.
Before, these five settings never froze, the settings were the live objects, and a second
source reached by a `base` attribute was fetched without its pin. Why: they decide which code
runs and which frame it runs in, so a value changed after an engine starts would change it
under running code, and a caller holding the settings could change them.

**Amended 2026-12-05 (D108, D109; approved by the author).**

- **`page-origin` leaves the plan,** and `shared-memory`, `sandbox-headers`,
  `core/page-launcher.ts` and the `worker/` rules with it. It runs a package on the page's
  origin, which the default forbids (D109 row 1), and no package needs the origin's storage.
- **The `level` key goes.** Without `page-origin` it has one alternative, frames served from
  another site, which becomes the switch `sandbox.frameSite: "separate"` with
  `configure({ frames })` on another registrable domain (`sandbox-site` and the Public Suffix
  List check go with it): designed, built when a site asks. Its host is then trusted like the
  page's own origin, since a served document from another origin cannot be pinned.
- **Levels become switches,** one directory each under `packages/sandbox/` with its escape table
  beside it (`frame.json` and `frame-network.json` move there, bytes unchanged; W10 of D108).
- **New defaults,** each from its work package on: `renderers` is `built-in`, and `"package"` or
  a list of package ids lets a package's own renderer run (D109 row 12); `consent` is `notice`
  (row 22); a package source on another origin needs `integrity` (row 19). Foreign code runs in
  an engine of its own on every page, the default page included (row 7).
- **`autorun` is a mark in the page, with a site-wide off** (D109 row 4): the attribute alone
  now suffices, fences carry it as an option and `upgrade()` as `data-pg-autorun`, and
  `configure({ defaults: { autorun: true } })` marks every playground. The switch
  `sandbox.autorun` takes `"marked"` (the default) or `"off"` (build flag `--autorun off`), which
  refuses every mark. Why: the idiom (HTML `autoplay`, Quarto Live's per-cell `autorun`) is a
  per-block opt-in with a site-wide off; the second key cost every site that wants autorun and
  guarded only against the site's own content authors. Containment is unchanged.

### D106. Status in the toolbar, and nothing shifts the code (2026-12-05)

The author's request: pressing Run showed a line "Downloading <language>: n%" above the code, which
jumped down while it showed (and flashed for a small download). One small indicator on Run's line
instead; the rest of what moves the code dealt with the same way; a site can fit the buttons to
its own without reimplementing them. Amends D76 (parts, states, tokens), D80 (the toolbar's
reserved height) and D81 (the toolbar's items, the status words).

- **One indicator, `part="indicator"`, in the toolbar.** The status that was a line above the code
  (`playgroundStatus`: download with percent, start, restart, the language server's start) and an
  output's running line (`runningStatus`) are an `Activity` (`playgroundActivity`, `outputActivity`
  in `packages/solid/status.ts`: `none`, `busy` with an optional fraction, `failed`, and the words).
  The indicator (`toolbar/Indicator.tsx`) draws it; a `<paidia-output controls>` has one in its own
  toolbar. The words stay: the indicator's accessible name and tooltip, a `progressbar` with
  `aria-valuenow` when a download's size is known (a failure is `role="img"`), and the existing
  polite live region (`said()`), which now also says a restart, the language server's start and a
  failure. The box is always in the toolbar (16px by token, never above the control height), idle
  and out of the accessibility tree, so the toolbar's size and the static view's reserved bar
  (D80) do not change. A page can hide it (`::part(indicator) { display: none }`); the box stays.
- **A drawn shape, not an icon.** No rule against icons existed in the plan; none is adopted
  either, and no icon set ships (the author's research, 2026-12-05: design systems keep a small
  inline set for their own chrome and leave content icons to the site: Web Awesome's system
  library, Spectrum's UI icons, Lumo; a framework that goes on other people's sites should impose
  none). The indicator is an inline SVG with presentation attributes (no `style` attribute, no
  file, no font), `currentColor`, a track, an arc and, for a failure, a cross; each is a part
  (`indicator-track`, `-arc`, `-cross`) so a site restyles or hides it. Chosen over a native
  `<progress>`, whose ring is not styleable across the three browsers. Stroke width is in
  sixteenths of the size (`--pg-indicator-width`), which keeps the ring's proportions when the size
  token changes. Tokens: `indicator-size`, `-width`, `-color` (the accent), `-track`, `-error`
  (the error colour), `-duration` (1.5 s). They follow every preset (each derives from the accent
  or the error colour or is neutral); a test checks all twelve and that the arc and the cross
  reach 3:1 (WCAG 1.4.11) on the ground.
- **No flash: 500 ms before it shows, 600 ms at least once shown** (`hold.ts`, `createHold`).
  Facts relied on (read 2026-12-05): Nielsen Norman Group's response-time limits (0.1 s feels
  instant, 1 s keeps the flow of thought, so an indicator before about a second adds noise);
  Spectrum's pending buttons show their spinner after a 1 s delay, Spectrum Web Components make it
  `--pending-delay`, and React Aria offers no minimum time (they suggest hiding the spinner with
  opacity); Chrome's spinner guide gives no delay or minimum. Run keeps its label ("Run") while loading
  and running (disabled, `aria-busy`), so the ring may wait; 500 ms is where a small download stays silent and a slow one
  is not left bare, 600 ms keeps a ring long enough to be read as a state, not a blink. The numbers
  are constants (`INDICATOR_DELAY`, `INDICATOR_MINIMUM`), tested with fake timers: a short wait
  shows nothing, a long one shows then stays its minimum, progress updates what shows without a new
  delay, a failure shows at once and stays, a new busy period clears it.
- **Reduced motion slows the turn, it does not stop it.** `prefers-reduced-motion: reduce` makes
  the turn of an indeterminate ring four times as slow (6 s), as Chrome's spinner guide says
  ("slow down the animation significantly rather than stopping it"); a determinate arc does not
  move. Tested through the computed animation duration in all three browsers.
- **Failures stay words, below the code.** A package, engine or language-server failure is the line
  `part="status"` after the editor (not between the toolbar and the code), in the error colour, and
  stays; a run's failure or timeout is the line in the output pane, as before (the tab view shows
  it in the pane below the code; with `tabs="none"` the words are the indicator's tooltip and the
  live region's). The indicator shows a cross in the error colour with the same words and stays
  until the next run starts. A stop and a program's own error are not failures. The running line
  of an output is gone; the pane keeps a hidden "Running…" for screen readers.
- **Buttons have pieces and slots** (`toolbar/Control.tsx`). `run`, `stop`, `reset` (and an output's
  `refresh`) are `[icon slot][label][size]`: parts `<name>-label` and, for Run before the first
  press, `run-size`; slots `<name>-icon` (before the label) and `<name>-label` (replaces it).
  The pattern of Material Web's icon slot and Web Awesome's start slot. The accessible name and
  `title` are the full words, so an icon-only button is named. `runSized` and `activateSized`
  became one key, `downloadSize` ("({size})"), the size in its own part that a site may hide; the button reads
  "Run (2.8 MB)": the toolbar already names the language (`part="language"`; the author, 2026-12-05), so
  the button's name and tooltip carry it in a second key, `downloadWords` ("Run: downloads Echo, 2.8 MB"),
  which a site that hides the language and a screen reader still get. Parts and slots are documented in `api.ts`
  (new `slots` in the API, the manifest and `docs/elements.md`); tests hold both equal to the
  markup. The buttons are `inline-flex` with a 4px gap so an icon sits beside the label.
  A page's children that fill a slot are not code (`early.ts`'s plain-text reading skips them).
- **States** `busy` (the indicator shows activity) and `problem` (it shows a failure) on the host,
  from what the indicator draws (after its delay), next to the model's `loading`, `activating`,
  `running`, `failed`; so a site styles `paidia-playground:state(busy)::part(run)`. Custom states
  are what Web Awesome and the platform use for a component's states (`CustomStateSet`).
- **The audit of what shifts the code** (everything checked in Chromium, Firefox and WebKit by
  `tests/indicator.spec.ts` where it can be measured, and `tests/static.spec.ts` before):

  | What | Found | Done |
  |---|---|---|
  | Status line above the code during download, start, restart, server start | moved the code, flashed | the indicator; a failure once: in the output when a run's output shows it, else below the code (package, engine, language server) |
  | Running line in the output | moved the items below it | the indicator (and the pane's own toolbar indicator) |
  | The static `<pre>` replaced by the editor | no vertical shift | already measured (D80); the same test checks the toolbar offset of the static and the mounted view are equal |
  | Run's label ("Run (2.8 MB)", then "Run") and Stop appearing | the size text stays through loading and starting and leaves when the engine is ready, so the width changes inside the toolbar's line, never its height on one line; status words are not in the button (the ring has them) | left; a site that wants fixed widths hides `run-size` (`::part(run-size)`) |
  | The toolbar wrapping on a narrow screen when the sized label gets shorter | the toolbar may lose a row | fixed 2026-12-07 for the default toolbar (below) |
  | Gutter with the first diagnostics | none: line numbers are always there, diagnostics are underlines | none needed |
  | The line-number gutter growing a digit (9 to 10 lines) | the code starts a few pixels to the right | inherent to line numbers, not a shift of the box |
  | The input fields appearing below the code when the manifest arrives, only with `inputs` (D91) | below the code only, as the tabs row | below the code, not the code (`input.spec.ts` watches the code's box); a playground without `inputs` never has them, so its height is unchanged; a page that asks reserves the room |
  | The tabs row appearing when the package's outputs are known | below the code only | below the code, not the code; `tabs="none"` or a reserved row for a page that cares (D80) |
  | Fonts | the code uses the page's monospace; a web font swapping in changes the page's own text equally | the page's `font-display`; not ours |
  | Reset, a second run, a failure | the code's box is the same | measured |
  | The language server starting | was a line above the code | the indicator |
  | Toolbar items appearing or leaving (Stop, Activate) | width inside the line only | left, as above |

  Measured: the code's top, left and height (and the toolbar's height) are the same before Run,
  during the download (the indicator showing, `busy`), after the output, on a second run, after
  Reset, and after a failed download; a fast download never shows the indicator or a line.
- **Not done:** the translations (D103 holds the rule that a catalogue's new key falls back to
  English); a determinate arc while a single file downloads (the host reports whole files, so a
  one-file package jumps from 0 to 100%).

**Amended 2026-12-07: the default toolbar is one row down to 240 px.** With the default controls
(language, indicator, Run with its size, Reset) the toolbar wrapped in a column under about 280 px
(the row needs about 230 px of content with a short language name), sooner with a longer name or
with Stop shown; the playground grew by a row the static view does not reserve. The toolbar is
now a size container (`container-type: inline-size`). Under 18.5rem of content (a column under
20.5rem) Run hides its size (`.pg-size`; the button's name and tooltip keep it: a language with a
longer name and size needed 284 px at 320), the language's name takes what is left (`flex: 1 1 0`,
an ellipsis, so it never causes a wrap) and Run, Stop and Reset pad by `space-2`: the controls
then need about 182 px, which a 240 px column has. (The sheet's budget moved with
the minifier below.)
Wider columns, and toolbars with more controls than fit (a translation's longer words, `examples`,
`keymap`), wrap as before, so no control is ever out of reach (`tests/i18n.spec.ts` holds that at
420 px with the pseudo-locales). The static view reserves one row, so a custom toolbar that wraps
shifts the code by its extra rows; only the default toolbar is held. Tested in three browsers
(`tests/narrow.spec.ts`, `tests/static.spec.ts`); no API changed. Not chosen: an overflow menu (a
control and a chunk) or a scrolling toolbar (controls out of reach; the i18n test showed it);
labels as icons (Run has none by default). The tabs and the pane's toolbar still wrap.

### D107. Pay for what you use (2026-12-05) *(the author's request)*

A page that wants less downloads less: the code of a feature it does not use never reaches the
reader. Why: the author asked that a site wanting less functionality get it without the code
the rich features need.

- **Declared, then loaded.** Each optional feature (an output kind, a toolbar control, the
  language server's requests, cells, the remote, markers, input) is declared by the page (an
  attribute, a fence, `configure()`) or by the language (its server's capabilities, its
  manifest). Its code is a chunk of its own, loaded on first declared use through `import()`
  and the loader's hash check (D88), with its own row in `packages/element/modules.ts` (D108).
- **Dropped by a bundler.** In `paidia/core` an optional feature is a module of its own, not a
  method on the model's class; a bundler drops it when nothing imports it.
- **A small core.** `define`, `index` and the playground chunk grow only by the lines that
  declare and load a feature.
- **Sandbox levels are the exception to "declared anywhere."** A feature may be switched on by
  an attribute or a fence; a sandbox level only by `configure({ sandbox })` and the build flags
  (D105).
- **Measured** (brotli, 2026-12-05): `define` about 6.5 kB; the playground chunk 122 kB, all or
  nothing (the model and every toolbar and output feature); the editor 254 kB and the language
  server's client about 120 kB, each loaded only when needed; vim keys, the graph layout,
  Markdown in hovers and the remote's launcher on first use.
- **Next:** D108 decides how the existing code splits and which seams the architecture
  offers.

**Amended 2026-12-05 (D108).** Refined: a feature's methods stay on `createPlayground()` as
loaders of its chunk, `createModel()` is what a bundler drops code from, and every module has a
row and a budget in `packages/element/modules.ts`, which replaces `size-budget.json`. The work
packages D90, D91 and D94 no longer wait: they are W11 to W13 of D108.

**Amended 2026-12-11 (D131).** A module has a row in `packages/element/modules.ts` and no budget:
its size is reported, and no check fails for it.

### D108. A walled kernel, a model core with features, a module per declaration (2026-12-05)

How the code splits, which seams it offers, and in what order it is built. Refines D107. A
revision, not a rewrite: the protocol does not change, `manifest` stays `1`, and every
documented name stays but `by: "reader"` and `remote: true` (D109). Replaces D78's rule
"WP n records D(78 + n)" (below). Why: a page that wants less must download less, and a
feature, a view or a rewrite must not be able to forget a security check.

**Layers.** Each imports only the ones above it.

| Layer | Holds | Package |
|---|---|---|
| kernel | `configure` (validated at the call, frozen at the first engine), `settings()`, the catalogue (index, manifests, a package's provenance), integrity, admission, the reader's event, the registries (trusted, foreign), engines by role, frames, ports, validation both ways, the one HTML sink, launchers | `packages/kernel` (W2) |
| switches | one directory per sandbox switch; only the kernel imports them | `packages/sandbox/<switch>/` (W10) |
| model core | the snapshot store (D79), document parts with provenance, runs, live and change outputs, `seed`, `use`, `load` | `core/model/` (W8) |
| features | `lsp`, `storage`, `share`, `cells`, `marks`, `examples`, `remote`, then the planned ones; each alone on the core | `core/features/` (W8 on) |
| facade | `createPlayground()`: every documented method, as a loader of its feature; `createModel()`, what a bundler drops code from | `core/facade.ts` (W8) |
| controls | headless: `Control`, `defineControl`, `control(pg, name)`, the built-in definitions as data, the indicator's hold (D106) | `paidia/controls` (W7) |
| editor | an adapter with rungs `none`, `plain`, `basic`, `full` | `core/editor/` (W5, W14) |
| view | every view the framework draws, in plain DOM, the rich views in chunks of their own (amended 2026-12-06) | `packages/view`, `packages/element` (W9a, W9b) |
| elements and wrappers | four shells, `<paidia-control>`, the generated wrappers, Solid's among them (W9c) | `packages/element`, `packages/adapters` |

**The kernel's wall.** Only `packages/kernel/index.ts` is importable from outside the kernel
(Biome `noRestrictedImports`); ports live in closures; no writable setting is exported. It is a
wall against code that forgets a check, not against hostile page code: an extension is page
code and can do what the site's script can. Tests: the lint, the built kernel chunk's export
list, and a walk of the object graph from a `Connection` and a `FeatureHost` that finds no
`MessagePort`, `HTMLIFrameElement` or `Window`. A second entry, `kernel/node.ts` (an engine
with an injected launcher, the `Launcher` type, the test token), is imported only by
`paidia/testing` and `paidia/conformance`; a check fails a browser chunk that holds it. The
kernel is not a public export of `paidia`; `paidia/conformance` exports the `Launcher` type.

```ts
// packages/kernel/index.ts: the kernel's browser entry, all of it
export function configure(options: PageConfig): void;   // copies its argument; frozen at the first engine
export function settings(): Readonly<Settings>;         // a deep-frozen copy
export function catalog(base?: string | URL): Catalog;  // data, hash-checked; computes the package's provenance
export function open(language: string, o: { base?: string | URL; scope?: string; remote?: string;
  trust: "trusted" | "foreign"; signal?: AbortSignal }): Promise<Connection>;
export function drawInFrame(item: Item, into: HTMLElement): Drawing;  // a renderer frame
export function toNodes(markup: MarkupContent): DocumentFragment;      // the one HTML sink
export { PlaygroundError };

type By = Event | "host";
interface Why { document: { provenance: "page" | "reader" | "foreign"; since: number }; by: By }
interface Connection {
  readonly manifest: Manifest;
  readonly package: "site" | "foreign";      // the kernel's; a foreign package uses the foreign registry
  readonly state: Store<EngineState>;
  start(role: "outputs" | "lsp", why: Why): Promise<Negotiated>;  // admitted
  sync(document: ComposedDocument, why: Why): void;               // didOpen, didChange, didClose; admitted
  produce(params: ProduceParams, why: Why): Run;                  // admitted against the hash last synced
  request<M extends Query>(method: M, params: Params<M>, signal?: AbortSignal): Promise<Result<M>>;
  notify<M extends QueryNotification>(method: M, params: Params<M>): void;
  on<M extends Incoming>(method: M, handler: (params: Params<M>) => void): () => void;  // validated first
  names(element: Element): void;             // the element that shows the remote's host (D109 row 22)
  close(): void;
}
```

- **Admission runs inside the kernel** (`kernel/admit.ts`), in `start`, `sync` and `produce`
  and in the remote's launcher, so a rewritten model cannot skip it. The kernel hashes the
  composed document it sends; a caller passes no hash. `request()` and `notify()` take a closed
  list of query methods; a method that carries text or makes a worker evaluate it gets an
  admitted entry of its own. The rules are D109's (rows 5 to 8, 22).
- **A composed document's provenance is its most foreign part.** A feature that adds text
  (cells, notes, files, a suffix) states each part's provenance; a part without one is
  `foreign`. Cells pass the provenance of the cell each part came from (D92).
- **Settings.** Frozen at the first engine: `sandbox`, `remotes`, `sources`, `base`, `frames`,
  `frameDocument`, `integrity`. After that a call may only tighten (D109). A package is `site`
  only when its normalised directory URL equals a listed source's, whose pin it then uses.

**Features.** A feature reaches the model through `FeatureHost`: the public model, its slice
of the snapshot, document parts, hooks, and a `link()` narrowed to LSP requests and
notifications and `playground/*` but `produce`, document sync and `initialize`. It never gets
`start`, `sync`, `produce`, a boot message, a launcher, a writable setting or a way to raise
provenance. A hook needs two users; one with a single user at the release goes. Built-in
features are declared by rows of `modules.ts` only. A third party's feature: `configure({
features: { "acme.grader": () => import("./grader.js") } })`, whose `when(declarations)` says
which playgrounds use it. Built-in names of controls, features and modules never hold a dot; a
third party's always do (`acme.submit`).

**Modules as data.** `packages/element/modules.ts` has a row per module a page can download:
what declares it (an element, an attribute, a `configure()` key, a method, an item kind), when
it loads (`parse`, `near`: within one viewport, `mount`, `edit`, `active`: Run or Activate,
`item`: the first item of its kind, `use`: the first call or press that needs it), what it
needs, its files, its budget and what its code may reach (`kernel`, `page`, `data`). Nothing in
it runs. `sizes.ts --check` (`checks.element-size`) holds each module within its budget and
every built file claimed by a row; `docs/modules.md` is printed from it; the elements, the
facade and the CDN table read it as their packages land. A module's size is what it adds to
the modules it needs (brotli, quality 11); its budget is 2 % above the size measured when the
row last moved, rounded up to 100 B, and rises only with the reason in the commit. A chunk is
loaded through `import()` behind the loader's hash guard (D88); the table stays under 40
chunks, and a split under 1.1 kB with no dependency is merged (D117).

**The view.** The base view is plain DOM: the layout, Run, Stop, Reset, Activate, Refresh, the
indicator, the language and status, the tab row, one pane for text and ANSI, the live region,
the base sheet, the translator and English. The rich views are plain DOM too, each in a chunk
loaded at its first use (amended 2026-12-06, below): the output and items panes, tabs with
panes, every item view, item actions, the examples menu, the remote notice. Highlighted code
(the static view, the code item) is spans with `textContent`. Sheets split per module. Why:
17.7 kB of Solid leaves every page.

**The editor ladder.** The `editor` attribute: `none` (the page's `<pre>` stays, no editor
downloaded), `plain` (a labelled `<textarea>`, text only, 3 kB), `basic` (CodeMirror: history,
keys, brackets, line numbers, hidden parts folded, colours, word completion), `full` (the
default: `basic` and `editor-lsp`, the language server's diagnostics, completion, hover,
signature help, inlay hints, semantic tokens and keys). The session (D85) becomes the only
client; `@codemirror/lsp-client`, `core/lsp.ts` and `configure({ lsp })` go (W5).
`attach(host, { editor })` takes an `EditorAdapter`. The attribute is live: raising the rung
loads its chunk then; lowering it keeps the text.

**Read-only code.** `readonly` lives in a CodeMirror compartment, changed in place (selection,
scroll and history kept). A read-only `basic` or `full` editor keeps selection, copy, hover and
diagnostics and refuses edits, format, rename and code actions; `plain` sets
`<textarea readonly>`; `editor="none"` implies `readonly`. Making code editable is the site's
choice, never in the stock toolbar: a site adds `edit` to its `toolbar` list, a
`<paidia-control name="edit">` (around its own button or empty), a `commandfor` button with
`--edit`, or calls `edit({ editor? })`. The press clears `readonly` and, from `editor="none"`,
raises the rung to the call's `editor`, else `configure({ defaults: { editor } })`, else
`full`, downloading the editor only then. The built-in definition reads "Edit" and is hidden
while the code is editable; the site sets its label (slots, `messages`), its place and its
state, and can set `readonly` again. Fences and `upgrade()` may carry `readonly` and `editor`.
A share link or a stored entry never replaces a read-only playground's code: its `share` and
`storage` are ignored there, with one console note. Tested by the configuration
`readonly-none` (no editor chunk until Edit, which loads it once; the code's box does not move)
and a toggle without a rebuild.

**Controls.** `Control = { name, messages?, needs?, state(snapshot, t), press?(pg, event),
view? }`; `state` returns `{ label, detail?, disabled?, busy?, pressed?, hidden? }`. One
element, `<paidia-control>` (attributes `for`, `name`, `output`; states `disabled`, `busy`,
`running`, `problem`, `unavailable`, `pressed`), wraps the site's `<button>` or draws the
built-in one; an empty one reserves its box from tokens before its view arrives (D106).
`commandfor` gains `--format`, `--copy` and `--edit`.

**Loading.** The implementation loads when its element comes near the viewport (`load`:
`visible`, the default, `idle`, `click`, `eager`; W1). Workers start by role (W4): `outputs`
on Run or Activate, `lsp` with `full`; a file shared by both roles is fetched once, by hash;
`index.json` gains `variants[].roles`; Run's label counts the role it starts. The highlighter
leaves the static path (W3, on `@shikijs/primitive`); `upgrade()` needs none. Precompiled
grammars are JSON, patterns built with `new RegExp`, never imported (W15).

**Switches.** A sandbox switch is a directory under `packages/sandbox/` (`frame`, the default;
`network`; `renderers`; `markup`; `autorun`; `frame-site`) with its escape table beside it
(`expected.json`). Nothing else knows its rules. A closed set: adding or widening one needs the
author's approval and a table.

```ts
export interface Switch<S> {
  readonly id: string;
  validate(value: unknown): S;  // synchronous, in define.js: configure() throws at the call
  page?(settings: S): Promise<{ launcher?(inner: Launcher): Launcher; admit?: AdmitHook }>;  // a chunk, first engine
  build?(settings: S): { frames?: FrameDocument[]; headers?: HeaderRule[]; record: unknown }; // Node only
  verify?(site: BuiltSite, record: unknown): Finding[];                                       // Node only
}
```

A switch's `page.ts` loads at the first engine only when its value is not the default; if it
fails to load, the engine does not start. The build writes a switch's documents and headers
only when it is chosen and records its value in `index.json`. `checks.sandbox-default` gains
one assertion: the chunk graph a default page can reach holds no file of `packages/sandbox/`
but `frame/` and the validators.

**Markup.** `kernel/html.ts` holds the one function that makes nodes from a package's words,
`toNodes(markup)`; it returns the sanitised fragment, and nothing parses a cleaned string again.
A lint rule refuses every other sink outside it and the frame's own files: `innerHTML`,
`outerHTML`, `insertAdjacentHTML`, `srcdoc`, `dangerouslySetInnerHTML`, `v-html`, `{@html}`,
`[innerHTML]`, `DOMParser`, `createContextualFragment`, `setHTMLUnsafe`, `document.write`.
Trusted Types (W16): a policy `paidia` that only the kernel's own sinks use and that is never
handed out; a policy `paidia-loader` whose `createScriptURL` passes only the
URLs in its table; `paidia headers --trusted-types` names both. No framework runs inside the
framework's chunks, so no other policy is needed.

**Extensions.** Every seam but the package renderer and the language package is page code: an
extension reaches what the site's script reaches and nothing more. `defineItemView` refuses
`text/html`, every built-in kind and a name without a dot, and requires a `schema`; item data
is hostile at all times, validated and frozen before a view sees it; items from a foreign
package or foreign code never reach a site's view (W18). Each wrapper's `itemView` and
`controlView` mount a framework component into the host a view is given; they parse no markup.

**Lint now.** W0 adds the layer rules as warnings in `biome.json` (`noRestrictedImports`):
`packages/core` imports no view, element, wrapper or Solid; `packages/solid` (`packages/view`
from W9a) no element or wrapper; `packages/element` no wrapper; the files that become the kernel import only the
protocol, the frame's policies and each other (`catalog.ts` and `registry.ts` join when the
highlighter and the library client leave them). `lint` fails on a warning, so none fires today;
W2 turns them into the wall.

**Tested configurations.** `CONFIGURATIONS` in `modules.ts`, run by
`tests/configurations.spec.ts` (`checks.configurations`) in three browsers: each page works,
the files it fetches in each phase equal `tests/golden/configurations/<name>.json`, its script
is within budget, and the code's box does not move. The budget counts every script file of
the elements a page fetches, in every phase, brotli. Measured at W0 (2026-12-05, whitespace
kept):

| Configuration | Page | W0 | Target |
|---|---|---|---|
| `static` | `<pre>` and `static.css` | 0 | 0 |
| `below-fold` | playgrounds out of view | 286.5 kB | 6 kB until near |
| `upgrade` | `data-upgrade`, blocks out of view | 287.8 kB | 21 kB until near |
| `run` | `editor="none"` | 286.5 kB | 48 kB |
| `plain` | `editor="plain"` | – | 51 kB |
| `basic` | `editor="basic"`, a server | 286.5 kB | 172 kB (157 with a precompiled grammar) |
| `full` | the default, a server | 286.5 kB | 196 kB |
| `rich` | `full` and every feature | – | 236 kB before Vim, the graph layout and the remote |
| `headless` | `createPlayground`, one run, bundled | 215.8 kB | 34 kB (`createModel`) |
| `embed` | `basic` by `embed.js`, inline frame, a host with no headers | 291.1 kB | `basic` + 4 kB |
| `parts` | controls outside the playground, the site's own buttons | – | `run` + 1 kB |
| `wrappers` | five frameworks, rendered on a server, hydrated, on `full` | 348.4 kB | `full` + 2 kB of wrapper |
| `readonly-none` | `editor="none"` and an Edit control | – | `run` until Edit |

Until D114 `run`, `basic` and `full` cost the same: every page loads the playground chunk and the
editor. Each package lowers its rows' budgets to what it measures.

**Work packages and numbers.** A package records its decision under its number; a reserved
number (D90, D91, D94 to D102) keeps its meaning and its entry is amended. A package that is
not built leaves its number marked superseded; what is built only when a site asks
(`frameSite`, lazy files, renderer packages without a language, `x-<name>/` methods) takes the
next free number then.

| Wave | Package, decision | Does |
|---|---|---|
| 0 | W0, D108 and D109 | these records; `modules.ts`; `docs/modules.md`; `checks.configurations`; the layer lint as warnings |
| 0 | W1, D110 | whitespace removed from the builds; loading near the viewport; `marked` off the editor's static path |
| 0 | W2, D111 | the kernel wall: `packages/kernel`, its two entries, `admit.ts`, `toNodes`, the sink lint |
| 1 | W3, D112 | the highlighter on `@shikijs/primitive`, off the static path |
| 1 | W4, D113 | workers by role; files fetched once; `variants[].roles` |
| 1 | W5, D114 | the editor ladder; `editor-lsp`; the session as the only client; read-only in place |
| 1 | W6, D115 | D109's kernel rows (the author's approval: given 2026-12-05) |
| 1 | W7, D116 | `paidia/controls` |
| 2 | W8, D117 | the model core, `FeatureHost`, the facade, `createModel`; the features moved one per commit |
| 2 | W9a, D118 | `packages/view`: the DOM helpers, the playground's shell and toolbar on `paidia/controls`, `<paidia-control>`, the `editor` attribute, `configure({ defaults })`, the consent notice, Edit |
| 2 | W9b, D126 | the rich views in plain DOM: the output and items panes, tabs, every item view by kind, item actions, the examples menu, the remote notice |
| 2 | W9c, D127 | the wrappers native to their frameworks, Solid's added: state over `select()`, the code bound both ways, typed props and events, named slots, server rendering and hydration; no HTML sink in a wrapper; Solid out of the framework's chunks |
| 2 | W10, D119 | `packages/sandbox/` and `Switch<S>`; `sandbox.level` removed; the escape tables moved beside their switches |
| 3 | W11, D90 | markers, `ins` and `del`, labels, `diff` fences, bands, compare |
| 3 | W12, D91 | input up front, copy, download |
| 3 | W13, D94 | format, rename, references, highlights, folding, code actions; degradations |
| 3 | W14, D120 | the `plain` editor |
| 3 | W15, D121 | precompiled grammars |
| 3 | W16, D122 | Trusted Types policies, `--trusted-types`, the `markup` switch |
| 3 | W17, D123 | `autorun` |
| 3 | W18, D124 | third-party seams: `defineItemView` (a view mounted into a host node, framework-neutral) and each wrapper's `itemView` and `controlView`, `configure({ features, editorExtensions })`, the Markdown plugins' `allow` and `defaults`, module reports |
| 3 | W28, D128 | any site that produces HTML: `upgrade()` reads generators' blocks and observes on request, `paidia headers --for json`, `docs/sites.md`, one page under a real morph |
| 4 | W19, D95 | follow, options, stepping, progress, tags, `inspect` |
| 4 | W20, D96 | notes at build time, files, the hidden suffix |
| 4 | W21, D97 | interactive input |
| 4 | W22, D98 | sessions kept between runs |
| 4 | W23, D99 | step engines on the remote |
| 4 | W24, D125 | a role placed on a remote |
| 5 | W25, D100 | the snapshot seam, experimental |
| 5 | W26, D101 | the framed embed |
| 5 | W27, D102 | release: docs swept, `api-diff` baseline, final budgets, the languages' lock |

The languages repository changes two `Highlighter` imports to `paidia/highlight` (W3) and the
`Launcher` type import to `paidia/conformance` (W2); its lock moves after W4 and W27.

**Rejected.** Admission once, at `open()`: a later run of other text through the same
connection would not be admitted. Declarations as predicates in code: kept only for a third
party's feature, because data can be read without running it. A feature's stubs on the model
class: the class grows with each feature again. A public kernel (`paidia/kernel`,
`paidia/engine`): no user. A `plain` editor drawn over highlighted code: it needs the
highlighter (36 kB against 3). Exempting a site's own asset origins from the integrity pin: the
tools already write and pass the hash. A Solid base view: about 69 kB for `run` against 48.

**Amended 2026-12-06: no framework inside the framework** *(the author's decision)*. The
author: "Solid becomes an ordinary framework, and the framework's views use no framework …
every view the framework draws is plain DOM in TypeScript, the rich views included (output and
items panes, tabs, every item view, item actions, the examples menu, the remote notice). Solid
is no longer bundled or used inside the framework. `paidia/solid` becomes a generated wrapper
over the element, like React, Preact, Vue, Svelte and Angular, plus hooks over the model's
`select()` slices (as Angular has). The model (`createModel`) and `paidia/controls` stay the one
framework-neutral API for anyone building their own view."

- **Packages.** W9 splits in three, all in wave 2. W9a (D118, beside W8 and W10):
  `packages/view`, the DOM helpers, the playground's shell and toolbar, `<paidia-control>`, Edit,
  the consent notice, `configure({ defaults })`; the default sheet moves there from
  `packages/solid/playground.css`. W9b (D126, after W9a): every rich view. W9c (D127, beside
  W9b): `paidia/solid` generated in `packages/adapters/solid/` like the other wrappers, with
  hooks over `select()`. `packages/solid` and the Solid build plugin leave the framework when
  W9b and W9c are merged, and a check fails any chunk of the element, CDN or npm builds that
  holds Solid's runtime.
- **How the views are built.** `createElement`, `setAttribute` (never `style`) and
  `textContent`; `toNodes` stays the only HTML sink, so no template library that parses markup.
  A view subscribes to the model's `select()` slices and sets only what changed. Three small
  internal helpers in `packages/view/dom.ts`: an element builder; a keyed list that keeps each
  item's node and moves only the nodes outside the longest run already in order, with
  `moveBefore()` where the browser has it (it keeps focus and a frame's document; Chromium
  since 133 and Firefox, not Safari: MDN and caniuse, checked 2026-12-06) and `insertBefore()` elsewhere; and
  output that appends to the last text node and flushes once per animation frame. Rows of the
  same shape are cloned from a prototype built once with `createElement`.
- **Parity.** The same parts, slots and theme tokens, the same accessibility tree, nothing
  shifting the code (D106), every control passing the reader's event (D115). The parts,
  accessibility and e2e tests are the net.
- **Who moves.** `paidia/solid`'s components become the wrapper's; the tracked model
  (`createPlayground`, `trackPlayground`, `untracked`) gives way to `createModel()` and the
  wrapper's hooks; the item components to `<paidia-items>`, `<PlaygroundItems>` or
  `renderStatic`; the stylesheet import to the element's own sheet. Server rendering goes
  through the wrapper, which renders the element with the static view (D80), as React's
  `server` does. `docs/migrating.md` has a row for each export; the languages repository's site
  moves at the lock move after W9c.
- **W16** needs no policy for Solid. **W18**'s `defineItemView` takes a view mounted into a
  host node (below), so a site may draw with any framework inside it.
- **Rejected.** Solid kept for the rich views (17.7 kB on every page with rich output, and a
  second view technique). A template library (lit-html and the like): it parses markup, a second
  sink. A signals library inside the view: the model's slices already say what changed.

**Amended 2026-12-06: native idioms at the edges, one view inside** *(the author's decision)*.
The author: "the framework keeps one view implementation (plain DOM, `toNodes` the only HTML
sink) and no framework-specific views. Instead, every generated wrapper (React, Preact, Vue,
Svelte, Angular, Solid) feels native to its framework: its own state primitive over the model's
`select()` slices (React hooks, Vue composables, Svelte runes, Angular signals, Solid signals;
Preact by what is idiomatic there), so a component updates only on the slice it reads; two-way
binding of `code` the framework's way (`v-model`, `bind:`, Angular's `model()` input or forms
integration where that is idiomatic, a controlled `value` and `onChange` in React); typed props
and events, generated from `api.ts` so they never drift; the framework's children passed to the
element's named slots; server rendering through the static view and hydration without a
mismatch warning; a small helper to write an item view or a control as that framework's
component, mounted into the host node the neutral API hands out." W9c carries the wrappers, W18
the helpers.

| | State over `select()` | The code, both ways | Named slots | Server, then client | A site's view renders through |
|---|---|---|---|---|---|
| React | `usePlaygroundState(pg, pick)` (`useSyncExternalStore`) | `value`, `defaultValue`, `onChange(value, detail)` | props: `toolbar`, `runIcon`, … | `react-dom/server`, `hydrateRoot` | `createPortal` |
| Preact | the same hooks, from `preact/hooks`; `playgroundSignal` in `paidia/preact/signals` | as React | as React | `preact-render-to-string`, `hydrate` | a portal as `preact/compat` makes one, without compat |
| Vue | `usePlaygroundState` (a read-only `shallowRef`, released with its scope) | `v-model` (`modelValue`) | named slots: `#toolbar`, `#run-icon`, … | `@vue/server-renderer`, `createSSRApp` | `<Teleport>` |
| Svelte | `playgroundState(pg, pick).current` (`createSubscriber`) | `bind:value` (`$bindable`) | snippets: `{#snippet runIcon()}` | `svelte/server`'s `render`, `hydrate` | `mount`, with the owner's `getAllContexts()` |
| Angular | `playgroundSignal(pg, pick)` | `[(value)]` (`model()`) and `[formField]` (`FormValueControl`) | content projection, `slot="…"` | `@angular/ssr`, `provideClientHydration` | `createComponent`, with the host element and the directive's injector |
| Solid | `createPlaygroundState(pg, pick)`: an accessor (`from()`) | as React | as React | `@solidjs/web`'s `renderToString`, `hydrate` | `<Portal mount>` |

- **The bound value is `value`** (Vue's `v-model`), as each framework's form controls name
  theirs and as Angular's `FormValueControl` requires. The element's own property is `value`
  too: it is a form control (the next amendment). One name per framework: `code`,
  `defaultCode`, `onCodeChange`, `v-model:code` and `bind:code` go, each with a row in
  `docs/migrating.md`.
- **Writes.** The wrapper writes the element's `value` when the framework's value changes. The
  element ignores a text it reported itself, also a late one (the next amendment), so a binding
  never moves the cursor, drops typed text or touches provenance. A site's write of other text
  is the site's (D115). `defaultValue` is read once. A value is never forced back over the
  reader's edits, as the frameworks' own code-editor components do. The wrapper renders the
  element's children once, from the first value.
- **Slots.** Each slot in `api.ts` becomes a prop, a named slot or a snippet, in the
  framework's name form (`run-icon` is `runIcon`). Its content goes into an element with that
  `slot` attribute, which the element's sheet shows with `display: contents` (`::slotted`), so it
  adds no box. A child that carries `slot="…"` itself works in every framework.
- **No HTML sink in a wrapper.** The sink lint's exemptions for `react/server.ts` and the Vue
  and Svelte generators end. `StaticCode` draws highlighted code from the highlighter's tokens
  with the framework's own elements; setup, prelude, tests and examples reach the element as
  text the renderer escapes, or as properties.
- **Angular** gets a standalone directive per element: signal inputs, `output()` and `model()`
  generated from `api.ts`, so a template needs no `CUSTOM_ELEMENTS_SCHEMA` and is type-checked,
  and it needs no zone.js. It is partially
  compiled, Angular's library format (compiling in the browser needs `eval`, which the policy
  refuses). If `[formField]` binds only a component, it is a component with `<ng-content />` on
  the same selector.
- **Preact**'s hooks come with Preact; the signal form serves a site already on signals, with
  `@preact/signals-core` an optional peer. **Svelte**'s `playgroundStore` goes: runes and
  `.current` are Svelte 5's idiom, and one way is enough. **Solid 2** has no `prop:` or `on:` namespace, so
  its wrapper sets properties and listeners from a ref, as React's does.
- **The helpers (W18).** The neutral contract is `view(host, item, ctx)`, returning
  `{ update(item), destroy() }`. The host is an element whose inside the view owns. W9a gives a
  control's `view` the same shape, and W9b writes the built-in item views to it.
  - A site's view gets its host in the light DOM: a child of the element, slotted where the
    view goes. The site's stylesheet styles it (page rules do not reach into a shadow root),
    and its framework's events behave as anywhere on the page.
  - Each wrapper's `itemView(Component)` and `controlView(Component)` return such a view. It
    renders through the wrapper component that owns the element, with the framework's portal,
    so the site's context (theme, translations, router, stores) reaches it. A host whose
    element no wrapper owns gets a root of its own. Props update in place; `destroy` unmounts.
  - The helpers add no check of their own and parse no markup. The item a view gets is
    validated by its schema and frozen, and a foreign item never reaches a site's view (the
    kernel's rule, as before).
- **Size.** Each wrapper within the `wrappers` configuration's 2 kB. A page that does not use
  the helpers or the signal form does not fetch them.
- **Tests.** One consumer page per framework, rendered on the server and hydrated, proves the
  idioms in one test with steps:
  - no hydration warning;
  - a component that reads one slice does not render when another changes;
  - the binding, both ways;
  - a typed event;
  - a named slot;
  - from W18, one item view written as that framework's component.

  `tests/consumers/vite` gains Solid; `tests/consumers/angular` gains the directive and a form.
- **Checked 2026-12-06.**
  - Installed: React 19.3, Preact 11.3, Vue 3.5.47, Svelte 5.60, Angular 22.3, Solid 2.0.4.
  - React's DOM reference: a custom element gets a property when it defines one, and events
    are `on` plus the exact name.
  - Angular's signal-forms guide: `FormValueControl` and its `value` model are stable since
    22.0 and serve reactive and template-driven forms too; ControlValueAccessor is kept for
    compatibility.
  - Angular's `model()` guide.
  - Svelte's `svelte/reactivity` (`createSubscriber`, since 5.7) and `$bindable`.
  - Preact's signals guide.
  - Solid's 2.0 cheatsheet: `from()` takes a subscribe function; no namespaces on elements.
  - Vue's component `v-model` guide: `defineModel` is recommended since 3.4.
  - React's `createPortal` reference: a portal also fills a node managed outside React.
  - Svelte's `mount` takes a `context` map; `getAllContexts()` reads the owner's.
  - Chrome's guide to styling web components: page rules reach slotted light-DOM content, not
    a shadow root.
- **Rejected.** A view per framework (the author's decision). ControlValueAccessor: legacy
  beside `FormValueControl`. `v-model:code` or `bind:code` beside `value`: two names for one
  thing. A root of its own for every view: the site's context would not reach it. A site's view
  inside the shadow root: the site's stylesheet would not reach it.

**Amended 2026-12-06: any site that produces HTML** *(the author's decision)*. The author:
"Paidia works well on any site that produces HTML, not only on sites built with a JavaScript
framework. That includes server-rendered frameworks that patch or swap the page after it loads,
documentation generators, and compile-to-WASM UI frameworks. Support comes from the element
itself, the embed and `upgrade()`, plus documentation and recipes. Add no maintained packages in
other languages' ecosystems." The conditions, in the author's words: "Nothing gets worse for the
JavaScript and TypeScript frameworks under the current plan: no second code path, no weight on
pages that do not use it, budgets held"; "Every guarantee is consistent with the native-idioms
decision and the security rules. Rule 5 binds: markup and attributes never lower the sandbox";
"Fewest tests: one test per guarantee, at the cheapest level that proves it."

What these sites do (checked 2026-12-06):

- **They swap or morph the page with the server's HTML.**
  - htmx 4 has idiomorph built in, with `hx-preserve` and `hx-morph-skip`.
  - Turbo 8's Drive replaces the body, and its refreshes morph with idiomorph. It shows
    snapshots it made by cloning, and keeps elements marked `data-turbo-permanent`.
  - Phoenix LiveView patches with morphdom (`phx-update="ignore"` opts out). Livewire morphs
    (`wire:ignore`, `wire:replace`). Datastar morphs (`data-ignore-morph`).
  - A morph walks the light DOM only. A moved custom element is disconnected and connected
    again, unless it is moved with `moveBefore()`.
- **They send forms.** The server framework's own forms, htmx, and LiveView's `phx-change` and
  `phx-submit` read `FormData`, which holds a form-associated element's value under its `name`.
  Alpine's `x-model` (under Livewire's `wire:model`) listens for `input` and reads `value`.
- **Documentation generators print code blocks in their own shapes.**
  - Hugo: `<code class="language-x" data-lang="x">`, with render hooks and attributes on fences.
  - MkDocs: `<div class="language-x highlight">`.
  - Sphinx: `<div class="highlight-x">` around Pygments' `<pre>`, with no `<code>`.
  - Jekyll: `<div class="language-x highlighter-rouge">`. Zola: `data-lang`. mdBook:
    `<code class="language-x">`. Pandoc: `class="sourceCode x"`.

  Every Markdown generator passes raw HTML around a fence, some only with an option. Instant
  navigation (MkDocs Material's `document$`) swaps the content without a reload.
- **Compile-to-WASM UI frameworks** (Leptos, Dioxus, Yew, Blazor) and front ends in other
  languages (Elm) set attributes, sometimes properties, and listen to DOM events by name.
  Blazor maps a custom event with `Blazor.registerCustomEventType`. A value that crosses into
  WASM is serialised, so it must be JSON.

What the element does today:

- **Already right.**
  - The elements are native custom elements, so one inserted at any time upgrades itself.
  - It never writes its light DOM or its attributes. The static view hides with `:state()`, and
    the page's `<pre>` beside it with `:has()`.
  - `connectedMoveCallback` keeps everything. Attributes are live.
  - Events bubble, cross the shadow boundary, and have lowercase names.
  - On disconnection the view goes at once; the engine goes after 30 s.
- **Gaps.**
  - The code is read from the light DOM once.
  - A removal and reinsertion in one task rebuilds the editor.
  - It is not a form control.
  - `upgrade()` wraps the page's `<pre>`, which a morph undoes, and it runs once.

Guaranteed, each with its one test:

1. **The markup stays the server's.** The element never changes its light DOM, its attributes or
   its siblings. Everything it draws is in its shadow root, which no morph walks.
   - A morph with the same HTML changes nothing.
   - A snapshot, clone or history restore holds the page's text, never the reader's. So the
     reader's text cannot become page text (D115, D123).

   Test (W9a): a browser step compares the light DOM before and after typing and running.
2. **A move keeps the playground.** `moveBefore()` keeps everything, as now. A removal and
   reinsertion in one task keeps the editor, its selection and undo. The engine's grace period
   stays. Test (W9a): a browser step, three browsers.
3. **The page's text is live.** After start, a change to the code in the light DOM is the site's
   new text, as a write of `value`. That code is the element's `<pre><code>` and `<template>`
   parts, or the `<pre>` it is attached to. The same text keeps the reader's edits.
   - A morph to another program shows that program.
   - A framework that renders the element's children (a server template, Leptos, Elm) binds the
     code without setting a property.
   - It never autoruns (D123).

   Test (W9a): a browser step.
4. **One echo rule, in the element.** The element ignores a write of a text it reported since
   the site's last write, also a late one, whether it arrives as `value` or in the light DOM.
   The wrappers rely on it. Test (W9a): a browser step.
5. **A form control.** `<paidia-playground>` is form-associated.
   - **Members:** `name`, `form`, `labels`, `value` (its text; the element's `code` becomes
     `value`), and `defaultValue` (the page's text).
   - **In a form:** it submits `value` under `name`. A form's reset is `reset()`. A disabled
     fieldset makes it read-only. A back navigation that reloads the page restores the reader's
     text, as a `<textarea>` does, with the reader's provenance. There is no restore when the
     playground is read-only or `storage` is off, and restored text never autoruns.
   - **Events:** it fires `input` when the reader changes the text and `change` when the reader
     leaves it changed, both after `value` holds the new text. The editor's own `input` events
     stop at the shadow root.
   - **Before it loads:** when it has a `name`, the shell sets the form value from the page's
     text, so a form sent before the playground loaded sends that text.

   With no glue, it then works in a plain form post, htmx, LiveView's form events, Alpine's
   `x-model`, Livewire's `wire:model`, Vue's `v-model` on the bare element, and a JavaScript
   framework's form actions. Test (W9a): a browser step, three browsers.
6. **Events any language can read.** Event names are lowercase ASCII with dashes. Every event
   bubbles and crosses the shadow boundary. Every detail is JSON; `playground-change` carries
   `{ changes, value, by }`. Test (W9a): a type-level check of `api.ts`, no browser.
7. **`upgrade()` reads what generators print.**
   - The language comes from `language-x`, `lang-x`, `highlight-x` (Sphinx), `sourceCode x`
     (Pandoc), or `data-lang`/`data-language`, on the `<code>`, the `<pre>` or the generator's
     wrapping block. The packages' aliases resolve the name.
   - Pre-highlighted text is read as text.
   - `upgrade({ observe: true, signal })` also upgrades blocks added later, as Stimulus and
     Alpine do for their attributes. The embed's `data-upgrade` observes.
   - The allowlist of D80 is unchanged.

   Test (W28): a table-driven unit test, one fixture per generator.
8. **A site's own server can send the headers.** `paidia headers --for json` prints the headers
   as data (path, name, value), for a server framework's own CSP settings. Test (W28): a row in
   the headers' table test.
9. **It holds under a real morph.** A page is morphed with idiomorph, the algorithm in htmx 4
   and Turbo 8. The same HTML keeps the reader's edits and focus, another program replaces the
   text, and a clone starts from the page's text. Test (W28): one Chromium test.

How each kind of site uses it, in `docs/sites.md` (new):

- **Common to all:** the script tag. Content placement goes in markup; configuration goes only
  in the site's own script, the embed's `data-*` included (rule 5). Forms, and events.
- **Morphing and swapping frameworks:** a written element needs nothing. An `id` per playground
  keeps two playgrounds apart under a morph. `upgrade()` does not belong on a page that morphs,
  because the morph undoes the wrapping; write the element there.
- **Documentation generators:** either write `<paidia-playground>` around the generator's fence
  (every option, safe under a morph), or let `upgrade()` find the blocks (few options). Each
  recipe gives the CSS that hides the generator's own chrome around the block.
- **WASM and other-language front ends:** events from Blazor, Leptos, Dioxus, Yew and Elm.
- **Servers:** the headers for Rails, Django, Phoenix, Laravel and ASP.NET Core, from
  `--for json`.

Each recipe names the version it was checked against, with the date. A site that can add no
script uses the framed embed (W26). There is no package in another ecosystem: a recipe is text
the site copies.

Nothing gets worse for the JavaScript frameworks:

- One element, one path.
- The wrappers render the element's children once and bind through `value` (W9c), so the
  light-DOM rule never sees their echoes.
- The form value, the events and the echo rule cost the shell tens of bytes and the
  implementation chunk a few hundred, within their budgets. The observer and the header format
  load only where they are used.
- Form association helps those frameworks too: a wrapper inside a React form action, a SvelteKit
  form or a React Router form submits its value.

Where it goes: W9a carries guarantees 1 to 6, since it rewrites the shell and the playground's
implementation. W28 (D128, wave 3, after W9a to W9c) carries 7 to 9 and the docs.

**Rejected.**
- A package per ecosystem (a Sphinx extension, a Hugo module, a gem, a Hex package): the
  author's decision. A recipe does the same and stays current with the docs.
- A document-wide observer in the element: custom elements already upgrade wherever they
  appear. Only `upgrade()`'s blocks need one, and only when asked.
- Reflecting the reader's text to an attribute or the light DOM: a snapshot would turn it into
  page text.
- An `upgrade()` that adds an element beside the block instead of wrapping it: a morph removes
  that element all the same.

**Amended 2026-12-07: the size trim between waves 3 and 4** (D130). The trim ran after wave 3
and before wave 4. It changed no API and no behaviour; it moved weight off the pages that use
none of wave 3's features, by the patterns D130 states as rules, and it lowered every module row
and configuration budget to its measured size plus 2 %. Two configurations are not at main's
size (D130 names the pieces).

**Amended 2026-12-11 (D131).** The budgets are gone, a module's and a configuration's, with the
rule that set them (2 % above the measure) and `sizes.ts --budgets`. `checks.element-size` fails
for a built file no row claims and for a row with no built file; `checks.configurations` compares
the files of each phase and prints the bytes. The targets of the table above are guidance.

### D109. The default sandbox, protection by protection (2026-12-05) *(approved by the author)*

What a page gets with `sandbox` unset, decided one protection at a time by the author's rule: a
protection most site developers can live with is in the default; one most would turn off is a
switch; unclear evidence keeps the default as it was; extra security that harms no site belongs
in the default. Amends D105 (the default of `renderers`; `page-origin` and `level` superseded)
and D93 (the remote's consent).

**Status.** The author approved this table and its implementation on 2026-12-05, with rule 5
reworded to point at it. Each row takes effect when its work package lands (column
"Lands"; D108 lists the packages); until then the built behaviour is D105's. The default's
frame documents and header files do not change; rows 4, 6 to 9, 12, 13, 19 and 30 change the
page's code, row 22 its words.

| # | Protection | Before | Verdict | Why | Without it | Lands |
|---|---|---|---|---|---|---|
| 1 | Code and packages in a worker in an `<iframe sandbox="allow-scripts">`, opaque origin, never `allow-same-origin` | default | keep | costs a site nothing; every in-browser playground for web code separates origins | read cookies and storage, act as the reader on the site | – |
| 2 | The frame refuses to run unless its origin is opaque | default | keep | free | run with the site's origin when its URL is framed without the attribute | – |
| 3 | No network from frames and workers | default | keep | no language package needs it; server-side runners give programs none | send the reader's code and input anywhere, track readers, probe the local network, fetch code | – |
| 4 | Nothing runs before the reader acts, except the site's own code marked `autorun`: a per-block `autorun` attribute, fence option or `data-pg-autorun`, or `configure({ defaults: { autorun: true } })`; only the page's original text, only in the browser, when near the viewport and the document is visible, one at a time; never foreign code, a stored edit or a script's later `code`; a site turns it off with `sandbox.autorun: "off"` (default `"marked"`) | default | changed | engines are 0.1 to 57.5 MB, so unmarked code never runs; the idiom (HTML `autoplay`, Quarto Live's per-cell `autorun`, Sandpack's lazy start) is a per-block opt-in with a site-wide off, not a second site key; containment is unchanged (sandbox, no network, limits) | megabytes and processor on every view; a site package that turned hostile runs for every visitor | W17 |
| 5 | The site's `run()` of foreign code waits until the reader ran it | default | keep | binding | run a link's program from a script on load | – |
| 6 | The reader's action is a trusted, recent, unused input event | a string any script passes | into the default | costs a site with its own Run button one argument its handler already has | a helper, wrapper or extension runs a link's code or records consent to a remote | W6 |
| 7 | Foreign code and foreign packages in an engine of their own, at the default, on every page | lowered pages only | into the default | costs nothing until a link's code runs, then one engine start from cached files | read the site's playgrounds; leave changed globals so the site's exercise shows a false "passed" | W6 |
| 8 | No worker receives a foreign document before the reader's press, the language server included | a host `activate()` opens it in the server | into the default | costs a link's code its diagnostics until the reader presses Activate or Run | a checker evaluates a stranger's program on load (a prover's `Compute`) | W6 |
| 9 | A foreign package draws with built-in views only; its grammar never runs on the page | not distinguished | into the default | foreign packages are rare (a `base` the site did not list); costs them colours | freeze the page with a crafted pattern; leak through a renderer | W6 |
| 10 | Output as validated typed items; strings as text | default | keep | binding | markup or script in the page | – |
| 11 | `text/html` and custom kinds only in renderer frames | default | keep | binding | the same, with script | – |
| 12 | A package's own renderer runs only with `renderers: "package"` (or a list of package ids) | on for every package (D105) | into the default | no language package declares a renderer, so no site loses one; the build names the switch when a manifest declares one | in WebKit, one TCP connection to a host of the package's choosing from every reader who sees the item | W6, W10 |
| 13 | A server's Markdown becomes nodes in one sanitiser; the page side works under Trusted Types | a string parsed twice; throws under Trusted Types | into the default (enforcing stays the site's) | free | a sanitiser or view bug becomes script on a host with no headers | W2, W16 |
| 14 | Messages validated both ways | default | keep | no setup | a shape that confuses the page's code | – |
| 15 | Deny-all `Permissions-Policy` on frame documents | default | keep | free | device prompts where a browser honours the header | – |
| 16 | The frame reports its policy; the inline frame's 2 s probe | default | keep | free; catches a misconfigured host, not a hostile document | a frame under a weaker policy | – |
| 17 | WebRTC removed in renderer frames; `<link>` dropped by the built-in renderer | default | keep | free; CSP governs WebRTC nowhere | STUN packets to any address | – |
| 18 | Settings only from the site's script and build | default | keep | binding | a content author lowers the sandbox | – |
| 19 | A package source on another origin needs `integrity`; loopback is exempt only on a loopback page | a warning | required | the tools print and pass the hash | a swapped package shows false output and reads its engine's other documents | W6 |
| 20 | The hash chain for page-side code from a CDN (D88) | default | keep | binding | a swapped chunk runs on the page | – |
| 21 | A remote only by the site's name, opened by the page's core after the reader's event | default | keep | free | – | – |
| 22 | Before code first goes to the site's remote, the reader is told | `ask`: a blocking question (D93) | `notice` (below); `ask` and `site` stay | server-side playgrounds tell the reader on the page and ask nothing; most sites would turn a blocking question off | the reader's code reaches a server they were not told of | W6, W9 |
| 23 | Watchdog, limits per step and run, Stop, engines that end | default | keep | free | a program runs until the tab closes | – |
| 24 | A strict page policy works: no `style` attributes, hashed inline scripts, no eval source; a host with no headers | default | keep | binding | an injection becomes code execution | – |
| 25 | No `SharedArrayBuffer`, no cross-origin isolation | default | keep | binding (D7) | – | – |
| 26 | One engine per playground | off; `scope` is a choice | stays off | it multiplies engine downloads by the number of playgrounds | a program reads other playgrounds' text in its engine (it cannot send it) | – |
| 27 | Frames on another registrable domain | off | stays off (the `frameSite` switch) | needs a second domain most sites lack | timing side channels outside Chromium | – |
| 28 | Trusted Types enforced on the page | off | stays off | every other script on the page must comply | another bug's markup sink becomes script | – |
| 29 | A server's Markdown as plain text for every package | – | off (`markup: "text"`) | formatted hovers are what a language server gives | – (row 13 covers the sink) | W16 |
| 30 | A server's Markdown is text for a foreign package or foreign code; a site package's link shows its host, and a link with a query or fragment over 64 characters is text | links kept | into the default | costs nothing for a site's own content | one click sends the reader's code to a host the package chose | W6 |

Net: one protection leaves the default, the blocking question of row 22, for a notice that
names the host. Rows 1, 3 and 4 were weighed and kept, though the rule would allow lowering
them.

**The reader's action (row 6).** `by` takes the event that caused the call:
`run(output, { by: event })`. The kernel counts it as the reader's only if:

1. `event.isTrusted`, and it is a `click` or a `keydown` of Enter, Space or Mod+Enter (not
   `repeat`, not `isComposing`, not from another realm); or a `command` event whose `source`
   took a trusted `click` in the same task. A framework's synthetic event counts through its
   `nativeEvent`. The platform's getters are captured when the kernel starts.
2. It is younger than 5 s, the platform's transient activation, so a handler that saves first
   keeps the press.
3. It has admitted nothing before: an event is marked used whenever it is passed.

`by: "reader"` and `remote: true` are removed (a `TypeError` names the change). Every
framework-drawn control passes its own event; the editor's Mod+Enter passes its `keydown`.
`paidia/testing` and the conformance kit use a test token that only the kernel's Node entry
accepts, under the `node` export condition, refused where `document` exists. It stops honest
mistakes (a "Run all" helper, a wrapper passing the wrong flag), not a page script that waits
for the reader's next click: that script is the page.

**Foreign code and foreign packages (rows 7 to 9, 30).**

- Code is `foreign` when it comes from a share link, another user's entry (a custom storage
  adapter's entry is foreign unless it says `reader`), a collaborator's change, or the framed
  embed. A package is `foreign` when its base is none of the elements' default, a source in
  `configure({ sources })` or one the embed's script lists.
- The foreign registry's engines run at the default: no network list, no package renderer, no
  grammar on the page. A trusted connection refuses a foreign document (`foreign-engine`).
- **Foreign stays foreign through the reader's edits**, in the foreign engine, until `reset()`
  or the site's `code`. After the reader's first press on it, the reader's own trusted edits
  carry the admission to the new text; a change that is not the reader's (a server's format,
  rename, code action or completion text, a collaborator's change) drops it. `code =` the
  current foreign text keeps it foreign; `load(text, { provenance })` states it. Why: a
  downloaded file keeps its mark of origin when edited, and an edited link must never gain
  what the page's own code has.
- **Admission is per hash and class.** `check` (starting `lsp`, `sync`) or `run` (`produce`,
  `playground/action`); `run` includes `check`, and the site may repeat only the class the
  reader admitted. A foreign document is admitted only if it became the playground's text
  before the event, and only by a press on a control that names the act (Run, Activate); a
  click in the editor does not admit. The kernel refuses a request for a document whose current
  hash is not admitted.
- Items from a foreign package or foreign code never reach a site's item view; they show their
  text alternative.
- A foreign document may go to the site's remote after the blocking question, asked again
  whenever text that is not the reader's replaces it, in a remote session of its own. A foreign
  package never goes to a remote.

**The remote's notice (row 22).** Under `notice` the framework-drawn Run (the toolbar, an empty
`<paidia-control name="run">`, `<paidia-output controls>`) reads "Run on {host}" until the
reader has sent to that host from this page, and its press sends. The view, or a site's own
button, registers the element that names the host (`connection.names(element)`); the kernel's
capture listener records each trusted press's path. A press sends without the question only if
its path passed through a registered element that was connected, visible
(`checkVisibility()`) and held the host in its text when pressed; anything else gets the
blocking question, whose button is registered the same way. The notice is per host. The host is
the ASCII form of the URL's host, never shortened by the default sheet; a catalogue override
that drops `{host}` falls back to English. A role that receives text while the reader types is
named in its own words ("Checked on {host}"), and the indicator shows the host while the socket
is open. Foreign code always gets the question.

**Settings, for every row.** After the freeze (D108) a call may only tighten (`consent`
toward `ask`, `markup` to `text`), from the next act; anything else is `sandbox-frozen`. Every
value stricter than the default has a build flag and a record in `index.json`, so a late
`configure()` is a `sandbox-mismatch` before an engine starts. A switch's chunk that fails to
load fails the engine start.

**`autorun` (built, D123).** A mark is content placement, like `autoplay`: the boolean
attribute `autorun` on `<paidia-playground>`, the fence option `autorun`, `data-pg-autorun` for
`upgrade()`, or `configure({ defaults: { autorun: true } })` for every playground of the page.
`configure({ sandbox: { autorun: "off" } })` and the build flag `--autorun off` refuse every
mark, for a site that takes markup from strangers; the default is `"marked"`. A marked
playground runs only its original text: the page's markup when the element was parsed,
compared by hash (not a script's later `code`, a stored edit, a share link or a collaborator's
change), and only a composed document whose every part is the page's. It starts when the
playground is near the viewport and the document is visible, one at a time in document order,
only in the browser (a placement on a remote shows Run instead), never with Save-Data set, under
the limits of any run (D50, D57). A refused autorun shows the ordinary Run and nothing else. The
code is a feature chunk loaded only when a playground carries the mark (D107), admitted by the
kernel's internal path; there is no public `by: "auto"`.

**Residual risks at the default** (`docs/sandbox.md` states them): a site package's grammar
runs on the page's thread (the tokenizer's 500 ms limit per line, checked between matches);
processor and memory beyond the watchdog; the same process as the page in Firefox and possibly
WebKit (no shared memory, coarse timers; `frameSite` when a site asks); playgrounds of one
scope share an engine, and foreign documents share the foreign engine (a multi-user site gives
each user's entry a scope); a listed `network` origin can supply code; a content author can
place a control around misleading markup (a contained run); a site package's Markdown can carry
in a link what its server saw; an extension is the page.

### D110. Load near the viewport, lean builds, Markdown off the editor's path (2026-12-05)

The first work package of D108 (W1): three changes that need no new seam.

- **The `load` attribute** on `<paidia-playground>`, `<paidia-output>` and `<paidia-items>`:
  `visible` (the default) loads the element's implementation when it comes within one viewport
  of the visible area (one shared `IntersectionObserver`, `rootMargin: 100%`; at once where
  there is none), `idle` when the browser is idle (`requestIdleCallback`, else a timer),
  `click` on the first `pointerdown`, `focusin` or `keydown` in the element, `eager` when it is
  connected (the old behaviour). Until then the static view (D80) shows. A method, a property
  the implementation owns being set, `ready`, and an element that needs it load it at once: a
  view loads the playground its `for` (or `playground`) names, and a cell the cells its
  `depends-on` names (D92), whatever their own `load`; a hidden playground whose outputs are
  shown elsewhere keeps working. An `attach` playground, hidden until it mounts, comes near
  when the `<pre>` it attaches to does (D80), and `click` listens on both. The value is read
  when the element is connected and when it changes; `upgrade()` and the fences never set it.
  Why: a page whose playgrounds are below the fold paid 286 kB of script on load. The editor
  still loads when the element is first seen, focused or typed into, as before.
- **A host with no area waits on an ancestor (2026-12-06).** An empty view (0 px tall before it
  loads) in a clipping ancestor at a fractional offset (in WebKit, a rounded clip in a flex item) can get `isIntersecting: false` from
  WebKit while in view (the clip's edge is pixel-snapped, the target has no area to overlap it).
  `onceNear` (`shell.ts`) moves the wait, on the first non-intersecting entry whose
  `boundingClientRect` has zero area, to the nearest ancestor with a box; no layout is read in
  `connectedCallback`. The case that reproduces it (`tests/load.spec.ts`): an empty view in a
  flex item with `overflow: hidden` and a border radius, after a fractional height; drop the
  flex wrapper or the radius and WebKit reports true. The step fails in WebKit without the change.
- **Whitespace removed.** Vite's library mode keeps whitespace in ES output so that a
  bundler can read pure annotations; the element's files go to browsers as they are (from a
  site, a CDN, the npm package's `cdn/element/`), so `packages/element/build.ts` sets
  `minify: true` on the output when it minifies: about 8 % less script (the playground module
  from about 138 to 126.6 kB). `PG_NOMINIFY` still turns minifying off. `embed.js` is built
  by its own script and keeps its whitespace for now. The minifier writes a lazy import's
  specifier as a template literal, which the loader's guard (D88) did not read (the embed's
  tampered-lazy-chunk test caught it): `chunks.ts` reads a specifier in any of JavaScript's
  quotes, a template literal without `${` included, and the build fails on any other form of
  `import(`; `checks.sandbox-default` finds the frame's `allow-scripts` in any of JavaScript's
  quotes. The default's documents, headers and goldens are unchanged.
- **`marked` off the editor's static path.** `@codemirror/lsp-client` imports `marked` at its
  top and renders a server's Markdown synchronously. The element's build resolves that import to
  a stand-in (`packages/core/editor/marked.ts`): a `Marked` class that keeps the client's options
  and parses once `loadMarked()` has fetched the real one, which the library client's start
  calls (`core/lsp.ts`). Until it arrives (a server takes longer to start than 11 kB takes to
  load) a Markdown answer shows as escaped text. The `markdown` module now loads at `active`
  (Run or Activate), not with the editor; the editor chunk is 119.4 kB. The session's queries
  load it on first use, as before. W5 removes the library client and the stand-in with it.

**Measured** (2026-12-05, brotli, the configurations' script in every phase, three browsers):

| Configuration | W0 | W1 | Until near |
|---|---|---|---|
| `below-fold` | 286.5 kB | 264.3 kB | `define` only: 6.4 kB |
| `upgrade` | 287.8 kB | 265.4 kB | `define` and `upgrade`: 68.2 kB |
| `run`, `basic`, `full` | 286.5 kB | 264.3 kB | – |
| `headless` (a site's minified build) | 215.8 kB | 198.6 kB | – |
| `embed` | 291.1 kB | 268.9 kB | – |
| `wrappers` | 348.4 kB | 349.7 kB | – |

Module and configuration ceilings in `packages/element/modules.ts` moved to these sizes by
D108's rule, but for `wrappers`, which keeps its ceiling: a framework's build already
removed the whitespace, so only the additions show there. `define` grew by about 0.5 kB (the
observer, the four modes, waking what a view or cell needs), to 6.4 kB against D108's target
of 6 kB. Tests: `tests/load.spec.ts` (each mode, a method, a changed `load`, a view and a cell
that wake what they need), `tests/static.spec.ts` (an `attach` playground) and
`tests/configurations.spec.ts`, whose `below-fold` and `upgrade` pages now assert that nothing
but `define` (and `upgrade`) is fetched before a playground is near, in Chromium, Firefox and
WebKit; `core/editor/marked.test.ts`.

### D111. The kernel wall (2026-12-05)

The third work package of D108 (W2). The page's side of the sandbox moves into
`packages/kernel` behind one entry, admission runs inside the connection an engine is reached
through, and markup becomes nodes in one place. A reader or a site sees no change but removed
exports (below). The protocol, the manifest (`1`), the default's frame documents, header files,
goldens and escape tables are unchanged.

- **The package.** `packages/kernel/`: `config`, `sandbox`, `diagnose`, `frames`, `engine`,
  `registry`, `catalog` (the index, manifests, a package's provenance), `grammar` (a grammar
  fetched, checked against the manifest's `sha256`, parsed), `render-host`, `rpc`, `router`,
  `channel`, `hash`, `launch-remote`, `negotiation`, `probes`, `html`, `admit`, `connection`.
  The catalogue makes no highlighter: an entry carries a call that fetches its grammar as data
  (`grammarSource()`, D121) and `highlighterOf(entry)` (D112: `paidia/highlight`) builds one, so
  `upgrade()` resolving names loads none.
- **The wall.** Only `kernel/index.ts` is importable from outside the package (Biome
  `noRestrictedImports`, an error). Biome replaces a rule's options when a later override
  matches the same file, so each area's override repeats the wall's paths after a general one.
  W0's layer rules are errors too. The entry exports `configure`, `settings()` (a deep-frozen
  copy), `catalog`, `defaultBase`, `open`, `drawInFrame`, `toNodes`, `htmlOf`,
  `diagnoseSandbox`, `withLocale`, `PlaygroundError`, `RpcError`, `QUERIES`,
  `QUERY_NOTIFICATIONS`, `HOST_FEATURES_NAMED` and types: no port, frame, launcher, engine,
  registry or writable setting. `kernel/index.test.ts` holds the list; `npm-check` compares the
  npm package's built `kernel/index.js` with the source. `tests/wall.spec.ts` walks the object
  graph from a connection and from the model's handle on it, in three browsers, and finds no
  `MessagePort`, `HTMLIFrameElement` or `Window`.
- **The Node entry.** `kernel/node.ts`: `Engine` with an injected launcher, `Launcher`,
  `Launched`, `Client`, `Router`, `initializeOver(channel)` (a server's `initialize` on a raw
  channel, for the conformance kit) and `readerToken()`, which throws where `document` exists.
  Only `packages/conformance` and `packages/testing` import it (the lint). `paidia/conformance`
  exports `Launcher` beside `Engine`; `paidia/testing` adds the Node entry under the `node`
  export condition only (`testing/node.js`). The element's builds fail on a chunk that holds
  `node.ts`, found by the `NODE_ENTRY` marker it exports (`element/no-node-entry.ts`).
- **Connections.** `open(language, { base, scope, remote, trust, uri, follows })` gives a
  frozen object of getters and closures; the engine, its channel and its ports stay in
  closures. It has `manifest`, `package` (the catalogue entry, frozen), `uri`, `state` and
  `onState`, `failure`, `download`, `negotiated`, `remote`, `remoteWorkers`, `holders`,
  `foreign`, `suits(trust)`, `admit(why)`, `start(role, why)`, `sync`, `lsp`, `produce`,
  `action`, `request`, `notify`, `transport` (until D114), `shared`, `allowRemote`, `reset`,
  `release`, `stop` and `close`. A connection acts on its own document's URI only. `follows`
  names the connection it replaces (a provenance change moves foreign code to its own engine,
  D105): the reader's consents and the foreign registry pass to it.
- **Admission inside.** `kernel/admit.ts`, called by `start("run")` and `produce`; the rules
  stay D105's. A caller passes `Why = { by, document: { provenance, since, code, text,
  builds } }`, never a hash: the kernel hashes the composed text of a cell that builds on
  foreign code (D92), and at `produce` also the text the worker holds, so a document changed
  after the reader's run is refused. `by` is `"reader"`, `"host"`, `"auto"` or a reader token.
  An action, document sync and the language server are not gated, as before; each has its
  hook in `Admission` for W6. `request()` and `notify()` take only `QUERIES` and
  `$/cancelRequest`; `playground/produce`, `playground/action`, document sync and `initialize`
  go only through `produce`, `action`, `sync` and `lsp`.
- **One HTML sink.** `kernel/html.ts`: `toNodes(markup)` parses in a document with no
  browsing context, cleans the tree in place and returns the fragment; the tooltips append
  nodes. `htmlOf(nodes)` serialises them for `Hover.html` and the library client. A GritQL
  rule (`biome-plugins/no-html-sink.grit`) refuses every other sink D108 lists, outside the
  files it names with a reason each. A property test (fast-check, three browsers) holds that
  the output parses again to the same tree and holds only listed elements and attributes.
- **Frozen settings.** `configure()` after the first engine with the value in force is no
  change, not `sandbox-frozen`: a second `defineFrom()` of the same `define.js` after a run
  works.

**Departures from D108's sketch.**

- `trust` is the document's provenance (`page`, `reader`, `foreign`); `foreign` says which
  registry runs it, and `package` is the catalogue entry. `state` is a getter with `onState`,
  not a store; `sync` takes LSP's document-sync messages; `produce` returns the response (the
  `Run` handle stays the model's). `on()`, `names()` and `signal` are not built: nothing on the
  page side needs them before W6 and W8.
- `drawInFrame(options)` takes a container, the renderer's module (or `"built-in"`) and the
  item's data, not an item: the view picks the renderer.
- No kernel chunk of its own: one would load the engine with `define.js`. The export-list
  check runs on the source and on the npm package's `kernel/index.js`.
- The sink allows `table` (Markdown makes one) and renames an unknown element (`span`, `div`)
  instead of unwrapping it, so its serialisation parses to the same tree.
- The library client keeps a transport (`transport(why)`): queries pass, document sync goes to
  the connection whose URI it names, anything else is answered `-32601`. D114 removes it.
- The element's build sets `treeshake.moduleSideEffects` to false for the kernel's and the
  protocol's modules. Why: through one entry `define.js` otherwise loaded the whole kernel
  (30 kB).

**Removed exports** (`docs/migrating.md`): `Registry`, `registry` and `Language` from
`paidia/core` and `paidia/solid`; `Launcher` from `paidia/core` (now `paidia/conformance`); the
playground's `registry` option and `pg.registry` (now `pg.catalog`); the item views' `registry`
prop (now `catalog`).

**Measured** (2026-12-05, brotli). Modules, before and after: `upgrade` 62.2 → 10.3 kB (no
highlighter), `index` 14.6 → 7.1, `highlight` 64.5 → 61.3, `items-api` 11.8 → 7.3, `lsp` 1.1 →
0.5, `playground` 127.1 → 128.0 (connections, admission), `output` 121.5 → 122.4, `items`
118.7 → 119.5, `launch-remote` 1.5 → 2.3 (the remote's own validators, no longer in a shared
chunk), `loader` 1.3 → 1.4; the other rows within 0.1 kB. Ceilings moved by D108's rule. The
configurations stay within their ceilings, which do not move: `below-fold`, `run`, `basic`,
`full` 264.9 kB; `upgrade` 266.1; `headless` 202.9 (about 1.6 more: the connection and
admission); `embed` 270.1; `wrappers` 350.1. The `paidia` npm package packs to 775 kB; its ceilings in
`npm-budget.json` moved down.

### D112. The highlighter on tokenizer primitives, off the static path (2026-12-05)

The fourth work package of D108 (W3). The highlighter is `paidia/highlight`, built on Shiki's
tokenizer primitives, and a page loads it only when something colours code. The protocol, the
manifest (`1`) and the default sandbox are unchanged.

- **Primitives.** `core/highlight.ts` uses `@shikijs/primitive` 4.6.0 (MIT, released
  2026-11-02, already in the lock through `@shikijs/core`; now a direct dependency) with
  `@shikijs/engine-javascript`'s forgiving engine and the CSS-variables theme from
  `@shikijs/core`: no HTML printer, no `hast`. The interface is the same (`tokenize`,
  `tokenizeLine`, `toHtml`, `language`, `strict`) plus `spans(language, code)`, a fragment of
  text nodes and `<span class>` elements built with `textContent`, never markup, for the
  view. Why: the full highlighter is 48.5 kB lean, the primitives 33.6 kB (measured below), for
  the same tokens.
- **The same tokens.** `packages/conformance/token-equality.ts` holds the reference (the full
  `@shikijs/core` highlighter, as `core/highlight.ts` was) and compares tokens on sample text;
  `token-equality.test.ts` runs it on every grammar of this repository (the two templates, the
  echo fixture, the four test packages). Run as a script it takes other grammars: on the 13
  grammars of the languages repository (Effekt, Haskell, Lua, OCaml, OxCaml, Scheme, Standard
  ML, SQL and the five logic ones; 20 to 129 kB of source each) every token was equal
  (2026-12-05).
- **Off the static path.** `upgrade()` and the static view never imported it after D111 (the
  catalogue makes none); now the model does not either. `pg.tokens()` is empty until the
  chunk has loaded: the first call starts the load and the listeners are told when it is
  there; the editor loads it with CodeMirror; a code item loads it with the first item
  (`solid/items.tsx`). `escapeHtml` lives in `core/escape.ts`, so a view that only escapes
  does not reach the highlighter's chunk. The model's chunk fell from 129.7 to 79.4 kB.
- **`paidia/highlight`.** `Highlighter`, `highlighterOf`, `Grammar`, `Token`, `escapeHtml` and
  `highlight()` come from `paidia/highlight`; `paidia/core` exports only the `Token` type (the
  return type of `tokens()`). A site that colours code at build time imports `Highlighter`
  from there. The languages repository changes two imports (`ocaml/grammar.test.ts`,
  `oxcaml/grammar.test.ts`: `paidia/core` to `paidia/highlight`).
- **Modules.** A row `highlighter` (chunk `highlight`, loads at mount, needs `playground`)
  holds 33.6 kB; `editor` needs it (119.3 kB, ceiling unchanged); `playground` 129.7 to 79.4,
  `output` 124.0 to 73.8, `items` 121.1 to 70.9; `highlight` (the entry) 61.3 to 46.2.
  Ceilings by D108's rule.
- **Configurations** (brotli, every phase): `below-fold`, `run`, `basic`, `full` 249.9 kB,
  `upgrade` 251.1, `headless` 154.6, `embed` 255.1, `wrappers` 335.4. `upgrade` also holds a
  ceiling for the script before any block is near (`parse`): 16.9 kB, 17.3 kB with the 2 %.
  `headless` fetches no highlighter. Not yet below the later targets: the editor and Solid
  still load for `editor="none"` (D114, D118).
- **Tiny chunks** (2026-12-06). The bundler split two helpers, `escapeHtml` and `applyChanges`
  (108 and 362 bytes), into chunks of their own. `inlineTinyChunks` (`packages/element/chunks.ts`)
  merges a split under 1.1 kB that imports nothing into each importer (D117 raised the limit from 1 kB) as an immediate function
  (no name can meet the importer's), before the guard and the table; the chunk and its table
  entry are gone from the lists. A chunk imported lazily or in a form it does not read stays.
- **Rejected.** Precompiled grammars (D121). Making the model's `tokens()` asynchronous: it
  stays synchronous and honest about what it has.

### D113. Workers by role, files once (2026-12-05)

The fifth work package of D108 (W4). A package's workers start by role instead of all at the
first Run or the first editor, a file two workers list is fetched and counted once, and the
conformance kit checks that the workers that serve `outputs` work alone. The protocol and the
manifest (`1`) are unchanged; `index.json` gains an optional field.

- **Roles.** `packages/protocol/roles.ts`: `Role` (`outputs`, `lsp`), `workersFor(manifest,
  roles)` (the workers whose `serves` names a role; a role none serves is answered by the first
  worker, as the router already did), and `distinctBytes`, `roleBytes` and `variantsAt`, which
  count a download with each stored piece (a file's parts, or the file) once by its hash and
  split `runBytes` from `lazy` files. The build (`indexEntry`) and the host (`Engine.downloadOf`)
  both use them, so the index and Run's label agree.
- **`index.json`.** `variants[].roles` is `{ outputs?, lsp? }`, the compressed size of the files
  of the workers each served role needs, each file once. `bytes` and `runBytes` count a shared
  file once too (`indexEntry` summed it per worker). The field is optional, so an index built
  before D113 still validates. The host takes its numbers from the manifest, which the hash
  checks; the index's are for a size shown before the manifest and for tools.
- **The engine by role.** `Engine.activate(roles)` (all roles with no argument) fetches and
  starts the workers the roles need, one activation after another. The first start moves the
  state through `loading`, `starting` and `ready` and keeps the variant fallback (a file that
  does not come is no reason for another variant, as before); a role that starts later joins
  the running workers, leaves the state alone and fails on its own. Files are fetched per stored
  piece, by hash, once per activation, and a file already fetched for another worker is the
  same Blob. One frame serves the engine: its policy is the most any local worker of the
  variant needs, as before D113, so no default frame changes. `restart()` starts the workers
  that ran. `reset()` and `release()` go to the outputs worker only when it runs.
- **A worker that joins late** (`Router.add`, `join`): it is pending, and gets no broadcast,
  until the router has sent it the page's own `initialize` (what the engine recorded) and
  `initialized`; the engine then tells it each open document. From then on the router keeps what
  each worker answered to `initialize` and a client that initializes later is answered per
  worker from those, asking none again, so no worker is initialized twice (a language server
  would refuse it). A late worker is initialized with the params its activation names
  (`Engine.activate(roles, { initialize })`: `Connection.lsp` passes the session's own, D114), else
  with the page's last; a client that initializes while one is joining is held until it has
  joined and is answered with it (`Router`). Limit (2026-12-06): an `initialize` that comes while
  the late worker's files are still being fetched reaches the running worker alone, which is asked
  again, as it was before D113; the session sends one `initialize` per engine, so it does not arise.
- **The connection and the model.** `Connection.start(role, why, { roles })`: `run` and
  `action` start `outputs`, `lsp` starts `lsp`, and `roles` names others; the connection
  remembers the roles it started and waits for one being started, so several callers ask the
  engine once. `lsp(params, why, { roles })` and `downloadOf(roles)` follow. The model wants the
  language server's worker at the `full` rung (D114) when an element is attached, an editor
  exists, or `activate()` was called (its queries need it), and from then on always; until then it starts `outputs` for Run
  and carries `initialize` and the document through a client of that worker. Attaching an
  element to a model that ran so closes its headless document and starts the server's worker
  (it joins as above), whose session opens the document. Run's label (`language.download`) is `downloadOf` the model's roles. The editor
  rung that skips the server entirely (`editor="none"`) is another package's: its attach does not call
  the model's `attach`, so it takes this path with no change here.
- **The kit.** Check 8, `outputs alone`: for a package with a worker that does not serve
  `outputs`, the workers that do start alone, the first example's `run` outputs answer, and
  Run prints the example's `expected` text. `tests/packages/roles` has one worker per role and a
  file both list (the kit's and the browser tests' case); a package whose one worker serves both
  roles adds no check.

**Measured** (2026-12-05, on the languages repository's packages built against this
workspace, read only; compressed bytes, MB):

| Package | Run's label before | `outputs` alone | `lsp` alone | both |
|---|---|---|---|---|
| Python | 11.03 | 5.47 | 5.56 | 11.03 |
| OxCaml (wasm, js) | 6.65, 5.40 | 2.58, 1.32 | 4.08 | 6.65, 5.40 |
| Koka | 6.05 | 2.68 | 3.37 | 5.62 |
| OCaml (wasm, js) | 4.90, 3.98 | 1.94, 1.02 | 2.96 | 4.90, 3.98 |
| Agda | 57.55 | 28.77 | 28.77 | 28.79 |

Koka and Agda list files in both workers: their label falls (6.05 to 5.62 for both roles,
57.55 to 28.79) because a shared file counts once, and Run alone costs what `outputs` says.
Browser tests (Chromium, Firefox, WebKit): `tests/roles.spec.ts`. Vitest: `roles.test.ts`,
the router's late worker, the engine's roles, the connection's and model's starts, the kit's
`outputs alone`, `indexEntry`.

### D114. The editor ladder, one language-server client, read-only in place (2026-12-05)

The fifth work package of D108 (W5). D85's criteria hold (the languages' 45 browser tests pass
on the session in Chromium, Firefox and WebKit, 2026-12-05), so the library client goes and the
editor is built in two rungs.

- **The ladder.** The `editor` attribute (and `PlaygroundOptions.editor`, the property
  `editor`, `pg.update({ editor })`): `none` keeps the page's `<pre>` and downloads no editor
  (the model shows `.pg-static`, as before the editor loads), `basic` is CodeMirror alone (chunk
  `editor`, module `editor-basic`), `full` (the default) adds the language server's session and
  what the editor draws of it (chunk `editor-lsp`). `plain` came with D120. A value that is none
  of the three is `full`. It is live: raising it loads the chunk then (`#rungChanged`), lowering
  it keeps the text (`setServer(null)` empties the compartment, so the underlines, tokens and
  hints go with it; `none` destroys the editor and keeps `editor.text()`). Below `full` the model
  keeps no session and `state.server` is `none`; the queries answer nothing. A package without a
  worker that serves `lsp` has no session at any rung (its `state.server` was `none` already).
- **`EditorAdapter`.** The interface the model needs of an editor (`core/editor.ts`: `setServer`,
  `setReadOnly`, `setKeymap`, `applyRemote`, `applyLocal`, `selection`, `setText`, `setPrefix`,
  `link`, `mark`, `text`, `diagnostics`, `onDiagnostics`, `insert`, `focus`, `setTranslator`,
  `destroy`), the `EditorFactory` that makes one, and `attach(host, { editor })` taking a site's own.
  `Editor` (CodeMirror's) extends it with `view`. W14's `plain` editor is the first other one.
- **One client.** `core/lsp.ts`, `core/flush.ts`, `@codemirror/lsp-client`, `configure({ lsp })`,
  `PlaygroundOptions.lsp`, `Settings.lsp`, the kernel's `Connection.transport()` and its guarded
  routing of document sync (`Registry.owners`), `withLocale()` and the element build's stand-in for
  the client's `marked` import are gone. `htmlOf` stays for `Hover.html` (`queries/markup.ts`).
  The session now draws diagnostics through `linter(null)` inside the `editor-lsp` compartment, so
  that lowering the rung removes the lint state; the editor's own field (`reportDiagnostics`)
  keeps what `Editor.diagnostics()` and the model's `playground-diagnostics` read, mapped over
  typing. `@codemirror/lint`, which the library client brought in, is a direct dependency now
  (6.9.8, the version locked); `vscode-languageserver-protocol` and its two packages left the
  lock. The keys that went with the client are the rename key (F2) and the references list (their
  three phrases left `messages.ts` and the catalogues); format (Shift+Alt+F) and definition (F12)
  stay, the model's `rename()` and `references()` work. W13 (D94) brings them back as controls
  and keys. `markdown` (`marked`) loads at first use, only when a server's Markdown is rendered.
- **A run below `full`.** The worker reads the document it runs from what the page told it, and
  needs an `initialize` first; the session did both. Below `full` (or for a package with no `lsp`
  worker) the model sends the host's own `initialize` (`experimental.playground`: the version, the
  item kinds, the features; the page's `locale`) once per engine through `Connection.lsp`, and
  `didOpen`, `didChange` and `didClose` itself through `Connection.sync`, as a model with no
  editor did on the old client. Raising the rung to `full` closes that document (`didClose`) before
  the session opens it. D113 starts only the `outputs` worker on such a run, so `basic`
  downloads no `lsp` worker file; the `initialize` goes through `Connection.lsp` with the
  `outputs` role.
- **Read-only.** `readOnly` lives in a `Compartment` with `aria-readonly` (`Editor.setReadOnly`),
  reconfigured in place: the selection, scroll position and undo history stay (a change used to
  make the editor again; only `label` and `disable` still do). A read-only `basic` or `full`
  editor keeps selection, copy, hover and diagnostics; it refuses typing (CodeMirror), format
  (`applyEdits`, `format()`), rename and code actions (`#readOnly()`). `editor="none"` implies it.
- **Modules** (`packages/element/modules.ts`): `editor` is `editor-basic`; `lsp` is gone;
  `editor-lsp` (needs `editor-basic`, loads at `active`); `lsp-session` is declared by `full` and a
  server, or a query; `markdown` loads at `use`. A new configuration `readonly-none`: `editor="none"`
  with a site's own Edit button (a script that clears `readonly` and sets `editor="full"`; the
  stock toolbar has none, W9 adds the control): no editor chunk before Edit, one after, the code's
  box does not move.

**Measured** (2026-12-05, brotli, echo fixture, three browsers for the lists, Chromium for the
bytes). Modules: `editor-basic` 119.4 to 101.8 kB, `editor-lsp` 7.0, `lsp-session` 4.9 to 4.5,
`markdown` 10.9 to 10.6; `lsp` (1.2 kB) is gone. Configurations, the script a reader downloads
in every phase: `run` 134.5 kB (264.9: no editor), `basic` 236.4, `full` 248.1, `readonly-none`
248.1 after Edit (134.5 before), `below-fold` 248.1, `upgrade` 249.3, `headless` 91.8 (was
202.9: no library client), `embed` 241.4, `wrappers` 331.1. Ceilings moved by D108's rule, not to
its targets: those need W3's highlighter and W4's roles.

**Departures.** The rename and references keys are out until W13. No `editor` fence option or `data-pg-editor` (W9
and W18 own content placement). Facts relied on (2026-12-05): `@codemirror/lint` 6.9.8
`linter(null)` installs the lint state without a source; `EditorState.readOnly` and
`EditorView.contentAttributes` are reconfigurable in a compartment.

Tests: `tests/editor-rung.spec.ts` (the rung up and down with the text kept, no `editor-lsp`,
`lsp-session` or `marked` chunk on `basic`; read-only in place with the same `.cm-editor`, the
selection kept, typing, format and rename refused), `tests/configurations.spec.ts` (`readonly-none`;
`run` fetches no editor chunk, `basic` no session chunk), `core/playground.test.ts` (the host's
`initialize` below `full`, one per engine, the rung lowered live), and the old specs, now on the
session alone.

### D115. The default sandbox in the kernel (W6, 2026-12-05)

D109's rows 5 to 8, 12 and 22 (the kernel's part), built. The frame documents, header files and
`tests/packages/escape/expected/frame.json` do not change.

- **The reader's event** (`packages/kernel/reader.ts`, row 6). `By = Event | "host"`; the strings
  `"reader"` and `remote: true` throw a `TypeError` that says what to pass. An event counts if its
  type, time stamp and keys read through the platform's getters (taken once, by `startReader()`
  from `configure` and `open`; nothing runs at import), it is trusted, a `click`, a `keydown` of
  Enter or Space (not repeating, not composing) or Mod+Enter, or a `command` whose `source` took a
  trusted `click` in the same task, it is younger than 5 s and no other line of connections used it.
  `isTrusted` is an unforgeable own accessor, read from the event after `type` proved it real.
  A capture listener on the document records each trusted press's path when it is dispatched:
  which control names an act (`data-pg-act`, set by Run, Activate and the notice's buttons; a
  `command="--run"` or `--activate` names it itself) and which element names the remote's host.
- **Admission** (`admit.ts`, rows 5, 8). By hash and class (`check`, `run`); a press admits only
  if it names the act and is younger than the event that made the text the playground's
  (`since`). The composed document's most foreign part decides. No worker, the language server
  included, receives a foreign document before that. The reader's typing after the first press
  carries the admission (the text they last admitted, edited by them); any other change drops it.
  A site's `code = <the same foreign text>` stays foreign; `load(text, { provenance })` says the
  provenance; a custom adapter's entry is foreign unless it says reader.
- **Foreign engines on every page** (row 7). A foreign document and a foreign package run in an
  engine line of their own (`Registry.foreign`), at the default, whatever the page's `sandbox`.
  A foreign package (from a source `configure({ sources })` does not list, or no `integrity` where
  the site requires it: error `integrity-required`) has an empty grammar and no renderer, and is
  never remote.
- **Renderers** (row 12). `renderers` defaults to `"built-in"`; `"default"` is refused. `index.json`
  records the value (`renderersKey`, in `protocol/directory.ts`) and the page's must match.
- **Markup** (`toNodes`). A link shows its host after its words, `(host)`; a link whose query and
  fragment together exceed 64 characters is its text only, because a server could put what it saw
  in it.
- **The remote's kernel side** (row 22). `Connection.names(el)` registers the element that shows
  the host; consent is per host, and a foreign document asks its question in a session of its own,
  per hash.

**Measured** (2026-12-05, brotli). `define` 6.4 → 7.9 kB (the reader's listener and the settings'
validation; D108's target was 6), `index` 7.3 → 8.3, `playground` 128.0 → 129.6, `output` 122.4 →
124.0, `items` 119.5 → 121.1, `editor` 119.4 (ceiling only), `upgrade` 10.3 → 10.4, `highlight`
61.3 → 62.7; the ceilings in `modules.ts` moved by their rule (2 % over, to 100 B). `headless`
measures 205.8 kB, its ceiling 210.0 (was 205.3). The configurations' other ceilings and file
lists do not move. The `paidia` npm package packs to 870 kB (ceiling 870.4), `@paidia/protocol`
to 83 kB; new files `kernel/reader.js` and `renderers.js`. `renderersKey` is in
`packages/protocol/renderers.ts`, not `directory.ts`: `configure` needs it without the validators.

**Tests.** `tests/reader-action.spec.ts` (forgeries and presses, three browsers, on
`reader.html`); the hostile renderer and the linked outputs moved to the directory built with
`renderers: "package"` (the one built for a network list; `element.spec.ts` and
`hostile-index.spec.ts` hold the built-in default); `editor.spec.ts` holds the link rule.

**Departures and decisions.** The model's text load stays `loadText(text, { provenance })`:
`load` names the view's loader, and the facade (D117's work) may rename it. `consent: "notice"`
(the default's non-blocking notice) is left to W9; until then the question is blocking. Mod+Enter
in the editor is the keyboard form of Run and admits a foreign document like a press on Run (the
chord names the run itself); decided 2026-12-06. Where D116's controls meet this: a control's
state names its act (`run` or `activate`), the Solid control draws it as `data-pg-act`, and every
built-in press passes the reader's event (none: the site's own call, `"host"`).

### D116. Headless controls (2026-12-05)

The eighth work package of D108 (W7). What the toolbar's buttons show and do is data without a
DOM, in `packages/core/controls/` and the entry `paidia/controls`; the Solid toolbar draws it.
A reader sees no change; a site gets `control(pg, name)` and `defineControl`.

- **`Control`.** `{ name, messages?, needs?, state(snapshot, t), press?(pg, event, snapshot),
  view? }`. `state` is pure and returns `{ label, detail?, words?, disabled?, busy?, pressed?,
  hidden? }`. `words` is added to D108's shape: the name and tooltip when they say more than
  the label and detail (Run names the language it downloads). `messages` lists the catalogue
  keys the state says (a test checks each exists); `needs` the `modules.ts` rows the press
  needs; `view` a view of its own for a menu (its type comes with the view, W9). A press
  receives the reader's event and passes it on; presses never reject: a refused or failed run
  is the output's status.
- **The snapshot.** `state` reads a `ControlSnapshot`: `phase`, `state`, `outputs`, `progress`
  and `usesError` of the model's snapshot, and `ControlFacts` the snapshot does not carry (D117 moved them into the snapshot):
  the declared outputs and the language (known once the package loaded), and what the view
  knows of itself (`output`, `readOnly`, `keymap`, `examples`). All plain data, so a test builds
  one by hand; `controlSnapshot(pg, view)` builds one from a playground.
- **Built in** (names never contain a dot): `run` (Run; a package with nothing to run shows
  Activate until its server runs; the download's size in `detail` until the engine loaded),
  `stop`, `reset`, `activate` (that button on its own), `refresh` (a demand-only output's),
  `keymap` (a toggle), `examples` (a menu: no press, the view draws the choice), and `edit`
  (opt-in: in no stock toolbar, hidden while the code is editable; its press is
  `update({ readOnly: false })` until the model's own `edit()` lands, W9). A control with an
  `output` fact acts on that output: `<paidia-output controls>`'s Run, Refresh and Stop.
- **`defineControl` and `control`.** A third party's name has a dot (`acme.submit`); a name
  without one, a built-in's and a second definition throw. `control(pg, name, view?)` binds a
  definition to a playground: `state(t)`, `press(event)`, `subscribe(listener)`. Read through a
  tracked playground (`paidia/solid`), a read in a reactive scope follows the model.
- **The indicator's words and hold move** from `solid/status.ts` and `solid/hold.ts` to
  `core/controls/status.ts` and `hold.ts` with their tests, unchanged (500 ms before it shows,
  600 ms at least; D106). `paidia/solid` still exports `failureText`, `formatBytes`,
  `formatSeconds` and `playgroundStatus`, now from there.
- **The Solid toolbar** draws Run, Stop and Reset, and `<paidia-output controls>` its Run,
  Refresh and Stop, with one `BoundControl` over `control()`; Keymap and Examples take their
  label, state and visibility from their definitions and keep their own choice handlers (a
  checkbox and a `<select>` give an explicit value). The markup, parts and slots are as before.
- **The entry.** `paidia/controls` is an element build entry (`controls.js`) beside
  `paidia/highlight` and `paidia/items`; the views import the shared chunk. New message key
  `edit` ("Edit"). Row `controls` in `modules.ts`: it holds the translator and the English
  catalogue that the words need (9.4 kB, 2 % rule); `playground` and `output` need it, so their
  rows shrink by the same bytes. A `<paidia-control>` and the view's own use follow in W9.
- **Not done:** the reader's event as `by` (W6 changes `RunOptions.by`; the presses pass
  `{ by: "reader" }` until then); `<paidia-control>`, `commandfor`, the `toolbar` attribute's
  `edit` (W9).

### D117. The model core, features and the facade (W8, 2026-12-06)

The ninth work package of D108. `core/playground.ts` is split: `core/model/` (the model),
`core/features/` (what a playground has beyond the core) and `core/facade.ts` (the documented
`Playground`). A reader sees no change; a site that bundles its own gets `createModel()`.

- **The model.** `Model` (`model/model.ts`) holds the store, the document and its parts with
  their provenance, the run, the live and change outputs, the editor machinery, `seed`, `use`,
  `loadFeature(name)` (a built-in feature by its name in `modules.ts`) and `loadText(text,
  { provenance })` (the documented text loader; the two names stay apart). `createModel(options)`
  makes one with the features `use()` gives it and no other; a bundler drops the rest.
  `createPlayground()` (`facade.ts`) is a `Model` with loaders for the built-in features and the
  documented methods that call them. The snapshot keys of a feature that is not in hold their
  empty values. The core is 2,319 lines as built; the plan's 1,700 was an estimate: the run, the
  live outputs, the editor's life and the engine's placement are the core, and they are most of it.
- **`Feature` and `FeatureHost`** (`model/feature.ts`). `{ name, needs?, install(host) }`;
  the host gives the public model, `slice(initial, derive?)` (snapshot keys the feature owns;
  built-in ones sit at the top of the snapshot, a third party's under `snapshot.ext[name]`
  and its name has a dot), `document(contribute)` (parts before the reader's, each with
  `provenance`; absent means `foreign`), `onCode`, `link(methods, notifications?)` and
  `onDispose`. A built-in feature (`builtin()`) also gets `host.core` (`model/internals.ts`):
  the connection, the composed document and its trust, the editor, and the hooks of
  `EngineClient`. **Unstable until 1.0.0**: a hook that has one user at the release goes, and
  each hook's comment names the user it expects next. `paidia/core` exports `createModel`,
  `Model` and the feature types, and the built-in features by name, one module each, so a bundler
  drops what a site does not import: `lspFeature`, `storageFeature`, `shareFeature`,
  `examplesFeature`, `marksFeature`, `remoteFeature` and `cellsFeature` (and their API types,
  `LspApi`, `StorageApi`, ...). `createModel` imports none of them: `headless` does not either.
  Third-party features, `configure({ features })` and a `paidia/feature` subpath are W18's.
- **`link()`** reaches the kernel's closed list of queries (`QUERIES`, `QUERY_NOTIFICATIONS`)
  and nothing else. Document sync, `initialize`, `start`, `produce` and `playground/action` are
  refused with a `TypeError`; a test proves each.
- **Admission sees the composed document's parts.** The document is the parts features put
  before the reader's own, then the reader's. The most foreign part decides the engine and what a
  press admits (D115); a part that does not say who wrote it is foreign. A cell is such a part,
  with the provenance of the playground it is.
- **The features, one commit each:** `lsp` (the session, queries and the editor's client;
  headless initialize and sync stay in the core because a run needs them), `storage` (file
  `stored.ts`, so its chunk has its own name) and `share`, `examples`, `marks` (marks, links,
  the pointer's range; paid for by use: the facade loads it at the first `mark()` or `link()`,
  or the first read of `marked`, `linked` or `hovered`, which an item with ranges makes, and a
  call made before it is in waits for it), `remote` (the consent, its state and the elements that name the host; the
  facade loads it when a playground names a remote or its package has one; **without it a
  model starts no worker on a remote**, `remote-consent`), and `cells` (`dependsOn`,
  `uses`, `usesError`; paid for by use: loaded only for a playground that has a `dependsOn`.
  A playground with an `id` registers itself in the core, so the dependent's feature finds it
  and a page with no `depends-on` downloads nothing of it). Rows in
  `modules.ts`: `lsp` (replacing `lsp-session`), `stored`, `share`, `storage-codec`
  (the format they share), `examples`, `marks`, `remote`, `cells`.
- **Hooks of `EngineClient` added with them,** each with one user today: `options`, `bind`,
  `state`, `refuse` and `held` (the remote's consent; next: cells' cycle error, W17's
  `autorun`), `hover` (marks; next: the lsp hover card), `declared` and `beforeRun` (cells;
  next: W12's stdin and argv up front or W17's `autorun`), and the internals `trust`, `prefix`,
  `placeEngine` (cells; next: the remote), `scheduleLive`, `syncDocument`.
- **Read-only.** A share link or a stored entry never replaces the code of a read-only
  playground, `readOnly` or `editor="none"` (which implies it): both are ignored, with one
  console note. The model knows the rung, so the model does it. A document from a link therefore
  never reaches a `none` block; `reader-action.spec.ts`'s `none` row takes its foreign document
  from a cell the block builds on, which a link filled, and proves the same admission.
  `loadText(text, { provenance })` and the custom storage adapter's default (N2, D115) are as before.
- **`ControlFacts` is gone.** The snapshot carries the declared outputs, the language
  (`language`, empty until the package loads), `readOnly`, `keymap` and the example count; a
  control's `ControlSnapshot` is a pick of it, and what only a view knows (`output`) is
  `ViewFacts`. `tokens()` stays empty until the highlighter loads.
- **Tests.** The model's tests run on the facade. A feature that talks to an engine (`lsp`,
  `cells`, and the document's parts) is tested alone on the model core over the echo fixture's
  worker under Node (`features/engine-features.test.ts`, through `paidia/testing`'s Engine); the
  `remote` has no Node worker, so its consent is held by the facade's rows in `playground.test.ts`
  and its error state by `model/feature.test.ts`. The language server's queries are also tested
  through the session (`lsp-session.test.ts`) and the facade (`playground-session.test.ts`).
- **Sizes.** The `playground` chunk did not grow (76.3 kB, ceiling 77.9 kB). `lsp` 6.8 kB;
  `stored` 0.9, `share` 0.5, `storage-codec` 1.6, `marks` 0.4, `cells` 0.7, `remote` 0.9,
  `examples` 0.3 kB. `headless` (`createModel` and one run) is 37.6 kB (ceiling 38.3 kB), not the
  34 kB the plan named. **The row is reopened** with that reason: the miss is the kernel (27 kB
  against the decision's 21 kB estimate), not the model (10.6 kB, inside its 9 to 12 kB
  estimate), so moving more out of the model cannot reach 34 kB; a kernel trim is later work.
  Pages that declare neither marks nor a `depends-on` fetch no chunk the playground did not
  fetch before; the build inlines the two tiny shared chunks (`prefix`, the bundler's runtime)
  where it split them (`chunks.ts`, limit 1.1 kB).
- **Not done, on purpose:** `loadText` on the element (nothing is built without a user; the
  element's `value` is the site's text).

### D118. The view package, the shell and `<paidia-control>` (W9a, 2026-12-06)

The playground's own view is plain DOM, with no framework; the first of the views that D108's
amendments move off Solid. Solid draws only the rich panes, until their views follow (W9b).

- **`packages/view`** holds the views and `dom.ts`, three helpers (1.1 kB brotli together): `h()`
  and `s()` make an element with `createElement`, attributes, `textContent` and listeners (never
  `style`, never markup: `toNodes` stays the one HTML sink); `keyedList()` keeps each item's node
  and moves only the nodes outside the longest increasing run of old positions (`stayingIndices`),
  with `moveBefore()` where the browser has it and `insertBefore()` elsewhere (feature-detected;
  a node that cannot move that way is inserted); `outputSink()` appends text to the last text
  node and writes once per animation frame. A view subscribes to the model's `select()` slices
  and sets only what changed (`set` and `setText` write a value only when it differs).
  The shell is `mountPlayground()`: toolbar built on `paidia/controls` (`drawControl`), the
  indicator, tabs and one pane for text and ANSI, the live region, and the translator
  (`createViewMessages`). The default sheet moved from `packages/solid/playground.css` to
  `packages/view/playground.css`; `paidia/solid/playground.css` is still exported, from the new
  path.
- **`<paidia-playground>` renders it.** The element is a plain-DOM class (`element/playground.ts`);
  Solid loads (a chunk of its own, `rich-pane`) only when an output has an item that is not text
  or ANSI, or the remote's consent question is asked. Solid delegates events at the container it
  renders into, so that container stays in the page (`display: contents`, class `pg-rich`) and
  takes the base pane's place. A page with `editor="none"` and a language that prints text
  fetches no Solid and no rich chunk (`run`, below).
- **`<paidia-control for name output>`** draws a control of `paidia/controls` or wraps the
  site's own element. Empty, it draws the framework's button in its shadow root and keeps the
  box of that button until then (`static.css`). With a child, it is the site's: the element
  keeps `disabled`, `aria-busy` and `aria-pressed` on it (only those it set; the site's own
  stay) and the press goes through `commandfor` or a click. A control a site defined
  (`Control.view`, typed as `view(host, control, ctx) -> { update, destroy }`) gets a host
  element in the light DOM, slotted into the control's place. States: `disabled`, `busy`,
  `running`, `problem`, `unavailable`, `pressed`. The part, slots and tokens of the toolbar's
  buttons are the same.
- **The `edit` control**, never in the stock toolbar: a site names it (`toolbar`, `<paidia-control
  name="edit">`, `commandfor` with `--edit`) or calls `edit({ editor? })`. It clears `readonly`
  and, from `editor="none"`, raises the rung to the call's, else `configure({ defaults: {
  editor } })`, else `full`. Hidden while the code is editable. Fences and `upgrade()` take
  `editor`; `upgrade()` also `readonly` (`data-pg-readonly`).
- **`configure({ defaults })`** (`editor`, `autorun`; `autorun` marks every playground, D123).
- **Consent `notice`** (D109 row 22): the default. The Run the framework draws reads "Run on
  {host}" (the ASCII host) until the reader has sent code to that host; the drawn button is
  registered with `nameRemoteHost()` and its trusted press agrees. A site's own button,
  `run()` from a script and foreign code ask, as in `ask`. `ask` and `site` stay; `hostShown`
  is gone.
- **Any site that produces HTML**, for `<paidia-playground>`: its light DOM, attributes and
  siblings are never changed; a removal and reinsertion in one task keeps the editor (the
  teardown waits for a microtask and checks `isConnected`; `connectedMoveCallback` keeps
  everything); the page's text is live (a `MutationObserver` on the element's subtree and on
  the attached `<pre>`, nothing document-wide); the echo rule holds the last 32 reported texts
  and ignores a write of one of them, also a late one; the element is form-associated
  (`ElementInternals`, `setFormValue` on every change and, from the shell, from the page's text
  before the chunk loads); `name`, `form`, `labels`, `value` (was `code`), `defaultValue`;
  `formResetCallback` is `reset()`, `formDisabledCallback` read-only, `formStateRestoreCallback`
  only in mode `restore`, never when read-only or `storage` is `none`, never a run; `input` per
  reader change, `change` when the reader leaves the editor changed, both after `value` holds
  the text (the editor's own `input` stops at the shadow root); event names lowercase with
  dashes, bubbling, composed, JSON details; `playground-change`'s detail is `{ changes, value,
  by }`. The wrappers keep their `code` prop and write `value` until their rewrite (W9c).
- **Deviations from the brief, with reasons.** The Solid `<Playground>` of `paidia/solid`
  stays (it is not used by the elements): the consumer site that tests the npm package imports
  it, and its replacement is W9c's. The generators' wrapper events leave out `input` and
  `change`: they are DOM events a framework already types. The `--format` and `--copy`
  commands are not added.
- **Measured** (2026-12-06, brotli, Chromium): the `run` configuration (`editor="none"`, a
  language that prints text) 68.0 kB, from 128.3 kB (budget 69.4 kB; the 48 kB target needs the
  model's own 28 kB to shrink, not the view: `playground` is 53.8 kB, of which the view is
  about 8 kB); `parts` (`run` and a `<paidia-control>`) 69.7 kB, the control's chunk 1.7 kB.
  `full` 245.5 kB, `basic` 233.5 kB, `readonly-none` 247.1 kB (with the control's chunk), the
  wrappers' page 331.1 kB: budgets moved up 2 % over the measure.
- **Tests:** one `element` spec with steps for the guarantees (three browsers), one for
  `<paidia-control>`, the consent specs of `remote` (`notice` names the host and sends on the
  drawn Run, a site's button asks, `site` says nothing; `ask` holds, as before), `readonly-none`
  with the Edit control, `parts`, and `stayingIndices` by unit test.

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

### D119. Switches as directories (W10, 2026-12-06)

The tenth work package of D108. A security switch is a directory of `packages/sandbox/`; the
default is `frame/`. Nothing else knows a switch's rules. The author approved moving the
escape tables with their bytes unchanged (2026-12-05); no frame document, header file, golden
or table of the default changes, and `checks.sandbox-default` passes without `--update`.

- **The parts.** `validate.ts` (synchronous, a `TypeError` at the call, in `define.js`),
  `page.ts` (a chunk loaded through the loader's guard at the first engine, only when the
  page's value is not the default), `build.ts` and `verify.ts` (Node only), `policy.ts` where
  the switch changes the frame's policy, and `expected.json`, its escape table. `switch.ts`
  holds the types (`Switch<S>`, `PageHooks`, `PageHost`); `index.ts` is the registry, an id and
  a lazy import of its `page.ts`. Built: `network` (D105) and `renderers` (D109 row 12);
  `autorun`, `markup` and `frameSite` follow in their packages. The set is closed.
- **What moved.** `frame/policy.ts` to `sandbox/frame/policy.ts`, without the network's rules:
  `policies`, `expectedPolicy` and `policyMatches` take the directives a switch adds (`extra`),
  and the network switch's `policy.ts` holds `connectSrc`, `withNetwork` (written without the
  frame's module, so that the page chunk shares no file with the kernel and a bundler adds no
  request to a default page), `networkOf` and the
  `connect-src` a page lists for an inline frame (`withPageConnect`, used by `headers`).
  `validateNetwork` is `network/validate.ts`; the renderers value's validator
  `renderers/validate.ts`; `networkFrames` and the record `network/build.ts`; the flag, the
  record and the note about renderers a manifest declares `renderers/build.ts`; the record,
  header and meta `connect-src` checks of `paidia verify` `network/verify.ts` and
  `renderers/verify.ts`. The default frames' structural checks stay in `build/verify.ts`: they
  are one class with the network frames' (same document, another policy).
- **The kernel's side.** `kernel/switches.ts` loads a switch's page side once per value;
  `registry.ts` opens a worker frame through `networkHooks(host)`, where `host` is what the
  kernel lends a page side (`frameSource`, `openFrame`, `openInlineFrame`: nothing else, so a
  page chunk imports no kernel module and costs 0.8 kB), and `catalog.ts` asks
  `rendererAllowed`. Both are loaded at the first engine: a chunk that fails to load is a
  `package-invalid` error naming the switch, the start fails, and the next start tries again.
  Foreign code asks for none: it runs at the default (D115).
- **After the freeze a call may only tighten.** `sandbox-frozen` is raised only by a call that
  widens or changes a switch: a shorter `network` list, fewer `renderers` (`"package"`, then
  ids, then `"built-in"`) and `consent: "ask"` apply from the next engine, the same values pass.
  Every stricter value has a build flag and a record in `index.json`, so a page and a build that
  differ are a `sandbox-mismatch` before an engine starts. `renderers` takes `"built-in"`, `"package"`
  or a list of package ids (the list was built with D115).
- **`sandbox.level` is gone** from code, types and docs: the key is an unknown key.
- **The tables.** `tests/packages/escape/expected/frame.json` and `frame-network.json` moved to
  `packages/sandbox/frame/expected.json` and `packages/sandbox/network/expected.json`
  (renames, bytes unchanged; the `level` field they hold is data and stays). The `renderers`
  switch has a table of its own, `renderers/expected.json`: the hostile package's attempts on
  a page whose only lowered switch is `renderers`, the same rows as the default's. Each switch
  has its own test build: `<out>-network` lowers `network` alone (it no longer lowers
  `renderers`, as D115 had it) and `<out>-renderers` lowers `renderers` alone, each on two
  ports (full headers, none), so the e2e run uses nine ports. Foreign code on each lowered
  page runs against `frame/expected.json`.
- **The default's chunk graph.** The build names a switch's page chunk `sandbox-<switch>-<hash>`.
  `checks.sandbox-default` fails when a chunk imports one statically, so a default page reaches
  nothing of `packages/sandbox/` but `frame/` (in the kernel's chunks) and the validators (in
  `define.js`); a unit test holds the same for the sources and keeps the validators together
  under 1.5 kB of brotli (823 B measured). Rows `sandbox-network` (800 B) and
  `sandbox-renderers` (100 B) in `modules.ts`; `define` falls from 8.0 to 7.6 kB (the network
  policy code left it), and the `upgrade` row stays at 11.1 kB (the catalogue is handed the renderers check by the registry, `useRendererGate`, so a page that only upgrades blocks does not load the switch).
- **Imports.** The kernel imports the registry and the lent host; the frame reads `networkOf`
  from `sandbox/network/policy.ts`; the build tools, `headers` and the tests read the Node-side
  files (a unit test lists the allowed importers). Biome's wall (D111) exempts `packages/sandbox`,
  the kernel's own.

**Amended 2026-12-11 (D131).** No test holds the validators together under 1.5 kB. They stay
synchronous and in `define.js`; what reaches the kernel's entries statically is tested as before.

### D120. The `plain` editor (W14, 2026-12-06)

The ladder gains a rung between `none` and `basic` (D114): `editor="plain"` is a labelled
`<textarea>` in the code's box, for a page that wants the browser's own field (touch, spelling
off, screen readers, input methods, undo) and no colours while typing. It is one chunk,
`editor-plain` (`core/editor/plain.ts`, 2.1 kB brotli), and brings no CodeMirror, no highlighter
and no language server: the page's `<pre>`, coloured by the build, shows until the field is made,
and a model at this rung keeps no session, as at `basic`.

- **Behind `EditorAdapter`.** `createPlainEditor(options)` implements the adapter the model
  already uses; the model picks it for the rung (a site's own editor given to `attach()` wins at
  every rung and still gets the highlighter). What a textarea cannot show is left out and answers
  nothing: the hidden parts of a cell (`prefixLines` is 0, `setPrefix()` does nothing), marks and
  links, diagnostics, Vim's keys. The code the model holds, the document it runs and the
  positions of its queries are unchanged, since the model composes them, not the editor.
- **Keys.** Ctrl/⌘+Enter runs, and the press is the reader's action (D115: the model gets the
  key's own event). Tab indents by the language's indent unit, or each selected line, and
  Shift+Tab takes one unit away, through `document.execCommand("insertText")` so that the
  browser's undo keeps the step (the only way to edit a textarea and keep it; where a browser
  refuses it, `setRangeText` and a synthetic `input`). Escape, then Tab, leaves the field: the
  rule of CodeMirror's tab focus mode, held until another key or the blur, and said in the
  field's description (`keysIndent`, `keysRun`: no new message). Tab does not indent in a
  read-only field.
- **Typed input.** An `input` event is typed unless its `inputType` is `historyUndo` or
  `historyRedo`, the split CodeMirror makes with its `input.type`, paste, drop and delete events:
  provenance (D115) treats the reader's typing, pasting and corrections alike. The site's calls
  (`insert`, `applyLocal`, `setText`) set the value directly, so a browser may drop its undo
  steps; `applyRemote` maps the selection through the changes and tells only `onChange`.
- **Read-only** is the field's own `readonly`, changed in place: the selection and the scroll stay,
  and the field is `aria-readonly` as a screen reader knows it. `editor="none"` implies it (D118).
- **Nothing shifts the code (D106).** The field reads the tokens `.pg-static` reads (font, size,
  line height, `editor-padding-block`, `pad`, background, border, radius) and wraps as the
  `<pre>` does (`pre-wrap`, no break inside a word), and grows with its lines: the height is the
  content's, set through the CSSOM (no `style` attribute) when the text or the width changes. The
  test compares the box of the `none` rung with that of `plain`, and the box grows by a line when
  a line is typed. A coarse pointer gets 16 px at least, as CodeMirror does, against iOS's zoom
  on focus. The field has the parts `editor-view`, `editor-scroller` and `editor-content`.
- **A change of rung.** Between `plain` and `basic` or `full` the editor is made again with the
  text it held (the browser's undo does not carry over); `none` and the others as before; a
  lowered CodeMirror editor now also removes its description and live region from the shadow
  root, which a rebuild left behind.
- **Where it is accepted:** the `editor` attribute, `pg.update({ editor })`, `edit({ editor })`,
  `configure({ defaults: { editor } })`, a fence's and `upgrade()`'s `editor`.
- **No axe.** The repository has no axe; `axe-core` is MPL-2.0, outside D73's list of
  dependencies for the permissive code (checked 2026-12-06). The field is proved by its
  accessibility tree in three browsers: the role `textbox`, the playground's label as its name and
  the keys as its description, and a click on a `<label>` of the element focuses it.
- **Sizes** (brotli, 2026-12-06): `editor-plain` 2.1 kB (budget 2.2 kB). The tested configuration
  `plain` (`editor="plain"`, code coloured by the build, a text-only language) is 68.6 kB against
  `run`'s 66.5 kB: the 51 kB the decision gave was set before the base was measured, and `plain`
  adds only its chunk to the base the `none` rung already needs. No CodeMirror and no highlighter
  chunk is fetched (the configuration asserts it).
- **The label (left open by an earlier integration).** A real click on the `<label>` of the
  form control timed out in the gate's WebKit only, and the test had used the DOM's `click()`,
  blaming missing fonts. The element was never at fault. The sandbox has fonts (DejaVu) but
  `makeFontsConf` includes `/etc/fonts/conf.d`, which the sandbox lacks, so fontconfig has no
  rule that maps `serif`, `sans-serif`, `monospace` or `system-ui` to a family. WebKitGTK then
  gives text in a generic family the right width and **no ascent or descent**: the probe in the
  gate gave `Code` a box of 41.6 by 0 px in `serif`, `sans-serif`, `system-ui`, `monospace` and
  the default, and 41.0 by 19 px in `DejaVu Sans`. An inline label with no height is not
  visible to Playwright and has nothing to hit. The gate's fonts file now includes the
  fontconfig package's own `conf.d` (`modules/dev/e2e.nix`), as every desktop has it, and the test
  clicks for real in all three browsers; it passes in the gate's WebKit (`checks.e2e` filtered to
  it, before and after). A reader's click on a label does focus the code.

### D121. Precompiled grammars (W15, 2026-12-06)

The grammar's patterns are translated from Oniguruma to JavaScript once, at build time, and a
page reads the grammar with the result as data, in place of the grammar file. The translator
(`oniguruma-to-es`) is a chunk of its own that a page whose grammars are all compiled never
fetches. The protocol gains one optional manifest field; the manifest stays `1`.

- **The compiled form** (`packages/protocol/compiled-grammar.ts`, `schemas/compiled-grammar.v1.json`):
  JSON `{ compiled: 1, grammar, definition, patterns, templates }`. `grammar` is the sha256 of
  the grammar file the form was made from (the manifest's `grammar.hash`); `definition` is that
  file's JSON, unchanged, which the tokenizer reads; `patterns` maps a pattern string to
  `{ source, flags }`, the flags from `dgimsuvy`, each once, with `d` (the tokenizer reads
  indices) and `g` or `y` (it sets `lastIndex`). The key is the exact string the tokenizer gives
  the regex engine, not the grammar's field: the tokenizer rewrites `\z` and blanks `\A` and `\G`
  by where a rule may match, so each pattern with an anchor has up to four keys
  (`patternVariants` in `build/grammar-compile.ts`). A page builds each with
  `new RegExp(source, flags)` (`readCompiled`, `core/grammar-engine.ts`): never imported, never
  evaluated (N5). Shiki's precompiled language modules, JavaScript with regex literals, are not
  used: importing one runs a package's code.
- **Back references.** An `end` or `while` pattern with `\N` is built by the tokenizer at run
  time: it writes the begin match's text over each `\N`, each character that means something to a
  pattern escaped with a backslash (`resolveBackReferences`, and `escapeRegExpCharacters`, of
  `vscode-textmate`), so the string the engine gets is unbounded. The form keeps such a pattern
  as a template: `segments` (the pattern's text around its references, the tokenizer's own split
  on `\(\d+)`), `refs` (the capture each names), `parts` (the translated expression's source
  around them, translated once with a private-use character standing for each reference, which the
  translator keeps) and `flags`. The page matches the string it is asked for against the segments
  (`^s0(.*?)s1…$`), unescapes the captured text, escapes it for JavaScript and writes it between
  the parts: the same textual substitution the tokenizer makes, still `new RegExp(source,
  flags)`. A template whose translation does not keep each reference once, in order, is not
  compiled. Lua, OCaml and OxCaml (`\]\1\]`, `(\|)(\2)(})`) use it.
- **The manifest** gains `grammar.compiled?: { path, hash? }`. `assemble` writes the file beside
  the grammar (`<name>.compiled.json`) and its hash. **A grammar is fetched when something first
  highlights** (the editor, a code item, `tokens()`, `highlight()`), not when the catalogue makes
  the entry: the entry carries `grammarSource()`, one memoized promise (`kernel/grammar.ts`), so
  a page with `editor="none"` and build-coloured code fetches none. That call fetches the compiled
  file instead of the grammar file, and only on a failure of it the grammar file: the host checks the
  file's hash as it checks the grammar's, and the form's `grammar` against `grammar.hash`, so a
  form can never describe another grammar. A form that is missing, fails a check, or lacks its
  grammar is dropped with one console note (`paidia: <id>: the compiled grammar is not used…`),
  the grammar file is fetched and its patterns are translated as before; a form with a pattern
  that does not build leaves the form's own grammar (equal to the file's: the build checks it) to
  the translator, with one note, and no second fetch. A foreign package has no grammar at the
  default (D115): `grammarSource()` gives an empty grammar and fetches nothing. Build-time highlighting (`paidia/highlight`) reads the grammar file.
- **When it compiles** (`build/grammar-compile.ts`). Each pattern of the grammar translates with
  the engine's own options at target `ES2024` (flag `v`: Chrome 112, Firefox 116, Safari 17), and
  the grammar compiles only if the form's grammar equals the file, the tokens of the package's
  examples, its sample files (two levels, 200 kB) and the grammar file itself equal the
  translated grammar's, and every pattern the tokenizer asked for is in the form. Otherwise
  `assemble` prints `<grammar>: not compiled, shipped as source only: <reason>` and ships the
  grammar alone. Never compiled: a pattern whose translation carries options beyond source and
  flags (`rawOptions`: a `\G` inside an alternative, which the translator wraps in a search of
  its own, `clip_search`, and hidden or transferred captures); those need the translator's
  `EmulatedRegExp`, a class that is not `new RegExp` and not a direct dependency.
- **Who runs it.** `assemble` imports `grammar-compile.ts` only if Shiki is beside it: the
  builder of D77 has no `node_modules`, so `mkLanguage` compiles only when given `nodeModules`
  (this flake's `packages.node-modules`); without it the derivation is what it was and prints
  `not compiled (the builder has no node_modules for Shiki)`. The closure adds
  `build/grammar-compile.ts` and `core/grammar-engine.ts` to what a language's derivation may
  depend on (`languageInputs`). `--no-compile` and `assemble(dir, source, { compile: false })`
  skip it. This repository's templates and the echo fixture pass `nodeModules`. **What the
  languages repository does** to get compiled grammars: pass `nodeModules =
  inputs.paidia.packages.${system}.node-modules` to each `mkLanguage` (its flake input is moved
  to a revision with D121 first); nothing else changes, and a grammar that does not compile ships
  as before.
- **The kit** (`paidia check`): the file and its hash like any file; then the form against the
  grammar on the examples and the package's files, with the same comparison as the build (a form
  made elsewhere, or for another grammar file, fails: `FAIL compiled grammar: …`).
  `packages/conformance/token-equality.ts <grammar.json>…` also says whether each compiles, its
  brotli size as source and compiled, and why not.
- **Two chunks.** The highlighter (`core/highlight.ts`) uses Shiki's scanner
  (`JavaScriptScanner` of `@shikijs/engine-javascript`) with a constructor that looks a pattern up
  in the compiled form and calls the translator only for one it lacks, so the compiled path holds
  no `oniguruma-to-es`. The translator is `core/highlight-translate.ts`, the chunk
  `highlight-translate` (in the loader's chunk table like every chunk). The kernel may not import
  it (D111: no highlighter in the kernel), so `highlighterOf(entry)` (`core/highlight.ts`, also
  `paidia/highlight`) is asynchronous: it calls `entry.grammarSource()` and makes the highlighter
  from the grammar and its compiled form, or loads the translator, and keeps the promise with the
  entry (a grammar with no rules, a foreign package's, needs neither). The model starts it with
  the editor's chunk (`#loadHighlight`) and `tokens()` is empty until it is there, as before. The
  entry's `grammar` is the scope name, which the highlighter maps to the grammar's name. The
  resolver the first version registered with the catalogue (`useResolver`) and the top-level await
  it needed are gone: a top-level await split the chunks of every importer, grew several rows, and
  duplicated `PlaygroundError` across chunks, so the remote's refusal no longer matched
  `instanceof` and the browser fallback failed.
- **`Highlighter`'s constructor.** The class of `core/highlight.ts`, which a page's chunks hold,
  takes `{ compiled?, translate? }` and refuses a grammar with rules when it has neither. The
  `Highlighter` of `paidia/highlight` (`element/highlight-build.ts`, the entry for a build or a
  bundler, a file of its own beside the page's `highlight.js`) is a subclass that translates when
  it is given neither, so `new Highlighter(grammars)` at build time is as it was (D112); the
  translator is a static import of that entry, which a page never loads (its row,
  `highlight-build`, counts it). The page reaches the translator through
  `core/highlight-translate-lazy.ts`, a 62-byte re-export: a module that one entry imports
  statically and the highlighter dynamically makes the bundler add a runtime chunk to every
  page that highlights (measured: +158 B and one request). `markdown/fences.ts` passes the translator itself.
- **Measured** (brotli, 2026-12-06). Highlighter chunk 33.6 kB before; now 17.3 kB on the compiled
  path and `highlight-translate` 17.8 kB (the whole of `oniguruma-to-es` and its two helpers),
  35.1 kB together. Rows against main, same tool: `upgrade` 10.6 to 10.7 kB, `playground` 78.4 to
  78.5, `output` 72.7 to 72.8, `items` 74.4 to 74.5: the kernel's catalogue chunk grew 0.15 kB
  (4402 to 4551 B: the lazily called `grammarSource` and its reading of the compiled file), the
  one growth outside the highlighter;
  `define`, `controls`, `lsp-session`, `launch-remote` and `index` are unchanged and `editor-basic`
  is 0.2 kB smaller. A page that highlights fetches the compiled file in place of the grammar
  file: of the 13 grammars below it is 1.2 to 1.3 times the source's brotli size, 0.1 to 1.6 kB
  more, against the translator's 17.8 kB once per page. Configurations (echo fixture and test
  packages): `basic` 211.1 kB (ceiling 222.7; 232.1 before), `full`, `below-fold` and
  `readonly-none` 223.1 (235.2; 244.3), `run` 109.4 (116.1; 128.3), `embed` 216.4 (228.8; 237.4),
  `wrappers` 305.6 (324.1; 329.3), `headless` 43.3 (43.9). `upgrade` 224.2 (236.4;
  245.5); its script before any block is near 18.7 kB (20.7; 19.0 before). A page with
  `editor="none"` fetches no grammar until a code item or `tokens()` needs one (`run`,
  `readonly-none`, `headless`); `basic` and `full` fetch it when the editor loads. The target of D108
  (`basic` at 157 kB) is for the whole programme.
- **Facts relied on** (2026-12-06). Shiki 4.6.0: `@shikijs/engine-javascript` exports
  `createJavaScriptRawEngine` (`/raw`, for precompiled grammars: its constructor throws for a
  string pattern), `createJavaScriptRegexEngine` and `defaultJavaScriptRegexConstructor`; the
  raw engine takes `RegExp` objects in the grammar and so cannot hold `\A` or `\G`, which the
  tokenizer resolves per call. `@shikijs/langs-precompiled` ships grammars as JavaScript
  modules; marked experimental by Shiki. `oniguruma-to-es` 4.3.6 `toRegExp` options as the
  engine's (`global`, `hasIndices`, `lazyCompileLength` 3000, `rules`), result `RegExp` or
  `EmulatedRegExp` (`rawOptions`: `strategy` `clip_search` for a `\G` inside an alternative,
  `hiddenCaptures`, `transfers`); `sideEffects: false`. `@shikijs/vscode-textmate` 4.6.0
  (`dist/index.js`): an `end` or `while` pattern is a `RegExpSource` whose
  `resolveBackReferences(lineText, captureIndices)` replaces each `/\\(\d+)/` with
  `escapeRegExpCharacters` of the captured text and hands the new string to the scanner, which
  Shiki's JavaScript scanner builds with the constructor per string (cached by it).
- **Of the languages repository's 13 grammars** (read only; brotli bytes as source and compiled,
  tokens equal the full highlighter's, D112, and the compiled form's the translated grammar's):

  | Grammar | Compiles | Source | Compiled |
  |---|---|---|---|
  | Effekt | yes | 1891 | 2385 |
  | Haskell | no: `(?:\G\|^)` is a `\G` inside an alternative | | |
  | Lua | yes (one template) | 1459 | 1912 |
  | OCaml | yes (one template) | 4730 | 6183 |
  | OxCaml | yes (one template) | 5299 | 6894 |
  | Scheme | yes | 1429 | 1759 |
  | Standard ML | yes | 1140 | 1435 |
  | SQL | yes | 1227 | 1543 |
  | logic: calculus, lambda, linear logic, logic, modal logic | yes | 398, 517, 522, 473, 415 | 531, 670, 683, 624, 572 |

  Haskell would need the translator's `EmulatedRegExp` (and `oniguruma-to-es` as a direct
  dependency); it ships its grammar alone and is translated on the page.
- **Rejected.** `createJavaScriptRawEngine` with `RegExp` objects in the grammar (no anchors, no
  back references, and the grammar itself changes); Shiki's `langs-precompiled` modules (code);
  the translator in the kernel (D111's layers); a handwritten dependency on `oniguruma-to-es`
  (it is a dependency of `@shikijs/engine-javascript` already); the page validating the form with
  `schema.ts` (it pulls the schema code into the highlighter's chunk; `readCompiled` checks the
  same shape, and the build checks the schema too); fetching the compiled form beside the grammar
  file (a page would download both: about twice the grammar's bytes, to save the translator once);
  a translator loaded after the first `highlighterOf` (the editor would keep an uncoloured
  highlighter); a top-level await in the highlighter's module (above).
- **Tests.** `token-equality.test.ts` holds, for each grammar of this repository, the tokens
  against the full highlighter and the compiled form against the translated grammar;
  `grammar-compile.test.ts` holds that end patterns with references compile as templates, give
  the translated grammar's tokens and that a form for another grammar file is refused;
  `registry.test.ts` holds that the catalogue fetches no grammar until `grammarSource()` is
  called, and refuses one whose hash differs then;
  `kernel/grammar.test.ts` holds that a package with a form is read from the form alone and that
  a form with another grammar's hash, no grammar, another shape or bytes the manifest does not
  list gives one note and the grammar file; `highlight-resolver.test.ts` holds that a form with a
  flag outside the list, a repeated flag, no indices, a pattern or template that does not build or
  another shape is refused with one note and the grammar is translated; the kit's test holds that
  a stale form fails; the configurations' goldens hold that the translator and the grammar file
  are not fetched.

**Additions after the first grammars** (2026-12-06). On the languages repository 17 of 23
grammars compile; the rest fall back to the runtime translator, for these patterns: `\G` with a
lookbehind in one alternative (Haskell); one shared JSDoc pattern (JavaScript, TypeScript); a
possessive `\s*+` followed by a lookahead (Python); `(^|\G)` (Typst); `[^]` (Koka).
`oniguruma-to-es` reads `[^]` as an unclosed class: in Oniguruma a `]` first in a class is a
character, so `[^]` has no closing bracket, and `[^]` as "any character" is JavaScript's meaning,
not Oniguruma's (not run against Oniguruma here: none is installed). The translator is not
changed; the grammar can write `[\s\S]`. The compiler is not changed now. The kit's check is
deterministic: `sampleText` keeps its 200 000-character limit (cut at a line end) and both
tokenizers run with no `tokenizeTimeLimit`, which Shiki sets to 500 ms and which made a
slow line end early on one side under load (`Highlighter` has the option; pages never set it).

### D122. Trusted Types, `paidia headers --trusted-types` and the `markup` switch (W16, 2026-12-06)

D109 rows 13 and 29 (approved with D109), built. The default's frame documents, header files,
goldens and escape table are unchanged (`checks.sandbox-default` without `--update`).

- **The enforcement test came first.** A page under `require-trusted-types-for 'script';
  trusted-types paidia paidia-loader`, in Chromium, Firefox and WebKit
  (`tests/trusted-types.spec.ts`, `tests/embed.spec.ts`). Violations found before any change: the
  kernel's `innerHTML` (every hover, completion and signature help that has Markdown), the inline
  frame's `srcdoc`, the loader's `script.src`, and an inline frame's `new Worker` (below). None from
  CodeMirror, Vim, `marked` or dagre: a run, outputs, diagnostics, a graph, Vim's keymap and a
  Markdown hover pass with no violation in the three browsers.
- **Two policies, no default policy.** `paidia` (`kernel/html.ts`), made when `trustedTypes`
  exists, whose handle is module-private (only `toNodes` and `setFrameDocument` call it), and a page script cannot make the name again under `trusted-types` without
  `'allow-duplicates'`. `paidia-loader` (`element/loader.ts`): the loader sets a script
  element's `src` for each module it checks, and that is a script-URL sink; its `createScriptURL`
  passes only a URL some loaded chunk table lists, on one policy shared by every copy of the loader
  (a global slot, as the checks have). No `eval` or `Function` sink exists in the page's code; the
  frame's own files run in the frame. A page that does not enforce Trusted Types makes the policies
  and notices nothing; a policy name the page does not list is the browser's own error.
- **`paidia headers --trusted-types`**, alone or with `--cdn`, prints the two directives;
  `trustedTypesAdditions()` in `packages/headers` (extra names for a site's own scripts) and
  `mergeCsp` no longer starts these directives from `default-src`. The directory's header files,
  `pageAdditions` and the default are unchanged: enforcing stays the site's (row 28).
- **An inline frame cannot run under enforcement.** It inherits the page's policy, and
  `new Worker(blobUrl)` in the frame (a golden file) needs a `TrustedScriptURL` the frame cannot
  make: the frame's own policy list is the page's. A page that enforces serves the frame documents
  (`paidia frames`). The kernel does not change the frame; it adds to the error of an inline
  frame's refused worker the words that say so. `checks.trusted-types` and the embed spec hold both.
- **The `markup` switch** (`packages/sandbox/markup/`): `"html"` (default) or `"text"`, validated in
  `define.js` (the validators stay under 1.5 kB), tightened only after the first engine, recorded
  in `index.json` (`sandbox.markup`), a build flag `--markup text`, `mkPlaygrounds { sandbox.markup }`,
  `element/sandbox.js`, `paidia verify`, and `sandbox-mismatch` when page and build differ. With
  `"text"`, `core/queries/markup.ts` shows each part as a paragraph of text nodes and line breaks
  (its `html` is the escaped text) and never imports `marked`; foreign words were text already.
  Its table (`expected.json`, five rows) is held by `tests/markup.spec.ts` in three browsers, with
  the default build as the contrast.
- **Support, checked 2026-12-06:** Chromium 83 (2020) and later, Firefox 148 (released 2026-02-24)
  and later, Safari 26 (released 2025-09-15) and later (caniuse and MDN: baseline 2026 "newly
  available"). The tests skip, naming the reason, in a browser without `trustedTypes`; the three of
  this repository's pinned Playwright browsers have it.
- **Deviations from the brief.** `markup/page.ts` is the switch's guarded chunk (`sandbox-markup`,
  loaded on the first Markdown answer of a `"text"` page, like `autorun/page.ts`); the default
  page keeps only the branch that asks the kernel, and no default graph reaches the file. The
  sanitiser's file stays in the `playground` group, since the frames' documents pass through it
  too, so `"text"` skips its use, not its download; the Markdown renderer is never fetched. `checks.trusted-types` lives in `modules/dev/e2e.nix` beside the other browser
  checks. The `markup` build is served by the spec on a port of its own choice, so the ten e2e
  ports stay ten. The `paidia-loader` budget row moves from 1.5 to 1.6 kB.

**Amended 2026-12-07: what each framework needs under `require-trusted-types-for 'script'`**
(sources read in this repository's lockfile versions). The framework's own wrappers draw only the
custom elements and set no `innerHTML` (`rg innerHTML packages/adapters` finds none), so a wrapper
adds no violation in any framework. The page's own code in the framework is the page's:

| Framework | What the page's own components do | What the page needs |
|---|---|---|
| Solid 2.0.4 | its compiled templates parse their static markup with `innerHTML` on a `<template>` (`template()` in `@solidjs/web`) | create a policy and call `setTrustedTypesPolicy(policy)` from `@solidjs/web` before the first render, and list its name after `paidia-loader`; without it a Solid island throws |
| Vue 3.5.47 | static markup and `v-html` go through a policy it makes itself | list `vue` |
| Svelte 5.60.2 | templates and `{@html}` go through a policy it makes itself | list `svelte-trusted-html` |
| Angular 22.3.2 | templates and bindings go through policies it makes itself | list `angular` and `angular#unsafe-bypass` |
| React 19.3.1, Preact 11.3.0 | no policy; `innerHTML` only for `dangerouslySetInnerHTML` (React also for a `<script>` resource it creates) | pass `TrustedHTML` there, or list a policy of the page's own |

A framework's policy passes every string (`createHTML: (html) => html`); it narrows nothing, so
the page's own `trusted-types` list, not the name, decides who may make markup. Guidance for sites
is in `docs/sandbox.md` ("Trusted Types").

### D123. Autorun (W17, 2026-12-06)

D109 row 4, built as the `autorun` switch (`packages/sandbox/autorun/`) and a feature of the model.

- **The mark.** `autorun` on `<paidia-playground>` (boolean, reflected), the fence flag, `data-pg-autorun`
  (allowed by `upgrade()`, so a site with untrusted Markdown sets `sandbox.autorun: "off"`), and
  `configure({ defaults: { autorun: true } })` (first model of an element only). The element takes
  the hash of its own text as the shell first saw it (`noteParsed`, kept as a string in a `WeakMap`
  for every playground element, no hashing in `define.js`; at the end of parsing while the parser still reads), not when its chunk loads, so that a
  framework re-rendering the children in between cannot change what runs; the feature runs only the model whose
  document still hashes to it.
- **The switch.** `sandbox.autorun` is `"marked"` (default) or `"off"`; `false` is a `TypeError`.
  `"off"` has the build flag `--autorun off`, the `mkPlaygrounds { sandbox.autorun }` option, the
  Astro and Vite options, and the `index.json` record; a mismatch is `sandbox-mismatch`. After
  the first engine `"marked"` may become `"off"`, never back. The default frames, headers and
  goldens are unchanged: the code is a `page.ts` chunk loaded only when a playground carries the
  mark (`modules.ts` rows `autorun` and `sandbox-autorun`, loaded "near").
- **Admission.** The kernel mints an `AutorunToken` for the page's own code; `admit` accepts it
  only while the switch is `"marked"` and the provenance is `page`. There is no public `by`.
  Refusals reuse the `foreign-code` error code. The gate (`held`) refuses a run whose document
  is not the marked one, whose parts are not all `page`, that goes to a remote, or with Save-Data
  set; the playground then shows the ordinary Run.
- **Timing.** An IntersectionObserver with one viewport of margin (D110's "near"), one run at a
  time in document order, only while the document is visible.
- **Table.** `autorun/expected.json` (nine rows) is held by `tests/autorun.spec.ts` in three
  browsers, against a page of marked, unmarked, late-written, shared, stored and far blocks, and
  a build with `"off"`; a mutation of the gate and of admission fails it.
- **Deviations.** A tenth e2e port; `Connection.autorun()` instead of a kernel export, which
  keeps the feature off the kernel's index chunk (the playground chunk stays within budget).

### D126. The rich views in plain DOM (W9b, 2026-12-06)

Every view the framework draws is plain DOM (D108's amendment); the last Solid in the elements is
gone. `rich-pane`, the bridge D118 left, is removed: the output and items panes, the consent
question and each kind of item are views of `packages/view`.

- **One pane, no hand-over.** `createPane` draws every kind of item; text and ANSI are the base's
  (`item.ts`), any other kind is a view in a chunk of its own, loaded with the first item of
  its kind. The pane never swaps itself for another, so a renderer frame is never moved by
  `insertBefore()` (a move would reload it); `keyedList()` uses `moveBefore()` where the
  browser has it and moves only nodes out of order.
- **The item view contract** (internal until D124): `view(host, item, ctx) -> { update(item),
  destroy() }`. `host` is an element whose inside the view owns (`div.pg-item-body`,
  `display: contents`, inside the frame `div.pg-item-frame`). `ctx` has the catalogue, the
  package's id, the translator, a linker and `act`, read at each `update`, never kept. The frame
  keeps what every kind shares: hover and focus mark the item's `source`, `pg-linked` and
  `pg-marked`, the buttons (kept, with their focus, while what they offer stays). A part that
  links (a tree node, a diagnostic, a graph node, a mapped piece of code) speaks to the item's
  linker, which tells the editor the part's ranges, else the source (`item.ts`).
- **Chunks:** `item-host` (the context and the loader), `view-code` (spans from the highlighter's
  tokens, never markup; its mappings wrapped, `highlighter` loads with it), `view-table`,
  `view-tree`, `view-diagnostics`, `view-verdicts`, `view-graph` (the layout of `core/graph.ts`,
  which loads `dagre` on the first graph; the protocol has no positions), `view-svg`,
  `view-frame` (the renderer's host; `text/html` built in; a kind with no renderer says so; the
  renderer comes from the catalogue, which hands one out only through the registry's gate,
  D115), `remote-notice` (loaded when a held-back press asks), `pane-toolbar` (the title,
  indicator, Run, Refresh and Stop of `<paidia-output controls>`). Rows and budgets in `modules.ts`.
- **`<paidia-output>` and `<paidia-items>`** are plain classes on `createPane` and `mountItems`
  (`items-view.ts`: the snapshot or items checked, the followed output compared by value,
  `readonly`, liveness). Parts, slots, tokens, `lang` and `dir`, `playground-render` and the
  states are as before; the consent question's four parts are documented.
- **Solid:** removed are `PlaygroundOutput`, `PlaygroundItems`, the item components, `linkerFor`,
  `RemoteNotice` and `rich-pane`; the elements' build has no Solid plugin. Still there until
  the Solid wrapper (D127): `<Playground>`, which draws its pane through `createPane`, and its
  toolbar, `Uses` and `createPlayground`.
- **Chunking** (`CHUNK_GROUPS` in `build.ts`, rolldown `codeSplitting.groups`): a module that
  several entries share becomes a file of its own, and each file costs a request at parse. So
  five groups fix the files: `playground` (the model, the kernel, the playground view, the frame
  protocol and the HTML sink the kernel imports), `pane` (the base pane: text and ANSI items,
  the item frame, the linker, the indicator), `outputs` (the item schemas), `snapshot` (with the
  item validators `paidia/items` shares) and `catalog`. `pane` stands where `linker` stood on
  main, so every page keeps main's parse files, and `<paidia-output>` and `<paidia-items>` load
  `pane` without the kernel. Groups use `includeDependenciesRecursively: false` and
  `preserveEntrySignatures: "allow-extension"`. What a view needs but the base does not (item
  hosts, views, notice, toolbar) stays out of every static graph.
- **Measured** (brotli kB; main `7fff5bdf` in brackets): `playground` 37.3 (52.5 with the pane),
  `pane` 15.3, `upgrade` 10.8 (10.8), `output` 1.1 on `pane` (73.3), `items` 6.0 on `pane`
  (75.0), the views 0.3 to 2.9 each, `item-host` 0.5, `remote-notice` 0.4, `pane-toolbar` 0.5.
  Configurations: `basic` 187.5 (215.9), `full` 201.7 (230.1), `readonly-none` 203.3
  (231.7), `wrappers` 283.8 (315.1), `headless` 38.35 (38.35); `run` 85.4 and `parts` 87.1 now
  count all four languages (the carve-out is gone); `run` with text only is 66.4 (66.4 on main).

### D127. Wrappers native to their frameworks (W9c, 2026-12-06)

`paidia/solid` is a generated wrapper like the others (`packages/adapters/solid`), and every
wrapper (React, Preact, Vue, Svelte, Solid, Angular) takes the same shape, printed from
`packages/element/api.ts`:

- **The code is bound both ways.** `value` and `defaultValue`, `onChange(value, detail)`
  (Vue `v-model`, Svelte `bind:value`, Angular `[(value)]`). The static view (a `<pre><code>`)
  is made once from the first value and never changes: the element reads a change of its light
  DOM as the site's new text (D118). The wrapper writes `element.value` only when the prop
  changed, with the first value seeded as already applied, and never over the reader's edits: an
  echo of a text the element reported is ignored by the element (a window of 32 texts), so a page
  that is slow to write the text back (the React page in the test waits 30 ms) loses nothing. The
  page's own write is not reported as an edit (`detail.by === "host"`).
- **State is `select()`.** `usePlaygroundState(model, pick)` (React, Preact, Vue),
  `playgroundState(getter, pick).current` (Svelte, over `createSubscriber`), `playgroundSignal`
  (Angular; Preact's in `paidia/preact/signals` over `@preact/signals-core`),
  `createPlaygroundState(model, pick)` (Solid, an accessor). A component renders when its slice
  changes, not for the code: the consumer pages count renders to prove it. Svelte's
  `playgroundStore` is gone.
- **Setup, prelude, tests and examples are properties**, not `<template>` children; **slots are
  props, snippets or content**, each in a `<span slot>` (the element's sheet gives it
  `display: contents`). A slot named like an attribute (`toolbar`) is `toolbarSlot` in React,
  Preact, Solid and Svelte props; Vue keeps `#toolbar`, Angular `slot="toolbar"`.
- **No HTML sink in a wrapper:** no `createStaticVNode`, `{@html}` or `dangerouslySetInnerHTML`;
  the three sink exemptions in `biome.json` went. `StaticCode` takes `tokens`.
- **Solid** is written with `Dynamic` and `createComponent`, no JSX, so tsc gives plain JavaScript
  and a site needs no Solid compiler plugin for it. Solid 2 has no `prop:` or `on:`: properties
  and listeners are set in `createEffect(compute, apply)` and `onSettled`. `createElementPlayground()`
  returns `[model, ref]` (a tuple: a ref callback has to exist before the model does). A
  server's HTML leaves the hydration runtime to the page, as an inline script: a strict policy
  admits it by hash (`solidHydrationHash()` of the Astro integration stays for `@astrojs/solid-js`).
- **Angular** is a standalone component per element on the element's selector, with
  `template: "<ng-content />"`, signal `input()`s, `output()`s, and `value = model<string>()`
  implementing `FormValueControl<string>` (a type-only import of `@angular/forms/signals`), so
  `[(value)]` and `[formField]` both bind it, with no `ControlValueAccessor`. It works zoneless:
  every state is a signal, properties are written in `afterRenderEffect` (browser only) and
  attributes are host bindings (so a prerendered page has them). It is a component, not a
  directive, because the template checker accepts a custom element's tag without
  `CUSTOM_ELEMENTS_SCHEMA` only where a component matches it. Outputs are the events' names,
  except `edited` for `playground-change` (an output `change` would collide with the DOM event),
  and `touch` (focus left the element) for signal forms. The field's inputs use the names
  `FormUiControl` gives them (`readonly`, `name`). The package is compiled by `ngc` in partial mode
  (`tsconfig.npm-angular.json`): Angular's library format, linked by the site's build, because
  compiling in the browser (JIT) needs `eval`, which a page's policy refuses.
  `@angular/compiler-cli` is a dev dependency (MIT, 22.3.2, the version of `@angular/core`).
  Peers (all optional): `@angular/core` 19 or later, `@angular/forms` 21.1 or later,
  `@preact/signals-core` 1.9 or later. Floors (2026-12-06): the components' `ɵɵngDeclareComponent`
  calls declare `minVersion` 17.1.0 (signal inputs; the rest 12.0.0); `input()` is 17.1,
  `model()` 17.2, `output()` 17.3, `afterRenderEffect` 19.0 (developer preview there, stable
  later), so the core floor is 19. `FormValueControl` is a type-only import, so the forms
  package is needed only for `[formField]`, which exists from 21.1 (the directive was `[field]`
  before, and `FormValueControl` is stable from 22.0; angular.dev, the Angular 21.1 release
  notes). Only 22.3.2 is tested; the floors come from those release facts, not from runs on 19
  to 21. Zoneless needs nothing of the wrapper: every state is a signal.
- **Preact signals, found:** `signal(initial, { watched, unwatched })` of `@preact/signals-core`
  calls `watched` when the first subscriber (an effect, or a component through
  `@preact/signals`) reads it and `unwatched` when the last goes, so the model's `select()`
  subscription exists only while the slice is read; a test holds this.
- **Angular `[formField]`, found:** it binds any node whose directive has a `value` model (it
  looks for the `FormValueControl` contract on the directives of the node), writes `readonly`,
  `disabled` and `name` as inputs, and calls `touch`; the consumer page proves a field written by
  the form shows in the editor and the reader's edits reach the field.

**Measured** (2026-12-06, brotli, Chromium; the pages are built in the frameworks' development
modes to see hydration warnings, minified). The `wrappers` budget is paidia's bytes, not the
framework's or the page's: for each file a page loads, its brotli size times the share of its
code that the bundler says comes from paidia (Vite's modules per chunk; Angular's `stats.json`),
summed, with the rest reported beside it and never budgeted. Paidia's bytes: React 229.8 kB,
Preact 230.8, Vue 230.4, Svelte 230.3, Solid 229.9, Angular 236.7; the ceiling is 237.0 kB (they
carry the element, with Solid inside it until the rich views are plain DOM, W9b: `full` is then
near 202.7, and so is this). Each wrapper's own module, bundled alone and minified with the
framework and the rest of paidia left out: React 1,932 B, Preact 1,985, Solid 1,945, Angular
1,402 (its share of the build), Vue 2,232 and Svelte 2,506. The target is 2 kB each; Vue and
Svelte are above it (their components declare every prop at run time) and are held at 2.3 and
2.6 kB until they are brought down. What brought the others under: the wrappers print each
element's wiring as short strings and derive the names a prop implies (its attribute, slot and
event), Vue declares a prop by its constructor, the Svelte components share `host.ts` and draw
their attributes and slots from one spread and one `{#each}`. Packed npm package 939,008 to
944,128 bytes.

**Decorators.** `experimentalDecorators` is on only in `tsconfig.angular.json`, which covers
`packages/adapters/angular` (the root leaves that folder out; `lint` and `checks.typecheck` run
`tsc -p` on both, and `ngc` extends the Angular one). The rest of the repository stays strict
and erasable.

**Locks.** The consumers' locks are made by `npm install` in each consumer with the store's
`paidia` linked (`.paidia*`), with the `node_modules/paidia` entry dropped first: npm keeps a
`file:` package's stored peers and dependencies and does not re-read them (the Astro lock still
carried peers of an older package), so a changed peer list needs the entry re-resolved.

**Facts relied on** (2026-12-06). Shiki 4.6.0: `@shikijs/engine-javascript` exports
  `createJavaScriptRawEngine` (`/raw`, for precompiled grammars: its constructor throws for a
  string pattern), `createJavaScriptRegexEngine` and `defaultJavaScriptRegexConstructor`; the
  raw engine takes `RegExp` objects in the grammar and so cannot hold `\A` or `\G`, which the
  tokenizer resolves per call. `@shikijs/langs-precompiled` ships grammars as JavaScript
  modules; marked experimental by Shiki. `oniguruma-to-es` 4.3.6 `toRegExp` options as the
  engine's (`global`, `hasIndices`, `lazyCompileLength` 3000, `rules`), result `RegExp` or
  `EmulatedRegExp` (`rawOptions`: `strategy` `clip_search` for a `\G` inside an alternative,
  `hiddenCaptures`, `transfers`); `sideEffects: false`. `@shikijs/vscode-textmate` 4.6.0
  (`dist/index.js`): an `end` or `while` pattern is a `RegExpSource` whose
  `resolveBackReferences(lineText, captureIndices)` replaces each `/\\(\d+)/` with
  `escapeRegExpCharacters` of the captured text and hands the new string to the scanner, which
  Shiki's JavaScript scanner builds with the constructor per string (cached by it).
- **Of the languages repository's 13 grammars** (read only; brotli bytes as source and compiled,
  tokens equal the full highlighter's, D112, and the compiled form's the translated grammar's):

  | Grammar | Compiles | Source | Compiled |
  |---|---|---|---|
  | Effekt | yes | 1891 | 2385 |
  | Haskell | no: `(?:\G\|^)` is a `\G` inside an alternative | | |
  | Lua | yes (one template) | 1459 | 1912 |
  | OCaml | yes (one template) | 4730 | 6183 |
  | OxCaml | yes (one template) | 5299 | 6894 |
  | Scheme | yes | 1429 | 1759 |
  | Standard ML | yes | 1140 | 1435 |
  | SQL | yes | 1227 | 1543 |
  | logic: calculus, lambda, linear logic, logic, modal logic | yes | 398, 517, 522, 473, 415 | 531, 670, 683, 624, 572 |

  Haskell would need the translator's `EmulatedRegExp` (and `oniguruma-to-es` as a direct
  dependency); it ships its grammar alone and is translated on the page.
- **Rejected.** `createJavaScriptRawEngine` with `RegExp` objects in the grammar (no anchors, no
  back references, and the grammar itself changes); Shiki's `langs-precompiled` modules (code);
  the translator in the kernel (D111's layers); a handwritten dependency on `oniguruma-to-es`
  (it is a dependency of `@shikijs/engine-javascript` already); the page validating the form with
  `schema.ts` (it pulls the schema code into the highlighter's chunk; `readCompiled` checks the
  same shape, and the build checks the schema too); fetching the compiled form beside the grammar
  file (a page would download both: about twice the grammar's bytes, to save the translator once);
  a translator loaded after the first `highlighterOf` (the editor would keep an uncoloured
  highlighter); a top-level await in the highlighter's module (above).
- **Tests.** `token-equality.test.ts` holds, for each grammar of this repository, the tokens
  against the full highlighter and the compiled form against the translated grammar;
  `grammar-compile.test.ts` holds that end patterns with references compile as templates, give
  the translated grammar's tokens and that a form for another grammar file is refused;
  `registry.test.ts` holds that the catalogue fetches no grammar until `grammarSource()` is
  called, and refuses one whose hash differs then;
  `kernel/grammar.test.ts` holds that a package with a form is read from the form alone and that
  a form with another grammar's hash, no grammar, another shape or bytes the manifest does not
  list gives one note and the grammar file; `highlight-resolver.test.ts` holds that a form with a
  flag outside the list, a repeated flag, no indices, a pattern or template that does not build or
  another shape is refused with one note and the grammar is translated; the kit's test holds that
  a stale form fails; the configurations' goldens hold that the translator and the grammar file
  are not fetched.

**Solid leaves the framework** (integration, 2026-12-06). With the rich views plain DOM (D126)
nothing in the elements uses Solid, so `packages/solid` (`<Playground>`, its toolbar,
`createPlayground`, the translator context) is deleted; its users are the elements or the Solid
wrapper. `@solidjs/vite-plugin` and Biome's exemption for `Playground.tsx` go with it.
`solid-js` and `@solidjs/web` are dev dependencies (the wrapper's tests and consumer page) and
the npm package's optional peers (`>=2`, for `paidia/solid` only), no longer required ones; the
Astro integration keeps `solidHydrationHash`. Two checks keep it so: the element and embed
builds fail a chunk that holds Solid or `axe-core` (`packages/element/no-framework.ts`, tested
with a planted module), and `npm-check.ts` fails an import of either in a compiled file of the
package, except Solid under `adapters/solid/` and in the Astro integration's hydration hash. The default sheet stays `packages/view/
playground.css`; the former export `paidia/solid/playground.css` is gone, because the element
adopts its sheet and a site that wants a look takes a preset.

**Amended 2026-12-11 (D131).** No check holds a wrapper's own module to 2 kB. The `configurations`
test prints its bytes, with and without the views.

### D128. Any site that produces HTML: generators' blocks, `observe`, `--for json` (W28, 2026-12-06)

Carries guarantees 7 to 9 of D108's third amendment; `docs/sites.md` is the guide.

- **The language of a generated block** is read by `blockLanguage` (`packages/element/upgrade.ts`),
  a pure function of a chain of nodes: the `<code>`, the `<pre>` and up to two `<div>` or
  `<figure>` above it. On each node, nearest first, the first of a class `language-x`, `lang-x` or
  `highlight-x`, `data-lang` or `data-language`, the class beside `sourceCode`. The value must
  match `[A-Za-z0-9_+#.-]+`; the catalogue's aliases resolve it, and only a language of the index
  is upgraded. The default selector and D80's allowlist are unchanged: a generator whose block
  the default does not match (Sphinx, Zola, Pandoc, Material) gets a selector in the guide.
  Output checked by running each generator on 2026-12-06: Hugo 0.170.0, MkDocs 1.6.1 (Material
  9.7.7, pymdownx 11.0.2), Sphinx 9.1.0 with MyST 5.1.0, Jekyll 4.4.1, Zola 0.23.6, mdBook 0.5.4,
  Pandoc 3.11. The unit test holds one fixture per generator (their opening tags).
- **Why wrappers are limited to `div` and `figure`:** a `lang-` class on `<body>` or `<main>`
  (a page's own language) must not name the language of a block.
- **`upgrade({ observe: true, signal })`:** a `MutationObserver` on the root (child list,
  subtree) runs one pass per animation frame until `signal` aborts. A pass skips what is in a
  playground, so the wrap's own mutation ends in one empty pass. `data-upgrade` observes, on the
  embed and on `define.js`. Rejected: a document-wide observer in the element (custom elements
  already upgrade where they appear).
- **The early `closest()` skip** of `upgrade.ts` is gone: the check after the index lookup now
  holds the whole list (`paidia-playground`, `paidia-output`, `paidia-items`); `template` content
  is not reached by `querySelectorAll`.
- **`paidia headers --for json`:** `[{ path, name, value }]`, one entry per header of each rule
  (`toJson`, `FORMATS`); a rule's detaches come first as entries with `value: null`, which
  means remove the header (`--x-frame-options detach` needs it), then its sets, in rule order. A row in the headers' golden test.
- **The morph test** (`tests/static.spec.ts`, Chromium): idiomorph 0.8.0 (dev dependency, 0BSD,
  within D73's list; the lock only), the algorithm of htmx 4 and Turbo 8. The same HTML keeps the
  reader's edit and the editor's focus; new text replaces the text; a new element and a clone
  start from the page's text; a plain block that the morph brings is upgraded by the observer.
- **Size:** the `upgrade` module grows from 10.8 kB to 11.14 kB (budget 11.1 to 11.2 kB); its
  parse phase stays within 19.4 kB (19.39 kB measured).

### D129. The fewest tests that prove every feature (2026-12-06)

The author's instruction: keep as few tests as possible that guarantee every feature works as
planned. The rule is `.claude/rules/tests.md`; the changes below apply it.

- **Three browsers only where the browser decides.** A Playwright test that needs Firefox and
  WebKit carries `{ tag: "@cross-browser" }`. In `playwright.config.ts` Chromium runs every
  test and the Firefox and WebKit projects set `grep: /@cross-browser\b/`. Tagged: the sandbox,
  renderer, network, provenance, hostile-index, reader-action, wall, remote, access, framework and
  consumer (hydration) specs; the policy, frame, event, focus, layout and visibility tests of
  the others (`element`, `editor`, `editor-rung`, `load`, `indicator`, `static`, `host`, `chat`,
  `panes`, `narrow`, `items-html`, `lambda-template`). `configurations` and `embed` keep their
  own configs and all three browsers. Checked 2026-12-06 (Playwright 1.64.1): a project's
  `grep` filters the tests of that project; the tag is part of the string it matches, so the
  pattern names the tag exactly.
- **Merged or removed:** three `i18n` tests that each booted the page are one with steps;
  `host`'s graph-item test (held by `protocol` outputs and `links`); the `themes` loop over
  three presets is `nord` alone (every preset's tokens are held by `packages/themes`), and its
  switching test (the loop switches); in `manifest.test.ts` five "accepts" cases are one and a
  duplicate size case went; `json-schemas.test.ts` is one loop; `messages.test.ts` lost "holds
  no markup" (held by the catalogue check). Specs that exercise the Solid components are left
  for their replacement (D108's amendment).
- **The conformance kit's tests run concurrently** (`describe.concurrent`; each builds its own
  package in a temporary directory): 89 s to 34 s with the same patience.
- **Kept in full:** the escape tables and their specs, `checks.sandbox-default` and its goldens,
  the refusal tests, `configurations`, the conformance checks and `remote-vm`.
- **Mutation testing.** StrykerJS 10.1.1 with `@stryker-mutator/vitest-runner` (Apache-2.0;
  peer `vitest >=2`, so Vitest 5.1.0 works; checked 2026-12-06) and `@vitest/coverage-v8`
  5.1.0 (MIT; its peer is the exact Vitest version). `mutate [files]` runs it
  (`stryker.config.json`: per-test coverage, no bail); it is too slow for `check`. On
  `packages/protocol`: 3737 mutants, 78.05 % before and 78.50 % after the trim, and no mutant
  that the old tests killed survives the new. Dev dependencies only; `caniuse-lite`
  (CC-BY-4.0 data, through a Babel dependency of Stryker) is the one licence outside D73's list,
  never shipped; the Angular consumer's build already locks it. The author approved it
  (2026-12-06). Others treat it alike (checked 2026-12-06): licence tools class CC-BY-4.0 as a
  notice licence (Google's `licenseclassifier`, `js-green-licenses`' default list, Angular CLI's
  check); the ASF takes it in binary form only (Category B), Fedora for content but not code;
  products that ship it credit it in their third-party notices. A shipped file holding it
  would need that credit (caniuse.com as the source).
- **Measured** (2026-12-06, base `e0fb7d84`): unit 107 files, 1204 cases, 90 s; now 1189 cases,
  34 s. Browser: 36 specs and 750 runs (633 passed, 115 skipped for want of the consumer and
  wrappers' sites in that run), 12.4 min; now 482 runs, 5.3 min, with both sites built.
  `e2e` stops when a site build fails; before, the specs that needed it skipped silently.
- **Faults the suite must catch** (25 one-line mutations over the areas, all applied at once to a
  scratch tree and run in Chromium with the unit tests): 22 are caught by a browser or unit test.
  Three survive. Two (the age of a press, the trusted flag) are also refused by another layer, the
  reader's registry of presses, so no test can reach them alone. One (`upgrade()`'s early skip of
  code inside an element) is repeated by the check below it. The second layers stay, as defence
  in depth.
- **axe-core, a test-only tool** (the author, 2026-12-06). `axe-core` and `@axe-core/playwright`
  4.14.1 (MPL-2.0; released within the `.npmrc` `before=` exception) are dev dependencies. The
  tests of the editor ladder (`tests/editor-rung.spec.ts`, in three browsers) run axe on the
  playground at each rung (`none`, `plain`, `basic`, `full`) with the WCAG 2.2 A and AA tags,
  and a violation fails the test. MPL-2.0 is file-level copyleft: it binds only a modified MPL
  file, and none is modified, vendored or shipped. Nothing built holds axe: the element and
  embed builds fail a chunk with a module of it (`packages/element/no-framework.ts`), and
  `npm-check.ts` fails a file of the npm package that imports it. AGENTS.md rule 7 names the
  licence. No file of theirs is in `REUSE.toml`.

### D124. Third-party seams, public and proven (W18, 2026-12-06)

What a site adds to the framework from its own script: item views, features, CodeMirror
extensions, Markdown fence options, each by name and each behind the kernel's wall. None can
lower a switch, reach a port or a frame, or be named by content (`docs/elements.md`,
"Extending").

- **`defineItemView({ kind, schema, view })`** (`paidia/element`, not `define.js`, which a page
  loads for every playground; the schema builders are `schema` of `paidia/items`). The call
  (`packages/view/define-item-view.ts`) only keeps the spec in `siteSettings.views`, a raw store
  in `kernel/config.ts` that `configure` also fills. Everything else is in one chunk,
  `view/items/site.ts`, which the pane's host loads on the first non-text item of a page whose
  `views` is not empty (`item.ts` holds the one check): the registry and its checks, the gate and
  the host below. A page that registers none never loads it. Because the checks run when the first
  item is drawn, a refused value (`text/html`, `application/vnd.playground.*`, a name that is not
  `application/vnd.<package>.<name>+json`, no `schema`, no `view`, a second view of a kind) is a
  console error, not a thrown `TypeError`, and the view is left out. The gate gives a
  `structuredClone`, deep-frozen, only when the kind has a view, the playground's code and
  package are the site's own (`Model.foreign` is false) and the data passes the schema; else the
  item is drawn the built-in way, with one console error per kind for a schema failure; each
  update is gated again, and an update that no longer fits is not shown to the view. A
  `<paidia-items>` follows the same rule and draws site views only for the output it follows.
- **The host** is `div[slot=pg-site-N][data-pg-item]`, appended to the owning element's light DOM
  and slotted into the pane body (the existing `::slotted(:is(span, div)[slot])` rule gives it
  `display: contents`), so the site's stylesheet and its framework's contexts reach the view and
  `plainText` ignores it. `view(host, item, ctx)` gets `ctx = { language, translator, linker, act
  }` (`SiteItemCtx`), nothing of the catalogue or the kernel. Its `linker` is the built-in views'
  own (D90): a part that links to the code, the page's marks and the bands of the editor read
  through it; the compare pane draws lines, not items, so no item view is in it. A view that throws, or fails to be
  made, is replaced by the built-in one (`view-frame`); no wrapper or helper writes markup.
- **Wrappers.** Each wrapper component registers itself as the owner of its element; `itemView`
  and `controlView` find it through the host's parent and draw the component through the owner's
  portal: React and Preact `createPortal` in an `Outlet` child (core Preact's, no compat), Vue
  `<Teleport>`, Svelte `mount` with `context: new Map(getAllContexts())` (props as getters over
  `createSubscriber`), Solid a root under the component's owner (`getOwner`, `runWithOwner`, `createRoot`, `insert`; no `For`, which would load Solid's list runtime on every page), Angular `createComponent` with
  `hostElement`, the app's `EnvironmentInjector` and the owner's injector, attached to the
  `ApplicationRef`. React, Preact, Vue and Solid give a host no wrapper owns a root of their own
  (no contexts). Svelte mounts without contexts. Angular has no injector to give: it throws a
  `TypeError`, the item view says so in the console and the item is drawn the built-in way.
  `react-dom` is an optional peer. The registration and `Outlet` are in each wrapper's component;
  `itemView` and `controlView` are tree-shaken from a page that does not use them.
- **`configure({ features })`.** An id with a dot (built-in names have none; `paidia.` is the
  framework's) to `{ when, load }`. `configure` only keeps the object in `siteSettings.features`;
  a playground that finds any loads `core/site-features.ts`, which checks the ids and values (a
  refused one is a console error and is left out), asks `when({ language, attributes })`, a
  decision from plain data (a throw is "no"), and installs each feature that says yes with
  `model.use`. `load()` is a lazy import of a module whose default export, or `feature`, is a
  `Feature` named the id (else the playground logs it and goes on). The chunk is installed as one
  more feature, so `ready` and the editor wait for it. `FeatureHost` is as D117 built it and stays
  marked unstable. The playground option `attributes` became `element`, the element itself, read
  by the chunk.
- **`configure({ editorExtensions })`** (an array, or a lazy import of a module whose default
  export or `extensions` are them) and the playground's property of the same name (`api.ts`,
  `specs.ts`): the site's, then the playground's, appended after the editor's own so its keys and
  marks keep precedence. `configure` keeps the value in `siteSettings.editorExtensions`; the
  editor module (`editor.ts`, `siteExtensions`) loads `core/editor-extensions.ts` only when one is
  given. The `basic` and `full` rungs only; the `plain` rung and a model with an adapter ignore
  them. A failed load, or a value that is neither an array nor a function, is a console error
  and the editor starts without it. CodeMirror itself says when a value is not an extension; a
  bundler must give the site one copy of `@codemirror/state` and `@codemirror/view`.
- **Markdown `allow` and `defaults`** (the three plugins, one transform, `packages/markdown/fences.ts`).
  `allow` is a subset of `toolbar keymap live start disable` and adds to the default list (`id
  depends-on argv title label tabs editor` and the flags). `start` and `live` decide when a
  reader's browser downloads an engine and runs code, so they stay out unless named; `docs/fences.md`
  says what each lets a content author do. `defaults` takes those names and `editor tabs readonly
  autorun`, is cleaned once when the plugin is made and is overridden by a fence only where that
  option is allowed. Never `src`, `base`, `remote`, `scope`, `storage`, `share`, `load`.
- **Module reports.** `paidia site` and `paidia check` take `--modules` (`--json`): the modules a
  playground of each package loads by phase with their brotli sizes, from `modules.ts` and the
  built `element/` directory (`packages/build/module-report.ts`). The package's output kinds pick
  the item views, a worker that serves `lsp` the language-server modules; the page's editor rung,
  features and the site's own views are the page's and left out.
- **The third-party proof** lives in the frameworks' Vite site as the page `/ext/`
  (`tests/consumers/vite/src/ext/`, `tests/ext.spec.ts`, three browsers): a control with a view of
  its own, an item view and a feature written against the npm package's public entries, under the
  strict policy. Each wrapper's twin page `/<name>-views/` draws the echo package's own kind with a component
  of its framework (`tests/frameworks.spec.ts`: the site's context reaches it, the host is a child of the
  output element, a second run leaves no component behind).
- **Deviations.** The ext page is a page of the frameworks' site, not a site of its own
  (`tests/packages/ext/`): that site already installs the npm tarballs, builds under the strict
  policy and has the ports; a second one would need a lock, a Nix build and an eleventh port.
  The policy is strict without `require-trusted-types-for` until the Trusted Types work is
  merged; the integration turns it on. A view's props are updated in place by the portals, but an
  output's items are cleared when a run starts, so no echo-package test can observe an update in
  place: the e2e shows the host, the context and the clean unmount; the in-place path is in the
  wrappers' code only.
- **Sizes** (brotli, 2026-12-06; main `c0a025d2` and this change, the same tool,
  `configurations`). The author's condition is no weight on a page that uses none of the seams and
  budgets held; every budget is main's (`define` 8400, `controls` 10600, `index` 8900, `upgrade`
  at parse 19400), and the only new rows are the lazy chunks: `site-view` (the registry, the gate
  and the host; 1.1 kB), `site-features` (0.7 kB) and `editor-extensions` (0.3 kB). A page that
  uses none loads none of them. Main to this change, per configuration: upgrade at parse 19053 to
  19088 B; below-fold 200711 to 201103; upgrade 201946 to 202334; readonly-none 204138 to
  204585; run 86083 to 86410; parts 87796 to 88123; plain 88212 to 88539; basic 188320 to
  188731; full 202425 to 202872; headless 38763 to 38890; embed 193807 to 194351. That is
  +35 B at parse, +127 B headless and +327 to +447 B elsewhere (embed +544 B), accepted by the
  coordinator over the 150 B target; the wave-4 kernel trim takes it up. The pieces that stay
  eager, by module: the `siteSettings` store and the two pushes in `configure` (about 40 to 50 B
  each in `define`, `controls`, `highlight`); the `defineItemView` stub (about 30 B in `index`);
  in `playground`, the `editorExtensions` property of the element (about 60 B), `Model.foreign`
  with `siteOwner` in the pane and the items view (about 50 to 90 B), the `paidia.site` loader and
  its one trigger line (about 100 B) and the argument passing to the lazy chunks (about 30 to
  60 B, which keeps `kernel-*.js` out of the headless build); in `pane` and `item-host`, the one
  check (`siteSettings.views.length`) and the branch to `site.ts` (about 50 B each); `editor.ts`
  gives `siteExtensions` (about 80 B in the `basic` and `full` editors). Embed pays about 140 B
  more than the others: its chunk table holds a name, a SHA-384 hash and a size per chunk, so
  the three new chunks add entries to `embed.js` and to nothing else; its bundle holds one copy of
  `siteSettings`, in the shared config chunk. `items-api` 7.5 to 7.6 kB (the schema builders, a
  subset). Wrappers (budget 212500, main's): the consumer pages
  are main's pages, which register nothing; the pages that draw an item view are twins,
  `/<name>-views/`, built apart (their own `build()` call and, for Angular, their own project
  `site-views`) so that no chunk is shared with the measured page, and `configurations` never loads
  them (`tests/frameworks.spec.ts` drives them). Paidia bytes, main to this change: react
  202498 to 203009, preact 203477 to 204093, vue 203378 to 203721, svelte 203217 to 203525,
  solid 202806 to 203158, angular 208344 to 208797 (the largest, 3.7 kB under the ceiling); in
  all, with the framework and the page: react 262686 to 263295, preact 210977 to 211559, vue
  241984 to 242356, svelte 227843 to 228242, solid 255530 to 255828, angular 296038 to 296402:
  each total grows within 100 B of the wrapper's own bytes; what remains is the shared chunks'
  reshuffle (`config`, `outputs`). The golden file list equals main's. A wrapper's module as a whole grew with `itemView`,
  `controlView` and the portals (1943, 1991, 2232, 2513, 1954 and 1425 B for angular to 2402,
  2412, 2632, 2878, 2401 and 1509), held by ceilings of their own (2600, 2600, 2800, 3000, 2600); a
  page that imports only `Playground` is held to main's ceilings (components alone: react 1906,
  preact 1780, vue 2050, svelte 1825, solid 1799 B).

### D130. The size trim (2026-12-07)

Wave 3 added weight to every page, used or not. The trim takes it off the pages that use none of
it, with no change to the documented API, a behaviour, the default sandbox's goldens or the
number of files a page fetches (fewer is fine). Sizes are brotli bytes of the files a page
fetches, from `configurations` in Chromium (lambda-template; the echo package is 1.8 kB less on
the editor pages).

| configuration | main | wave 3 | round 1 | trimmed |
|---|---|---|---|---|
| below-fold | 200859 | 204969 | 201592 | 201545 |
| upgrade (parse) | 202095 (19203) | 206576 (20034) | 203200 (18143) | 203153 (18134) |
| run | 86231 | 88700 | 85792 | 85641 |
| parts | 87938 | 90456 | 87543 | 87390 |
| plain | 88356 | 90825 | 87923 | 87766 |
| basic | 188465 | 191664 | 188598 | 188539 |
| readonly-none | 204287 | 208526 | 205141 | 205093 |
| full | 202580 | 206770 | 203390 | 203344 |
| headless | 38763 | 39462 | 37634 | 37634 |
| embed | 193952 | 198363 | 195477 | 195431 |
| wrappers, react (paidia's bytes) | 202631 | 208149 | 205672 | 205099 |

Run, parts, plain and headless are under main. Basic is at main's size (+74). The pages that load
the full editor are 600 to 1000 B over main (full +764, readonly-none +806, below-fold +686,
upgrade +1058), embed 1479 B and the wrappers 2.5 kB (see below).

**Patterns, as rules for later packages.**

1. **A lazy feature's texts and controls travel with its chunk.** The registry (`LAZY` in
   `core/controls/control.ts`) holds a name and a loader, never a definition. Format, Rename and
   Code actions (`controls/server.ts`) and Pin (`controls/pin.ts`) left `BUILT_IN` and the drawn
   table of `packages/view/controls.ts`; `isBuiltIn` answers for a name that has a loader.
2. **A model hook that serves one feature moves behind the feature.** `lackedFeatures`
   (the degradations check) left `protocol/roles.ts` for `features/degradations.ts`; the
   English catalogue's checks (`checkCatalogue`, the placeholders, the plural families) load with
   the translator's file, the one case that needs them (`kernel/catalog.ts`).
3. **What a server may not offer is a chunk of its own, gated by the capabilities.** Highlights and
   folding (`core/editor/capable.ts`) load with the `full` editor only when the server's
   capabilities include one of them. The chunk imports no CodeMirror and none of the session's
   modules: its caller hands them in (`Deps`), so the build splits off no chunk that the editor's
   chunks and this one would share.
4. **A shared chunk is split only if the parse-phase file count stays as on main.** A module
   reached by lazy entries goes to a shared chunk, which adds a file per phase; a lazy chunk that
   is handed what it needs adds none. The English texts are in `protocol/messages-base.ts`
   (with `isMetaKey`), read by `core/i18n.ts`; `messages.ts` re-exports them and adds the checks.
   Its `messageKeys` and `pluralKeys` are annotated pure, so a bundler that cannot see the
   package's side-effect flags keeps nothing of it.
5. **Defaults ship minified.** `minifyRawCss` (`packages/element/minify-css.ts`) minifies each
   `?raw` sheet in the build: the default sheet, the static sheet and the editor's.
6. **A toolbar whose controls are all lazy keeps its line.** `.pg-hold` (a blank, inert button in the
   default sheet's required block) stays in the toolbar until the first control has loaded, so
   the code does not move (D106). The buttons of Format, Rename, Code actions and Pin carry the
   class of any other control and their `part` (`button[part="format"]`); the classes `pg-diff`,
   `pg-format`, `pg-rename` and `pg-code-actions` are gone (they were never on main).

**Measured and rejected.**

- The English texts out of the first paint (a lazy `messages` chunk
read by `t()` after load) save about 274 B on `run` but need a shared chunk, one more file at
parse, or a changed `checkCatalogue`; an extra file per phase is not allowed, so they stay.
- Copy of an output's text, which D91 leaves out for this very reason (its `itemsToText` would load with the control and, in a consumer's bundler, into every page). Built and measured: the snapshot chunk costs one file on every wrappers page, where the bundler no longer merges it with the English texts, and no way to reach it through a chunk that eager code does not share was found. The control copies the code only, as D91 says.
- Code actions behind the server's capability, as highlights and folding are. The keys of definition, format, rename, references and code actions (`actions.ts`, 2.2 kB rendered, with `panel.ts` 0.5 kB) can move into the `capable` chunk if the build is handed CodeMirror, the session's modules and the lazy `refactor.ts`; it was built and measured. Every test server offers one of those requests, so the chunk loads on every `full` page: one file more in the active phase and no bytes saved. A gate on code actions alone moves one key. Left as it is.

**What remains, and why.** Over main on the pages with the full editor: the D94 editor-lsp pieces
(`actions.ts`, `panel.ts`), the CodeMirror fold code that stays in the editor chunk, wave 3's
editor CSS, the language-server session's queries, the D128 upgrade observer and language
detection, and the small per-hook costs in `playground.ts` (one hook is 30 to 100 B). Embed pays
about 150 B more than the others in its chunk table (a name, a hash and a size per chunk) and
carries wave 3's loader. The wrappers' pages are 2.5 kB over main in paidia's bytes (react 202631 to 205099), against `full`'s +764. By file, react, brotli bytes, main to now: `playground` +1297, `editor` +799, `pane` +663, `editor-lsp` and `lsp` +560, `catalog` +243, `output` +205, `define` +185, the wrapper's module +535 (2481 B against 1946; preact, vue, svelte and solid +480 to +560), `i18n` and `messages` +1188 and `common` -3102 (the English texts left it). The element pages show the same files at about +1.4 kB in all (`playground` +1101, `editor` +656, `lsp` +240, `pane` +202). What the wrapper pages pay beyond them: the wrapper's module (about 500 B, the generated components with `Outlet`, the controls' slots, the portals; D127), `pane` (+460), `editor-lsp` (+320), `output` (+205) and `define` (+185). Those four are the consumer bundler's merging of chunks, not a module's. Cuts, estimated: a shared table for the slot props of the generated components, 100 to 150 B per framework; `Outlet` loaded with the first view, about 100 B; neither was done, since each changes generated code that the framework tests pin.

**Angular.** Its page is 5.3 kB over react's (paidia 210943 against 205672). About 0.9 kB is
the wrapper's module (1.6 kB against 2.5 kB, react's carries the views and portals); the other
4.4 kB is in the element's own files. esbuild takes each file of `cdn/element/` as one opaque
module, so it does not merge them the way Vite's build does (no module is in two chunks, checked
in its `stats.json`); the likeliest cost is compression across smaller chunks, and a second
re-minification of already minified code. Not measured further and not fixed: a fix would change
the element's chunk layout for one consumer.

**The largest modules on each path** (rendered bytes before compression) and the cuts, estimated
and not implemented (cut, brotli bytes, cost, risk):

- `run` and `plain`: `core/model/model.ts` 53.7 kB, `kernel/engine.ts` 22.0 kB,
  `element/playground.ts` 21.3 kB, `view/playground.css` 20.5 kB, `view/playground.ts` 12.3 kB.
  `plain` adds the field's chunk.
- `basic` and `full`: `@codemirror/view` 309.8 kB, `@codemirror/state` 84.0 kB,
  `@shikijs/vscode-textmate` 81.8 kB, `model.ts` 53.7 kB, `@codemirror/autocomplete` 52.6 kB.
- `headless`: `model.ts`, `engine.ts`, the changes and channel chunks (68.7 kB and 18.4 kB raw).

| cut | bytes | cost | risk |
|---|---|---|---|
| default sheet split by part (toolbar and tabs, items, editor), the editor's part loaded with it | 500 to 800 on run and plain | medium: three sheets, the order of the cascade | layout shift (D106) |
| model hooks of `stored`, `share`, `marks` and `examples` that are still in `model.ts`, behind their features | 600 to 1000 on every page | high: the model's tests and the features' order | wave 4's kernel trim covers the same ground |
| the `autocomplete` and `lint` packages' unused exports (the build's own selection of CodeMirror's modules) | 1500 to 2500 on basic and full | high: a patched or vendored CodeMirror | breaks on an update |
| the highlighter's `vscode-textmate` in a precompiled-only build | 4000 on pages whose grammar is compiled | high: a second engine (D121) | a second regex semantics |
| `engine.ts` split by role (the remote's socket, the worker's launcher) | 300 to 600 on run | medium | the D113 file count |
| embed's chunk table without the sizes | about 100 on embed | low: the loader checks the size | a weaker check of a chunk |

W11: Pin's press is in its own chunk (pattern 1); the compare branch of `output.js` was not
moved (not measured, expected under 50 B). W18, the facade's argument passing to the lazy site
chunks: about 30 to 60 B by D108's wave 3 note, kept because it holds `kernel-*.js` out of the
headless build; not changed.

**Amended 2026-12-07: the sheets the build writes are minified** (the author: idiomatic source
first, no byte tricks). `playground.css` and `static.css` were copied as written, so a comment
cost bytes and a budget pushed the source to be trimmed. Every shipped sheet now goes through one
function, `minifyCss` (`packages/element/sheets.ts`), esbuild's CSS transform with
`legalComments: "inline"`: the built directory's `playground.css` and `static.css`, the npm
package's `static.css`, the theme builder's sheets and, through `minifyRawCss`, the sheets the
elements embed as text. Comments and needless white space go; strings, `@layer` order and
selectors (`:state()`, `:has()`) are the source's. The markers of the block `unstyled` keeps are
`/*! required:begin */` and `/*! required:end */`, which esbuild keeps. esbuild (MIT) is a
devDependency; Lightning CSS (Vite's default CSS minifier) is MPL-2.0, so `build.cssMinify` is
`"esbuild"` where a Vite build could emit CSS. This replaces the hand-written minifier of D130,
whose `;}` rewrite also changed a string. The comments cut for size are back in `static.css`.
Measured (brotli, quality 11): `static.css` 8106 B raw, 1641 B before and 1169 B after, budget 1700
to 1200 B; `playground.css` 30254 B raw, 5905 B before and 3681 B after, `highlight-sheet` budget
6100 to 3800 B (the rule: 2 % above the measure, rounded up to 100 B). The generated theme sheets
are copied as generated. Pages link the sheets, so no chunk table lists them.

### D131. Size is a report, not a gate (2026-12-11)

The output is as small as idiomatic code makes it, and no check of the elements fails for a size.
Why: with a ceiling per module 2 % above its last measure, a change paid for its bytes with its
design (code copied to save an import, a check moved behind a download).

**No longer a failure:**

- a module of the elements over its budget (`checks.element-size`);
- a tested page whose script, in all or before a playground is near, is over the budget of its
  configuration (`checks.configurations`);
- a framework wrapper's own module over 2 kB (the same check; Vue's, Svelte's and the modules
  with the views had ceilings of their own);
- the sandbox switches' validators together over 1.5 kB (a unit test);
- more than 100 keys in the English catalogue (a unit test).

The unit test of the budget rule itself is gone too, and so are the numbers: `budget` and `parse`
in `packages/element/modules.ts`, and `sizes.ts --budgets`.

**Still a failure:**

- a built file of the elements that no row of `modules.ts` claims, and a file a row names that was
  not built (`sizes.ts --check`, `checks.element-size`);
- a page that fetches a file in another phase than its golden list says
  (`tests/golden/configurations/`, `checks.configurations`): nothing loads early unnoticed.

**The report.** `node packages/element/sizes.ts <element-dir>` prints, for a built directory, the
brotli bytes of each module (what it adds to the modules it needs) and of each tested
configuration by phase, with the package `echo`, each with its change against
[`docs/sizes.md`](sizes.md). `--write` records the numbers there. `checks.element-size` prints the
report into its log.

- A configuration's bytes are those of the files its golden list names, so the report needs no
  browser. `headless` and `wrappers` run script that a bundler wrote; the `configurations` test
  prints their bytes, and every other page's, for each package.
- A change quotes its difference per configuration against the commit it starts from, with the
  reason for each over 1 %. It does not write the file.
- `docs/sizes.md` is a printed file, written when a change lands on main. It holds bytes, no date
  and no change, so two runs on one build write the same file. No check compares it with a build.
- A path of a golden list that no built file has is named and not counted, and `--write` refuses
  to record until the list is rewritten.
- A configuration well over its guidance, or a feature that adds more than its checks and texts to
  a page without it, is a finding about the design: a seam is missing. It is never a failed check.

**Guidance.** The targets of D108's table, with what each page measures on 2026-12-11 (the
package `echo`; `wrappers`: the most of the six frameworks, paidia's bytes):

| Configuration | D108's target | Measured |
|---|---|---|
| `static` | 0 | 0 |
| `below-fold` | 6 kB until near | 8.6 kB until near, 201.6 kB in all |
| `upgrade` | 21 kB until near | 18.1 kB until near, 203.2 kB in all |
| `run` | 48 kB | 66.7 kB |
| `parts` | `run` + 1 kB | 68.4 kB (`run` + 1.8 kB) |
| `readonly-none` | `run` until Edit | 68.4 kB until Edit (`parts`), 203.4 kB in all |
| `plain` | 51 kB | 68.8 kB |
| `basic` | 172 kB (157 with a precompiled grammar) | 186.8 kB |
| `full` | 196 kB | 201.6 kB |
| `headless` | 34 kB | 37.6 kB |
| `embed` | `basic` + 4 kB | 195.5 kB (`basic` + 8.7 kB), the theme presets in its chunk table |
| `wrappers` | `full` + 2 kB of wrapper | 210.4 kB (Angular; the other five 205.0 to 206.1 kB) |

**The npm packages' size record stays:** `packages/build/npm-budget.json` (the measure plus 10 %,
D82) is a printed file that `npm-check.ts --update` rewrites, and `npm-check.ts` still compares
with it.

**Facts** (2026-12-11). Sizes are Node's brotli at quality 11 of each file alone. For `run` with
`echo` the report's total and the bytes counted from the test server's log are the same number,
66,661 B. Two built files can share a name once the hash is left out (`controls-*.js`): the report
counts the ones that the phase's other files import.

### D99. Engines that run steps natively on a remote (W23, 2026-12-07)

A language whose toolchain is a program (a compiler, an interpreter, a language server) runs on
a remote the site operates, behind the same package protocol (D71, S4). Two workers do it, and
`lib.mkLanguage` writes them into a package.

- **`paidia worker exec <package-dir> <worker> --file <name> --step <name>=<argv>…`**
  (`packages/build/native-exec.ts`). A step is a command: the document is saved as `<name>` in the
  jail's working directory (`PLAYGROUND_WORK`), each step runs there in turn, and the package's own
  outputs (its manifest) are served: an output whose id is a step's name runs the steps up to that
  one, any other output runs them all. A step's output is a `text/x-ansi` item per stream, sent
  again as it grows (at most every 50 ms); a step marked `--diagnostics` also has its
  `file:line:column: severity: message` lines shown as diagnostics on the document (the form
  compilers share; a line that names another file is not shown). A step that exits non-zero or ends
  on a signal stops the run with status `error`; the last step gets the output's `argv` and `stdin`.
  Output over 256 KiB (`--max-output`) stops the step; the host's cancel and time limit end the
  program and its process group. Commands are data: `{file}` in an argument is the document's name,
  nothing names a language. Why steps and not a shell string: an argument vector has no quoting
  to get wrong, and the package states each command where it is read.
- **`paidia worker lsp <package-dir> <worker> [--root <dir>] -- <server command…>`**
  (`native-lsp.ts`). A bridge, not a server: the host's JSON-RPC (LSP framing) goes to the
  native server's stdin and back. The host's names (`playground:///<id>/main.ext`) become files:
  the bridge keeps each open document as a file under the working directory (didOpen, didChange
  with the protocol layer's `applyChanges`, didClose) and rewrites these URI fields of LSP
  (`uri`, `rootUri`, `targetUri`, `scopeUri`, `oldUri`, `newUri`, the keys of a workspace edit's
  `changes`) in both directions. Text that contains the prefix is never rewritten; a name that
  would leave the directory (`..`, an encoded `..`) refuses the message and ends the worker;
  `processId` is sent as null, since the host's pid means nothing in the jail. Why by field, not
  by prefix over the whole message: a program's own text may hold `playground:///`.
  - *A place outside the working directory* that the server names (a library's source, say) reaches
    the page as one constant, `playground://outside/`, in each of those fields, so none of them
    holds a path of the remote. Dot segments, encoded ones too, are resolved before the test; a
    URI that is not a `file:` one is outside. No document has that name (a document's URI has an
    empty authority), so the page takes it for another document: it opens nothing there and
    refuses an edit that touches it. Why one name: a hash, a counter or the file's name tells two
    such places apart, which the page does not need. Why not leave the place out: a rename that
    reaches outside would look complete, and the page would apply half of it.
  - *Limits.* A URI that is not the host's, `playground://outside/` too, ends the worker when the
    page sends it back (`codeAction/resolve` returns the server's own object). Everything outside
    those fields passes as it is and can still name a path of the remote: a server's free text (a
    hover, a message); LSP's other URIs (`CodeDescription.href`, `DocumentLink.target`,
    `RelativePattern.baseUri`, `NotebookCell.document`, the keys of `relatedDocuments`); a URI
    under another name in `data` or in a command's arguments. The page reads none of these URIs
    today.
  - *Before a package ships a native language server* it decides on those URIs and adds the
    bridge's row to the VM check (`checks.remote-vm`), which has none.
  - Facts (2026-12-11): an LSP `DocumentUri` is a string that parses as a URI, and each side may
    encode it its own way (LSP 3.18); its metamodel types no URI but those fields and the five
    members named above; no standard names a place outside the workspace, and
    `vscode-languageclient` and jupyter-lsp pass such a URI on unchanged; Node's `fileURLToPath`
    resolves encoded dot segments, rejects encoded slashes and leaves the containment test to its
    caller.
- **`native-cli.ts`** runs both as a program with nothing else behind it, so that a jail's closure
  holds this file, the protocol layer and the worker library, not the build tools. `packages.remote-world`
  carries it with the hosted world; the `paidia` command (`worker exec`, `worker lsp`) loads them
  on demand. Neither imports the remote (AGPL); both are in the permissive part.
- **`mkLanguage`'s `remote`**: an attribute set by worker id, `{ exec = { file, steps, maxOutput? };
  closure; env; limits; warm; startMs; }`, or `lsp = [ command… ]`, or `command = [ … ]` for a
  program that speaks the protocol itself. The package declares the worker with `remote` and no
  variants; the entry (command and closure: store paths) never enters the package (D74), it is
  `passthru.native`, a file beside it, and `assemble --native` hashes it into the manifest's
  `remote.build` (a source's `remote` may leave `build` out; the builder fills it, and fails if it has
  neither). `paidia engines --native`, `lib.mkRemoteEngines` and `lib.checkLanguageRemote` pass the
  entries to the engines directory. A native language's derivation depends on the worker files
  (`remote-world`), unlike a browser package's (D77): the entry names them, and the hash says which
  build the page holds; `checks.language-inputs` does not list it.
- **`templates/native`** (0BSD): the λ-calculus of the other two templates as a native command-line
  tool, no browser variant, one `exec` worker (`build` is `lambda check`, `run` is `lambda run`; see the
  amendment below).
- **Containment.** A native engine runs only where every engine does: in the jail (bubblewrap's empty
  namespaces and `--disable-userns`, no capabilities, the supervisor's cgroup and limits, seccomp),
  with the closure its entry names mounted read-only and nothing else of the host. No engine is
  reachable beyond loopback without the jail: `unsafeProcess` stays loopback-only, needs the ticket
  secret and checks `Host` (D71). The reader's program is a child of the worker, in the same jail:
  its limits are the jail's (memory, processes, CPU, output, `busyMs`). `checks.remote-vm` runs a
  native engine whose program is the hostile worker's own probes (`hostile.cjs program`, the same
  list: identity, environment, file descriptors, network, DNS, abstract and Unix sockets, host
  files, the store, processes, writes, cgroup files, symlinks, 23 system calls, disk) with none
  escaping, the memory, fork and busy limits ending the session with 4507 and their words, a
  flooding program cut by the worker with the session alive, and nothing left afterwards; it also
  runs the native template through nginx, a real syntax check and run in a real jail.
- **Not here:** Lean 4 and any real language (the languages repository: its `mkLanguage` call gives
  the toolchain's closure and, for a server, `lsp`; a package that needs a long start sets
  `startMs`); warm pools and resume (S5); a language server through the jail in the VM check (the
  bridge is tested against a fake server, its jail is the same as `exec`'s).
- **Facts relied on (2026-12-07):** a tool with a closure of its own runs under a clean environment in the VM jail; LSP names
  documents and places in `uri`, `rootUri`, `targetUri`, `scopeUri`, `oldUri`, `newUri` and a workspace edit's
  `changes` keys (LSP 3.17).

**Amendment (2026-12-07): the native template is the λ-calculus as a command-line tool.** Ready-made
playgrounds belong in the languages repository (D72); the framework keeps templates and fixtures. A
template over a real language's interpreter would be a playground for that language, and one over a
third-party toolchain would carry its licence (tinycc is LGPL; the templates are 0BSD). So
`templates/native` runs the language of `templates/typescript` and `templates/rust`: the Rust template's
crate gains a `[[bin]]`, `lambda` (`src/bin/lambda.rs`, built as `packages.lambda-template-rust-cli`),
with two commands, `lambda check <file>` and `lambda run <file> [term…]` (the program applied to each
argument term, then to standard input if there is any, as a tool takes its input). It prints errors and
free variables as `file:line:col: error|warning: message`, as a compiler does, so the template shows what a
site that wraps a compiler it cannot port writes: the two commands and the closure, nothing else. The three
templates now share one language and the same examples and expected output (identical `.expected` files), so a
reader can compare the three routes. `worker exec` shows a diagnostics step when it ends, its
diagnostic lines drawn on the code and only the other lines as text, so a checker's warnings are not
repeated in the output. The tool's closure is 7 store paths (50.1 MB; an interpreter such as Lua's was 44.1 MB);
no third-party toolchain is shipped. The earlier version of this template over Lua and, before it, over tinycc
is superseded.

### D125. A role placed on a remote (W24, 2026-12-07)

A site places one role of a package's workers on a remote and leaves the others in the browser,
or the reverse (D93's placement, per worker, by D113's roles). Wire, jail and protocol are
unchanged: the remote sees one hello per worker as before.

- **The call.** `configure({ remotes: { run: { url, roles: ["lsp"] } } })`; `roles` is a list of
  `outputs` and `lsp`, `configure()` only (never an attribute, a fence, a manifest or the URL,
  D105), frozen with the remote. Given, `prefer` defaults to `"remote"`: the roles go to the
  remote first. A worker that serves a role not listed stays where it was, so a package whose one
  worker serves both roles is not split. Absent, every role goes, as `prefer` says.
- **Placement is per worker.** `Engine` keeps, per worker, whether it goes to the remote though
  it has a browser variant (`#away`), instead of one flag. A refusal or a dropped socket
  (D93's cases) removes only the workers of the start it ended, for the rest of the page's life,
  and the state keeps `ready`: the other roles stay where they are. When no browser variant
  starts, the remote is on offer only for the workers whose roles it takes (all without `roles`):
  with `["lsp"]` the reader sees that failure and is never asked to send a run there. A late role (the language
  server after Run's worker) now falls back on its own too; before, only the first start did.
- **Consent comes first, whatever the role (D93, D109 row 22, D115), and it names what it does.**
  A worker on the remote starts only after the reader agrees; the engine's check is the same. The
  model starts the language server's role only when that check passes (`#serverHeld`): until the
  reader agrees, the roles that run in the browser start without it, nothing the reader types is
  sent, and the playground has no server (`state.server` is `none`: no diagnostics, hover or
  completion) and no error. When no worker that runs the outputs is on the remote, Run is the plain
  Run (no "Run on host", no held press), and the question is its own: `state.remote.check`, a notice
  in the output pane (it does not take focus, and sits below the code, D106) saying that checking
  as the reader types sends the code to the host, with "Check code on host" and "Not now". Only a
  press through that notice agrees (D115, `pg.activate({ by: event })`, held for any other reader's
  press), and connects the server; "Not now" keeps `server: none`. Where a worker that runs the
  outputs is on the remote, D93's notice is unchanged. The host's `activate()` gets `remote-consent`,
  as its `run()` does. The notice's texts, four for a run and four for checking alone, are keys of
  the one English catalogue (`protocol/messages-base.ts`), written out in `view/remote-notice.ts`.
  No D109 row, switch or consent default changed.
- **Role names are strict.** `roles` accepts only `outputs` and `lsp` (D113) and `configure()`
  throws on anything else, as it does for every other key (D105).
- **Size.** A page that sets no `remotes` fetches nothing more, and no configuration's file
  list changed, but the code is eager, not in the remote's chunk: placement must be known before
  the first worker starts and `configure()` must throw at the call. The pieces: the `roles` key
  and its default in `configure()`'s validation (about 50 B), the engine's per-worker flags and
  the fallback of a late role (about 85 B), and the model's check that holds the server's role
  until the reader agrees (about 40 B). Measured 2026-12-07 against the commit before, with
  `configurations` in Chromium (total brotli bytes, before the notice's keys moved): run +163, parts +165, plain +162, basic
  +122, full +117, headless +128, embed +103, wrappers +11; the first three are about 15 B over
  the 150 B a page that uses none of a package may cost, and no budget moved. A trim after the
  integration moves the model's check into the lazy `remote` feature. `launch-remote`
  is unchanged.
- **Tests.** Unit: the config's `roles`, the engine's placement, the consent wait and each
  fallback (`kernel/engine.test.ts`). `tests/remote.spec.ts`: the `roles` package with `lsp` on
  the loopback remote and its outputs worker in the page, in three browsers: no socket and no
  diagnostics before the reader agrees, one socket after, the diagnostics from the remote.
- **For the languages.** Nothing to change: a package with a worker per role (a `serves` list of
  one) can be split; one whose worker serves both cannot, and `roles` then leaves it where it is.
