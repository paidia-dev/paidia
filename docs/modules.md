# Modules

What a page can download, module by module, generated from `packages/element/modules.ts`
(do not edit it by hand: `node packages/adapters/gen/write.ts --write`). A page downloads
a module only when something declares it, and only when its phase comes. Why and how:
[`docs/plan.md`](plan.md) D107, D108.

## Every module

**Size** is a ceiling, brotli: what the module adds to the modules it needs.
`node packages/element/sizes.ts <element-dir>` prints what each measures;
`checks.element-size` holds each within its ceiling.

| Module | Holds | Declared by | Loads | Needs | Size | Reach |
|---|---|---|---|---|---|---|
| `define` | the three elements as shells, `configure`, the style registry | the page's script | parse | – | 8.2 kB | kernel |
| `static-sheet` | the static view: the page's `<pre>` in the code's box, the toolbar's reserved row | the page's `<link>` | parse | – | 1.5 kB | data |
| `upgrade` | `upgrade()`: plain code blocks wrapped as playgrounds | `data-upgrade` on the script, `upgrade()` | parse | `define` | 11.0 kB | page |
| `controls` | `paidia/controls`: what the toolbar's buttons show and do as data, `defineControl`, the indicator's words and hold (D116) | a view with controls (`<paidia-playground>`, `<paidia-output controls>`), a bundler's `import` of `paidia/controls` | near | – | 10.6 kB | page |
| `playground` | the model, the engine, frames, the catalogue, the Solid view of `<paidia-playground>` | `<paidia-playground>` | near | `define`, `controls` | 80.2 kB | kernel |
| `output` | `<paidia-output>`'s view | `<paidia-output>` | near | `define`, `controls` | 74.5 kB | page |
| `items` | `<paidia-items>`'s view | `<paidia-items>` | near | `define` | 76.2 kB | page |
| `highlighter` | the highlighter (D112): Shiki's tokenizer primitives and JavaScript regex scanner, over a package's grammar, with its compiled patterns when it has them (D121) | the editor, uncoloured static code in a mounted view (`tokens()`), a code item, `paidia/highlight` | mount | `playground` | 17.6 kB | page |
| `highlight-translate` | the translator (D121): Oniguruma patterns to JavaScript expressions, `oniguruma-to-es` | a package whose manifest lists no usable compiled grammar, `new Highlighter(grammars)` from `paidia/highlight`, given no `compiled` or `translate` | mount | `highlighter` | 18.2 kB | page |
| `editor-basic` | CodeMirror: history, keys, brackets, line numbers, the folded hidden parts, colours; read-only in place | `editor="basic"` or `"full"` (the default) on `<paidia-playground>` | edit | `playground`, `highlighter` | 103.7 kB | page |
| `editor-lsp` | the editor as a client of the session: diagnostics, completion, hover, signature help, inlay hints, semantic tokens, keys for format and definition | `editor="full"` and a worker serving `lsp`, minus what `disable` names | active | `editor-basic` | 7.6 kB | page |
| `lsp-session` | the model's language-server session and its queries (D85) | `editor="full"` and a worker serving `lsp`, a query method (`hover`, `inlayHints`) | active | `playground` | 4.7 kB | page |
| `markdown` | `marked`: a server's Markdown as HTML | a Markdown answer to a hover, completion or `inspect` | use | – | 10.8 kB | page |
| `editor-vim` | Vim's key bindings | `keymap="vim"`, the keymap control | use | `editor-basic` | 36.7 kB | page |
| `launch-remote` | the launcher of a worker on the site's remote (D93) | `configure({ remotes })` and a worker with `remote` | active | `playground` | 2.4 kB | kernel |
| `dagre` | dagre: the layout of a graph item | a graph item without positions | item | – | 14.6 kB | page |
| `index` | `paidia/element`: the classes without defining them, `configure`, `upgrade()` | a bundler's `import` of `paidia/element` | parse | – | 8.7 kB | kernel |
| `highlight` | `highlight()` and `highlightRanges()` for a page (`highlight.js`): no engine, no translator | a page's import of the element's `highlight.js` | parse | – | 32.2 kB | page |
| `highlight-build` | `paidia/highlight`, for a build or a bundler: the same, and the `Highlighter` that colours code at build time, translating a grammar's patterns itself (D121) | a bundler's `import` of `paidia/highlight` | parse | – | 50.6 kB | page |
| `items-api` | `paidia/items`: items checked and printed, no DOM | a bundler's `import` of `paidia/items` | parse | – | 7.5 kB | page |
| `highlight-sheet` | the colours of `highlight()`'s HTML | the page's `<link>` | parse | – | 5.6 kB | data |
| `loader` | `defineFrom()`: the elements from a CDN, every file checked by hash (D88) | the page's script | parse | – | 1.5 kB | kernel |
| `embed` | the one-script embed: the loader with the chunk table inside (D88), in `cdn/` | the page's script | parse | – | 5.3 kB | kernel |

**Loads:** `parse` with the page's script; `near` when its element comes within one
viewport of the visible area; `mount` when the view draws; `edit` when the editor is
made; `active` on Run or Activate; `item` with the first item of its kind; `use` on
the first call or press that needs it.

**Reach:** `kernel` touches frames, ports, settings or markup; `page` the public model
only; `data` is a sheet.

## Tested configurations

Each runs in Chromium, Firefox and WebKit (`tests/configurations.spec.ts`,
`checks.configurations`): it works, the files it fetches in each phase equal
`tests/golden/configurations/<name>.json`, the code's box does not move, and its
script is within the ceiling below (brotli, every phase).

| Configuration | Page | Script | Also asserts |
|---|---|---|---|
| `static` | a playground's `<pre>` and `static.css`, no script | 0.0 kB | no script is requested |
| `below-fold` | two playgrounds three viewports below the top | 235.2 kB | nothing but `define` is fetched until a playground comes near (D110) |
| `upgrade` | one script with `data-upgrade`, blocks three viewports below the top | 236.4 kB, 20.7 kB before a playground is near | nothing but `define` and `upgrade` is fetched until a block comes near (D110) |
| `run` | `editor="none"`, code coloured by the build | 116.1 kB | no editor chunk, and no highlighter chunk before a code item; a package with a worker per role fetches only the `outputs` worker's files (D113) |
| `readonly-none` | `editor="none"` and a site's own Edit button, which clears `readonly` and raises the rung | 235.2 kB | no editor chunk before Edit; Edit loads it once; the code's box does not move (D106) |
| `basic` | `editor="basic"`, a language with a server | 222.7 kB | no session, completion, lint or `marked` chunk; the highlighter chunk loads and, for a compiled grammar, the translator chunk does not (D121); a package with a worker per role fetches no file only its `lsp` worker lists (D113, D114) |
| `full` | the default, a language with a server | 235.2 kB | – |
| `headless` | `createPlayground` and one run, bundled by Vite, in a page | 43.9 kB | – |
| `embed` | `editor="basic"` by `embed.js` from a second origin, inline frame, a host with no headers | 228.8 kB | – |
| `wrappers` | React, Preact, Vue, Svelte and Angular, rendered on a server and hydrated, on `full` | 324.1 kB | – |
