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
| `define` | the three elements as shells, `configure`, the style registry | the page's script | parse | – | 6.8 kB | kernel |
| `static-sheet` | the static view: the page's `<pre>` in the code's box, the toolbar's reserved row | the page's `<link>` | parse | – | 1.5 kB | data |
| `upgrade` | `upgrade()`: plain code blocks wrapped as playgrounds | `data-upgrade` on the script, `upgrade()` | parse | `define` | 63.5 kB | page |
| `playground` | the model, the engine, frames, the catalogue and highlighter, the Solid view of `<paidia-playground>` | `<paidia-playground>` | near | `define` | 129.7 kB | kernel |
| `output` | `<paidia-output>`'s view | `<paidia-output>` | near | `define` | 124.0 kB | page |
| `items` | `<paidia-items>`'s view | `<paidia-items>` | near | `define` | 121.1 kB | page |
| `editor` | CodeMirror, its keys and colours, the language-server client's editor parts, the session's editor parts | `<paidia-playground>` (every editable one) | edit | `playground` | 121.7 kB | page |
| `lsp` | the library client (`@codemirror/lsp-client`) on an engine's connection | a worker serving `lsp`, with `configure({ lsp })` unset or `client` | active | `editor` | 1.2 kB | page |
| `lsp-session` | the model's language-server session and its queries (D85) | `configure({ lsp: "session" })`, a query method (`hover`, `inlayHints`) | active | `playground` | 4.9 kB | page |
| `markdown` | `marked`: a server's Markdown as HTML | the library client's start (it renders Markdown synchronously), a Markdown answer to a query method | active | – | 10.9 kB | page |
| `sanitize` | the sanitiser of a server's HTML | a Markdown hover, completion or signature help | use | – | 0.7 kB | kernel |
| `editor-vim` | Vim's key bindings | `keymap="vim"`, the keymap control | use | `editor` | 36.8 kB | page |
| `launch-remote` | the launcher of a worker on the site's remote (D93) | `configure({ remotes })` and a worker with `remote` | active | `playground` | 1.6 kB | kernel |
| `dagre` | dagre: the layout of a graph item | a graph item without positions | item | – | 14.6 kB | page |
| `index` | `paidia/element`: the classes without defining them, `configure`, `upgrade()` | a bundler's `import` of `paidia/element` | parse | – | 14.9 kB | kernel |
| `highlight` | `paidia/highlight`: `highlight()` and the highlighter, no engine | a bundler's `import` of `paidia/highlight` | parse | – | 65.8 kB | page |
| `items-api` | `paidia/items`: items checked and printed, no DOM | a bundler's `import` of `paidia/items` | parse | – | 12.1 kB | page |
| `highlight-sheet` | the colours of `highlight()`'s HTML | the page's `<link>` | parse | – | 5.6 kB | data |
| `loader` | `defineFrom()`: the elements from a CDN, every file checked by hash (D88) | the page's script | parse | – | 1.4 kB | kernel |
| `embed` | the one-script embed: the loader with the chunk table inside (D88), in `cdn/` | the page's script | parse | – | 4.6 kB | kernel |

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
| `below-fold` | two playgrounds three viewports below the top | 270.1 kB | nothing but `define` is fetched until a playground comes near (D110) |
| `upgrade` | one script with `data-upgrade`, blocks three viewports below the top | 271.3 kB | nothing but `define` and `upgrade` is fetched until a block comes near (D110) |
| `run` | `editor="none"`, code coloured by the build | 270.1 kB | – |
| `basic` | `editor="basic"`, a language with a server | 270.1 kB | – |
| `full` | the default, a language with a server | 270.1 kB | – |
| `headless` | `createPlayground` and one run, bundled by Vite, in a page | 205.3 kB | – |
| `embed` | `editor="basic"` by `embed.js` from a second origin, inline frame, a host with no headers | 275.5 kB | – |
| `wrappers` | React, Preact, Vue, Svelte and Angular, rendered on a server and hydrated, on `full` | 357.5 kB | – |
