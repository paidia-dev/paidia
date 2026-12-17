# The decisions

Every decision of this project, printed from the first lines of the files in
`docs/decisions/` (do not edit it by hand: `node packages/adapters/gen/write.ts --write`).

A decision is one file, `docs/decisions/D<n>.md`: what holds, with its reason and its date. A new
one takes the next free number; a number is never reused. A decision that changes an earlier one
adds a paragraph that starts with **Amended** to the earlier file (D144).

Texts cite `docs/plan.md` with a decision's number, a section's or a source's. Each is at:

| Cited | Found in |
|---|---|
| D1, D2, … | `docs/decisions/D<n>.md`, linked below |
| §1, §2, §4 to §10 | [`docs/decisions/background.md`](decisions/background.md), under the same numbers |
| §3 | the list below |
| [P1], [G2], … | the same file as the sections, under [Sources](decisions/background.md#sources) |

## The list

- [D1](decisions/D1.md). One interface; the five languages are instances (2026-11-30)
- [D2](decisions/D2.md). The manifest (2026-11-30) *(the author's, §9)*
- [D3](decisions/D3.md). Editor intelligence: standard LSP over JSON-RPC (2026-11-30)
- [D4](decisions/D4.md). Outputs: `playground/*` methods on the same connection (2026-11-30) *(the author's, §9)*
- [D5](decisions/D5.md). Containment: the sandboxed frame, generalised (2026-11-30) *(the author's, §9)*
- [D6](decisions/D6.md). Two frame policies, chosen by the variant (2026-11-30)
- [D7](decisions/D7.md). No cross-origin isolation; Koka's server loses its SharedArrayBuffer (2026-11-30) *(the author's, §9)*
- [D8](decisions/D8.md). WebAssembly first, JavaScript by feature detection (2026-11-30)
- [D9](decisions/D9.md). One grammar per language: TextMate (2026-11-30)
- [D10](decisions/D10.md). The core and its front ends (2026-11-30)
- [D11](decisions/D11.md). Styling (2026-11-30)
- [D12](decisions/D12.md). Activation (2026-11-30)
- [D13](decisions/D13.md). Custom renderers run sandboxed (2026-11-30)
- [D14](decisions/D14.md). Graph layout by the host (2026-11-30)
- [D15](decisions/D15.md). Haskell: which route (2026-11-30) *(the author's, §9)*
- [D16](decisions/D16.md). Storage and sharing (2026-11-30)
- [D17](decisions/D17.md). Headers as data (2026-11-30)
- [D18](decisions/D18.md). Hosts that add `X-Frame-Options: DENY` (2026-11-30) *(the author's, §9)*
- [D19](decisions/D19.md). Nix (2026-11-30)
- [D20](decisions/D20.md). Tests (2026-11-30)
- [D21](decisions/D21.md). More languages: Python, JavaScript, TypeScript, Rust, Rocq, Agda, Lean (2026-11-30)
- [D22](decisions/D22.md). The OCaml package (2026-11-30)
- [D23](decisions/D23.md). The Koka package (2026-11-30)
- [D24](decisions/D24.md). The Effekt package (2026-11-30)
- [D25](decisions/D25.md). The OxCaml package (2026-11-30)
- [D26](decisions/D26.md). The Haskell package (2026-11-30, rebuilt on ghc-wasm-meta and extended 2026-12-01)
- [D27](decisions/D27.md). The JavaScript and TypeScript packages (2026-11-30)
- [D28](decisions/D28.md). The Python package (2026-11-30)
- [D29](decisions/D29.md). The Rocq package (2026-11-30)
- [D30](decisions/D30.md). The Agda package (2026-11-30)
- [D31](decisions/D31.md). The Rust package (2026-11-30)
- [D32](decisions/D32.md). The Rust template (2026-12-01)
- [D33](decisions/D33.md). Host features beyond the protocol (2026-12-01)
- [D34](decisions/D34.md). Narrow screens and touch (2026-12-01)
- [D35](decisions/D35.md). The npm package, for a site's own build (2026-12-01)
- [D36](decisions/D36.md). The repository's own site (2026-12-01)
- [D37](decisions/D37.md). The logic packages, from deduxit (2026-12-02)
- [D38](decisions/D38.md). A host that keeps code and outputs in a shared document (2026-12-02)
- [D39](decisions/D39.md). Outputs linked to the document, graphs fixed, SVG in the page's colours (2026-12-02)
- [D40](decisions/D40.md). Outputs as panes a site arranges (2026-12-02) *(the author's)*
- [D41](decisions/D41.md). Outputs computed at build time, and the links and controls around outputs (2026-12-02)
- [D42](decisions/D42.md). The SQL package (2026-12-02)
- [D43](decisions/D43.md). The Prolog package (2026-12-02)
- [D44](decisions/D44.md). The Gleam package (2026-12-02)
- [D45](decisions/D45.md). The Lua package (2026-12-02)
- [D46](decisions/D46.md). The Standard ML package (2026-12-02)
- [D47](decisions/D47.md). The Typst package (2026-12-02)
- [D48](decisions/D48.md). The Scheme package (2026-12-02)
- [D49](decisions/D49.md). Code before the reader's: a setup and a prelude (2026-12-03) *(the author's)*
- [D50](decisions/D50.md). A watchdog for the language server (2026-12-03)
- [D51](decisions/D51.md). The grammar and renderer modules are checked by their hashes (2026-12-03)
- [D52](decisions/D52.md). Outputs linked to each other, marks the page keeps, parameters for a run (2026-12-03)
- [D53](decisions/D53.md). Renderers that link (2026-12-03)
- [D54](decisions/D54.md). `activate()` on the element (2026-12-03)
- [D55](decisions/D55.md). Solid 2 (2026-12-03)
- [D56](decisions/D56.md). Run fills every output that runs on Run; the logics' evidence in panes (2026-12-03)
- [D57](decisions/D57.md). A time limit per step (2026-12-03)
- [D58](decisions/D58.md). Haskell: local packages, a Compile output, the compiler's version (2026-12-03)
- [D59](decisions/D59.md). Koka: its version, fip diagnostics, a compile output, wrong JavaScript refused (2026-12-03)
- [D60](decisions/D60.md). A harness for a site's cells and exercises; the Check library as a findlib package (2026-12-03)
- [D61](decisions/D61.md). For a learning site: the keyboard, screen readers, the first edit, localStorage (2026-12-03)
- [D62](decisions/D62.md). OCaml for a learning site (2026-12-03)
- [D63](decisions/D63.md). Scopes, and engines that end (2026-12-03)
- [D64](decisions/D64.md). Change outputs: errors and cheap runs (2026-12-03)
- [D65](decisions/D65.md). For a chat: the editor alone, its geometry, static highlighting, items outside (2026-12-03)
- [D66](decisions/D66.md). For a chat: the language server without the editor, ranges, typing, tooltips (2026-12-03)
- [D67](decisions/D67.md). The next version's API: the protocol layer, the kit, exercises, composition (2026-12-04)
- [D68](decisions/D68.md). The built directory and serving (2026-12-04)
- [D69](decisions/D69.md). The front end: one model, three elements, entries, tokens, testing (2026-12-04)
- [D70](decisions/D70.md). The flake: a partition for the inputs, one engine vocabulary, sources without IFD (2026-12-04)
- [D71](decisions/D71.md). Engines on a remote the site operates (2026-12-04)
- [D72](decisions/D72.md). Two repositories, and the npm package's name (2026-12-04)
- [D73](decisions/D73.md). Licences by part (2026-12-04)
- [D74](decisions/D74.md). A built directory references no store path (2026-12-04)
- [D75](decisions/D75.md). A mode for hosts that send no headers (2026-12-04)
- [D76](decisions/D76.md). A native default look, and every part of it restylable (2026-12-04)
- [D77](decisions/D77.md). A language package depends on the protocol layer and nothing else (2026-12-04)
- [D78](decisions/D78.md). The next API: one model, elements everywhere, published (2026-12-05)
- [D79](decisions/D79.md). The model's state is a snapshot, a run is a handle (2026-12-05)
- [D80](decisions/D80.md). The static view: a page's own `<pre>`, `attach`, `upgrade()` (2026-12-05)
- [D81](decisions/D81.md). Translation, and the toolbar in a file per item (2026-12-05)
- [D82](decisions/D82.md). Packages for the npm registry and a CDN (2026-12-05)
- [D83](decisions/D83.md). Theme presets and a builder (2026-12-05)
- [D84](decisions/D84.md). Protocol negotiation and the first additions (2026-12-05)
- [D85](decisions/D85.md). The language-server session (2026-12-05)
- [D86](decisions/D86.md). Markdown and static rendering: one fence notation, `./static`, the pipelines (2026-12-05)
- [D87](decisions/D87.md). Generators, and the React and Preact wrappers (2026-12-05)
- [D88](decisions/D88.md). Files from a CDN: the hash chain, the one-script embed, the inline frame (2026-12-05)
- [D89](decisions/D89.md). Vue, Svelte and Angular (2026-12-05)
- [D90](decisions/D90.md). Marks, bands and compare (W11, 2026-12-06)
- [D91](decisions/D91.md). Input up front, copy and download (W12, 2026-12-06; amended 2026-12-06)
- [D92](decisions/D92.md). Cells that build on earlier cells (2026-12-05)
- [D93](decisions/D93.md). The remote's page side (2026-12-05)
- [D94](decisions/D94.md). The server's requests as keys and controls; degradations (2026-12-06)
- [D97](decisions/D97.md). Input during a run (2026-12-16)
- [D98](decisions/D98.md). Sessions kept between runs (2026-12-16)
- [D99](decisions/D99.md). Engines that run steps natively on a remote (W23, 2026-12-07)
- [D102](decisions/D102.md). The release: the candidate's checks, the dry run, the notes and the account steps (2026-12-17)
- [D103](decisions/D103.md). The translation rework (2026-12-05)
- [D104](decisions/D104.md). The name Paidia (2026-12-05) *(the author's)*
- [D105](decisions/D105.md). Sandbox levels (2026-12-05) *(the author's request; waves 1 and 2 built)*
- [D106](decisions/D106.md). Status in the toolbar, and nothing shifts the code (2026-12-05)
- [D107](decisions/D107.md). Pay for what you use (2026-12-05) *(the author's request)*
- [D108](decisions/D108.md). A walled kernel, a model core with features, a module per declaration (2026-12-05)
- [D109](decisions/D109.md). The default sandbox, protection by protection (2026-12-05) *(approved by the author)*
- [D110](decisions/D110.md). Load near the viewport, lean builds, Markdown off the editor's path (2026-12-05)
- [D111](decisions/D111.md). The kernel wall (2026-12-05)
- [D112](decisions/D112.md). The highlighter on tokenizer primitives, off the static path (2026-12-05)
- [D113](decisions/D113.md). Workers by role, files once (2026-12-05)
- [D114](decisions/D114.md). The editor ladder, one language-server client, read-only in place (2026-12-05)
- [D115](decisions/D115.md). The default sandbox in the kernel (W6, 2026-12-05)
- [D116](decisions/D116.md). Headless controls (2026-12-05)
- [D117](decisions/D117.md). The model core, features and the facade (W8, 2026-12-06)
- [D118](decisions/D118.md). The view package, the shell and `<paidia-control>` (W9a, 2026-12-06)
- [D119](decisions/D119.md). Switches as directories (W10, 2026-12-06)
- [D120](decisions/D120.md). The `plain` editor (W14, 2026-12-06)
- [D121](decisions/D121.md). Precompiled grammars (W15, 2026-12-06)
- [D122](decisions/D122.md). Trusted Types, `paidia headers --trusted-types` and the `markup` switch (W16, 2026-12-06)
- [D123](decisions/D123.md). Autorun (W17, 2026-12-06)
- [D124](decisions/D124.md). Third-party seams, public and proven (W18, 2026-12-06)
- [D125](decisions/D125.md). A role placed on a remote (W24, 2026-12-07)
- [D126](decisions/D126.md). The rich views in plain DOM (W9b, 2026-12-06)
- [D127](decisions/D127.md). Wrappers native to their frameworks (W9c, 2026-12-06)
- [D128](decisions/D128.md). Any site that produces HTML: generators' blocks, `observe`, `--for json` (W28, 2026-12-06)
- [D129](decisions/D129.md). The fewest tests that prove every feature (2026-12-06)
- [D130](decisions/D130.md). The size trim (2026-12-07)
- [D131](decisions/D131.md). Seams before features, rules for code, and size as a report (2026-12-11)
- [D132](decisions/D132.md). `packages/data`: the protocol package holds the protocol, pure data is a layer of its own (2026-12-11)
- [D133](decisions/D133.md). One table of methods, and one peer that sends and serves by it (2026-12-11)
- [D134](decisions/D134.md). The security switches are objects, and their users loop over a list (2026-12-11)
- [D135](decisions/D135.md). The bundler makes the chunks, one plugin pins them, a check reads them back (2026-12-11)
- [D136](decisions/D136.md). One reader for data from outside, a frozen catalogue, and a site's own words (2026-12-11)
- [D137](decisions/D137.md). The model by concern, and one host for every feature (2026-12-11)
- [D138](decisions/D138.md). The editor: one extension point, the features' parts in every editor, a control's keys, its sheets as files (2026-12-12)
- [D139](decisions/D139.md). One table of the elements' attributes, and what content may set (2026-12-12)
- [D140](decisions/D140.md). The view as parts that watch slices, a table of regions and a table of item views (2026-12-15)
- [D141](decisions/D141.md). The kernel's entry holds what its callers use; a manifest is frozen at load (2026-12-16)
- [D142](decisions/D142.md). The remote's limits are read by a schema, and one matcher reads header rules (2026-12-12)
- [D143](decisions/D143.md). A press says what it did; Copy of an output; the loader's Trusted Types error (2026-12-16)
- [D144](decisions/D144.md). A decision is a file, and the documents name real files (2026-12-11)
- [D145](decisions/D145.md). Sessions and input during a run: the seams in the protocol, kernel and model (2026-12-16)
- [D146](decisions/D146.md). The browser tests run as checks side by side, each on the files it reads (2026-12-16)
- [D147](decisions/D147.md). A worker that keeps failing pauses its restarts; the stores keep the input (2026-12-16)
- [D148](decisions/D148.md). Twelve npm packages: `@paidia/core`, one per framework, and the four scoped ones (2026-12-17)
