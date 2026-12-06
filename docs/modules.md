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
| `define` | the four elements as shells, `configure`, the style registry | the page's script | parse | – | 8.6 kB | kernel |
| `static-sheet` | the static view: the page's `<pre>` in the code's box, the toolbar's reserved row | the page's `<link>` | parse | – | 1.5 kB | data |
| `upgrade` | `upgrade()`: plain code blocks wrapped as playgrounds | `data-upgrade` on the script, `upgrade()` | parse | `define` | 10.8 kB | page |
| `controls` | `paidia/controls`: what the toolbar's buttons show and do as data, `defineControl`, the indicator's words and hold (D116) | a view with controls (`<paidia-playground>`, `<paidia-output controls>`), a bundler's `import` of `paidia/controls` | near | – | 10.9 kB | page |
| `playground` | the model, the engine, frames, the catalogue, the plain-DOM view of `<paidia-playground>` (toolbar, tabs, a text and ANSI pane, the live region) | `<paidia-playground>` | near | `define`, `controls` | 54.9 kB | kernel |
| `control` | `<paidia-control>`: one control drawn or wrapped, on `paidia/controls` | `<paidia-control>` | near | `define`, `controls`, `playground` | 1.8 kB | page |
| `output` | `<paidia-output>`'s view | `<paidia-output>` | near | `define`, `controls` | 76.2 kB | page |
| `rich-pane` | the Solid bridge of a playground's rich panes (an item that is not text or ANSI), until their plain views land | an item of a kind the base pane does not draw | item | `playground`, `output` | 0.4 kB | page |
| `items` | `<paidia-items>`'s view | `<paidia-items>` | near | `define` | 77.9 kB | page |
| `highlighter` | the highlighter (D112): Shiki's tokenizer primitives and JavaScript regex engine, over a package's grammar | the editor, uncoloured static code in a mounted view (`tokens()`), a code item, `paidia/highlight` | mount | `playground` | 34.3 kB | page |
| `editor-basic` | CodeMirror: history, keys, brackets, line numbers, the folded hidden parts, colours; read-only in place | `editor="basic"` or `"full"` (the default) on `<paidia-playground>` | edit | `playground`, `highlighter` | 103.8 kB | page |
| `editor-lsp` | the editor as a client of the session: diagnostics, completion, hover, signature help, inlay hints, semantic tokens, keys for format and definition | `editor="full"` and a worker serving `lsp`, minus what `disable` names | active | `editor-basic` | 7.6 kB | page |
| `lsp-session` | the model's language-server session and its queries (D85) | `editor="full"` and a worker serving `lsp`, a query method (`hover`, `inlayHints`) | active | `playground` | 4.7 kB | page |
| `markdown` | `marked`: a server's Markdown as HTML | a Markdown answer to a hover, completion or `inspect` | use | – | 10.8 kB | page |
| `editor-vim` | Vim's key bindings | `keymap="vim"`, the keymap control | use | `editor-basic` | 36.7 kB | page |
| `launch-remote` | the launcher of a worker on the site's remote (D93) | `configure({ remotes })` and a worker with `remote` | active | `playground` | 2.4 kB | kernel |
| `dagre` | dagre: the layout of a graph item | a graph item without positions | item | – | 14.6 kB | page |
| `index` | `paidia/element`: the classes without defining them, `configure`, `upgrade()` | a bundler's `import` of `paidia/element` | parse | – | 9.1 kB | kernel |
| `highlight` | `paidia/highlight`: `highlight()` and the highlighter, no engine | a bundler's `import` of `paidia/highlight` | parse | – | 48.9 kB | page |
| `items-api` | `paidia/items`: items checked and printed, no DOM | a bundler's `import` of `paidia/items` | parse | – | 7.7 kB | page |
| `highlight-sheet` | the colours of `highlight()`'s HTML | the page's `<link>` | parse | – | 5.7 kB | data |
| `loader` | `defineFrom()`: the elements from a CDN, every file checked by hash (D88) | the page's script | parse | – | 1.5 kB | kernel |
| `embed` | the one-script embed: the loader with the chunk table inside (D88), in `cdn/` | the page's script | parse | – | 4.8 kB | kernel |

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
| `below-fold` | two playgrounds three viewports below the top | 219.7 kB | nothing but `define` is fetched until a playground comes near (D110) |
| `upgrade` | one script with `data-upgrade`, blocks three viewports below the top | 220.9 kB, 19.0 kB before a playground is near | nothing but `define` and `upgrade` is fetched until a block comes near (D110) |
| `run` | `editor="none"`, code coloured by the build | 69.4 kB | no editor chunk, no highlighter chunk before a code item, and, for a package that prints text, no Solid or rich-pane chunk (D118); a package with a worker per role fetches only the `outputs` worker's files (D113) |
| `parts` | `run` and a `<paidia-control name="run">` beside the playground | 71.2 kB | the control's chunk is the one file more than `run` fetches (D118) |
| `readonly-none` | `editor="none"` and `<paidia-control name="edit">`, which clears `readonly` and raises the rung | 252.1 kB | no editor chunk before Edit; Edit loads it once; the code's box does not move (D106) |
| `basic` | `editor="basic"`, a language with a server | 238.2 kB | no session, completion, lint or `marked` chunk; the highlighter chunk loads; a package with a worker per role fetches no file only its `lsp` worker lists (D113, D114) |
| `full` | the default, a language with a server | 250.4 kB | – |
| `headless` | `createPlayground` and one run, bundled by Vite, in a page | 43.9 kB | – |
| `embed` | `editor="basic"` by `embed.js` from a second origin, inline frame, a host with no headers | 213.3 kB | – |
| `wrappers` | React, Preact, Vue, Svelte and Angular, rendered on a server and hydrated, on `full` | 337.8 kB | – |
