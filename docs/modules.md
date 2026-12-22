# Modules

What a page can download, module by module, generated from `packages/element/modules.ts`
(do not edit it by hand: `node packages/adapters/gen/write.ts --write`). A page downloads
a module only when something declares it, and only when its phase comes. Why and how:
[`docs/plan.md`](plan.md) D107, D108.

## Every module

What each weighs: [`sizes.md`](sizes.md).

| Module | Holds | Declared by | Loads | Needs | Entry | Reach |
|---|---|---|---|---|---|---|
| `define` | the four elements as shells, `configure`, the style registry | the page's script | parse | – | `packages/element/define.ts` | kernel |
| `static-sheet` | the static view: the page's `<pre>` in the code's box, its tokens' colours, the reserved place of the toolbar, the tabs and the pane | the page's `<link>` | parse | – | `packages/element/static.css` | data |
| `upgrade` | `upgrade()`: plain code blocks, and generators' blocks, wrapped as playgrounds; the observer | `data-upgrade` on the script, `upgrade()` | parse | `define` | `packages/element/upgrade.ts` | page |
| `controls` | `@paidia/core/controls`: what the toolbar's buttons show and do as data, `defineControl`, the indicator's words and hold (D116) | a view with controls (`<paidia-playground>`, `<paidia-output controls>`), a page's script that imports `controls.js` | near | – | `packages/element/controls.ts` | page |
| `snapshot` | what an output holds: the snapshot's and the items' validators | `<paidia-playground>`, `<paidia-output>`, `<paidia-items>`, a page's script that imports `items.js` | near | `define` | `packages/data/snapshot.ts` | page |
| `pane` | the pane's base: text and ANSI items, the item frame and its links, the status indicator; what `<paidia-output>` and `<paidia-items>` draw with and `playground` shares, so neither carries the kernel (D126) | `<paidia-playground>`, `<paidia-output>`, `<paidia-items>` | near | `define`, `controls` | `packages/view/pane.ts` | page |
| `playground` | the model, the engine, frames, the catalogue, the plain-DOM view of `<paidia-playground>` (toolbar, tabs, a pane with its text and ANSI items and its item frames, the live region) | `<paidia-playground>` | near | `define`, `controls`, `pane` | `packages/element/playground.ts` | kernel |
| `html` | the one HTML sink (D111, D134): a server's Markdown as safe nodes, and an inline frame's document; the `paidia` Trusted Types policy | a hover, completion or signature help in Markdown, a sandbox frame with no served document | use | `playground` | `packages/kernel/html.ts` | kernel |
| `diagnose` | why a sandbox frame never spoke: the frame document, fetched by the page, and the error that names the cause (D69, D134) | a sandbox frame that fails, `diagnoseSandbox()` | use | `define` | `packages/kernel/diagnose.ts` | kernel |
| `control` | `<paidia-control>`: one control drawn or wrapped, on `@paidia/core/controls` | `<paidia-control>` | near | `define`, `controls` | `packages/element/control.ts` | page |
| `output` | `<paidia-output>`'s view: the pane on its own, its toolbar with `controls` | `<paidia-output>` | near | `define`, `controls`, `pane` | `packages/element/output.ts` | page |
| `item-host` | what an item view is given (its catalogue, language, translator, linker, actions) and the table of item views: a row per kind the framework draws, with the loader of its chunk (D140) | an item of a kind the base pane does not draw | item | `playground` | `packages/view/items/host.ts` | page |
| `view-code` | the view of a code item: highlighted spans, its mappings linked to the document | a code item | item | `pane`, `highlighter` | `packages/view/items/view-code.ts` | page |
| `view-rare` | the rare item views, one chunk (D157): a table; a tree, its nodes linked to the document; test verdicts | a table item, a tree item, a verdicts item | item | `playground` | `packages/view/items/rare.ts` | page |
| `view-tags` | tags on an item's text (D95): the view of a text item with tags, the tags of goals and code, their detail through `inspect`, the keys between them | a text item with tags, a goals item, a code item with tags | item | `pane` | `packages/view/items/view-tags.ts` | kernel |
| `view-goals` | the view of a goals item (D95): hypotheses over a rule and the conclusion of each goal | a goals item | item | `pane`, `view-tags` | `packages/view/items/view-goals.ts` | page |
| `view-diagnostics` | the view of a diagnostics item, each linked to the document | a diagnostics item | item | `playground` | `packages/view/items/view-diagnostics.ts` | page |
| `view-graph` | the view of a graph item: the layout, the drawing, the download button | a graph item | item | `playground` | `packages/view/items/view-graph.ts` | page |
| `view-svg` | the view of an SVG item: an `<img>` from a `blob:` URL, themed | an SVG item | item | `playground` | `packages/view/items/view-svg.ts` | page |
| `view-image` | the view of an image of pixels (D168): an `<img>` from a `blob:` URL, or its `alt` as text if it does not decode or has too many pixels | a PNG, JPEG or WebP item | item | `playground` | `packages/view/items/view-image.ts` | page |
| `view-frame` | the view of an item drawn by its renderer: the frame's host, `text/html`'s built-in renderer | `text/html`, a kind with a granted renderer, a kind with no view | item | `playground` | `packages/view/items/view-frame.ts` | kernel |
| `site-view` | the views the site wrote (D124): the registry, the gate (schema, frozen copy, foreign items refused), the host in the element's light DOM, the narrow context, the guard around the view's calls | an item of a kind the framework does not draw, on a page that called `defineItemView` | item | `item-host` | `packages/view/items/site.ts` | page |
| `remote-notice` | a region: the consent question for the site's remote, at the start of the pane of the run that asked (D93, D140) | a held-back press of Run (D93), only the language server on a remote (D125) | use | `playground` | `packages/view/remote-notice.ts` | page |
| `pane-toolbar` | the toolbar of `<paidia-output controls>`: title, indicator, Run, Refresh, Stop | `controls` on `<paidia-output>` | use | `pane` | `packages/view/pane-toolbar.ts` | page |
| `items` | `<paidia-items>`'s view: checked items, drawn as a pane draws them | `<paidia-items>` | near | `define`, `pane` | `packages/element/items.ts` | page |
| `highlighter` | the highlighter (D112): Shiki's tokenizer primitives and JavaScript regex scanner, over a package's grammar, with its compiled patterns when it has them (D121) | the editor, uncoloured static code in a mounted view (`tokens()`), a code item, `@paidia/core/highlight` | mount | `pane` | `packages/core/highlight.ts` | page |
| `catalogue-check` | the English catalogue's checks of a translator's file (D103, D130): `checkCatalogue`, the placeholders and plural families of every key | a page in a language other than English: the file the loader fetched is checked | use | `playground` | `packages/kernel/catalogue-check.ts` | page |
| `highlight-translate` | the translator (D121): Oniguruma patterns to JavaScript expressions, `oniguruma-to-es` | a package whose manifest lists no usable compiled grammar, `new Highlighter(grammars)` from `@paidia/core/highlight`, given no `compiled` or `translate` | mount | `highlighter` | `packages/core/highlight-translate-lazy.ts` | page |
| `editor-keys` | a control's key in the editor (D116, D138): a key press read as CodeMirror reads one, and the control of that key pressed with it | an editor the playground makes, on the `plain`, `basic` and `full` rungs | edit | `playground`, `controls` | `packages/core/editor/keys.ts` | page |
| `editor-plain` | the browser's own text field as the editor (D120): a control's key, Tab, read-only in place, the size of the static code | `editor="plain"` on `<paidia-playground>` | edit | `playground` | `packages/core/editor/plain.ts` | page |
| `editor-lines` | the lines a feature's `lines` part marks, numbers and hides on the `plain` field and the static code (D152) | a site's feature with a `lines` part, on the `plain` and `none` rungs | mount | `playground` | `packages/core/editor/lines.ts` | page |
| `editor-basic` | CodeMirror: history, keys, brackets, line numbers, the folded hidden parts, colours; read-only in place | `editor="basic"` or `"full"` (the default) on `<paidia-playground>` | edit | `playground`, `highlighter` | `packages/core/editor.ts` | page |
| `editor-lsp` | the editor as a client of the session: diagnostics, completion, hover, signature help, inlay hints, semantic tokens, document highlights, folding by the server's ranges, keys for format, definition, rename, references and code actions | `editor="full"` and a worker serving `lsp`, minus what `disable` names | active | `lsp-editor` | `packages/core/editor-lsp.ts` | page |
| `lsp-editor` | the `lsp` feature's part of the editor (D138): the session's extensions in each editor on the `full` rung, the diagnostics it shows, and the toolbar's Rename and Actions run there | `editor="full"` and a worker serving `lsp`, once the session is open | active | `lsp`, `editor-basic` | `packages/core/features/lsp.editor.ts` | page |
| `editor-capable` | what only some servers offer (D94, D130): document highlights, and folding by the server's ranges | `editor="full"` and a server that offers `documentHighlight` or `foldingRange` | active | `editor-lsp` | `packages/core/editor/capable.ts` | page |
| `editor-refactor` | what the editor asks the reader before a request goes to the server (D94): the new name of a rename, the references and the code actions as lists at the cursor | F2, Shift+F12 or Ctrl+. in an editor whose server offers it, the `rename` and `actions` controls | use | `editor-lsp` | `packages/core/editor/refactor.ts` | page |
| `degradations` | the `degradations` feature (D94): the features the package's first variant declares that the variant that runs here lacks | a playground on a fallback variant that lacks a feature the first declares (the feature says which) | active | `playground` | `packages/core/features/degradations.ts` | page |
| `lsp` | the `lsp` feature (D117): the model's language-server session and its queries (D85) | `editor="full"` and a worker serving `lsp`, a query method (`hover`, `inlayHints`) | active | `playground` | `packages/core/features/lsp.ts` | page |
| `site-features` | the site's own features (D124): what each one's `load()` gives, checked | `configure({ features })`, on a playground whose `when()` says yes | active | `playground` | `packages/core/site-features.ts` | page |
| `editor-extensions` | the site's CodeMirror extensions (D124): their sources resolved and merged | `configure({ editorExtensions })` or the property, with CodeMirror | active | `editor-basic` | `packages/core/editor-extensions.ts` | page |
| `marks` | the `marks` feature (D117): ranges a site marks or links, and the pointer's | `feature("marks")`, an item with ranges, a playground with `markers` or `bands` (D90) | active | `playground` | `packages/core/features/marks.ts` | page |
| `bands` | the bands on the parts of an output (D90): which band a part maps to | `bands` on `<paidia-playground>`, with an output part that maps to a source range | use | `playground` | `packages/view/bands.ts` | page |
| `marks-sheet` | the look of bands and of the compare pane (D90): `marks.css` | the first band drawn on an output part, `<paidia-output compare>` | use | `playground` | `packages/view/marks-sheet.ts` | page |
| `diff-host` | the `diff` attribute (D90): the after text and the marks that come from the signs | `diff` on `<paidia-playground>` | near | `playground` | `packages/element/diff-host.ts` | page |
| `marks-editor` | the `marks` feature's part of the editor (D138): the marked and linked ranges, the pointer's position, and the drawing of the page's marks | the `marks` feature, with an editor above `plain` | edit | `marks`, `editor-basic` | `packages/core/features/marks.editor.ts` | page |
| `notes` | the `notes` feature (D96): the notes a build answered, kept where the reader's edits move them, the text after the code and the files beside it in the document, the hover asked again | a playground with `notes` (the attribute, or a fence's flag where the build allows it) | near | `playground` | `packages/core/features/notes.ts` | page |
| `notes-editor` | the `notes` feature's part of the editor (D96): boxes after their lines, highlights, hidden spans the cursor steps over, the gutter's numbers past them, the files folded above the code | the `notes` feature, with an editor above `plain` | edit | `notes`, `editor-basic` | `packages/core/features/notes.editor.ts` | page |
| `notes-lines` | the `notes` feature's part on the `plain` field and the static code (D96): boxes, highlights, hidden spans | the `notes` feature, on the `plain` and `none` rungs | mount | `notes`, `editor-lines` | `packages/core/features/notes.lines.ts` | page |
| `files-region` | a region: the files beside the code above it on the `plain` and `none` rungs, a button per file that shows its text, and their look (D140, D164) | the `notes` feature with files, on the `plain` and `none` rungs | mount | `playground`, `notes` | `packages/view/files-region.ts` | page |
| `editor-markers` | the editor's marks (D90): line and word marks, labels, deleted lines, band colours and the gutter column, mapped through edits | a playground with `markers`, `bands` or a `diff` fence, in an editor above `plain` | edit | `marks-editor` | `packages/core/editor/markers.ts` | page |
| `diff` | the `diff` feature (D90): the line diff of two outputs and the pinned result a compare reads | `feature("diff")`, a `<paidia-output compare>`, the Pin control | use | `playground` | `packages/core/features/diff.ts` | page |
| `compare` | the view of a compare (D90): two outputs' text, the changes drawn, unified or split | `<paidia-output compare>` | use | `playground`, `diff` | `packages/view/compare.ts` | page |
| `follow` | the `follow` feature (D95): an output that follows the cursor produced again where it rests, or at the step position | a package with an output that declares `follow: "cursor"`, once its connection is made | near | `playground` | `packages/core/features/follow.ts` | page |
| `follow-editor` | the `follow` feature's part of the editor (D95): each move of the cursor told to it | the `follow` feature, once an output that follows the cursor ran, with an editor above `plain` | active | `follow`, `editor-basic` | `packages/core/features/follow.editor.ts` | page |
| `cells` | the `cells` feature (D92, D117): the cells a playground builds on | a playground with a `depends-on` (one with only an `id` is found without it) | near | `playground` | `packages/core/features/cells.ts` | page |
| `remote` | the `remote` feature (D93, D117): the reader's agreement to send code to the site's remote | a playground that names a remote, or whose package has a worker on one | near | `playground` | `packages/core/features/remote.ts` | page |
| `autorun` | the `autorun` feature (D123): the playground's side of a run by itself, the facts the switch weighs | a playground the page marked `autorun`: the attribute, a fence option, `data-pg-autorun`, or `configure({ defaults: { autorun: true } })` | near | `playground` | `packages/core/features/autorun.ts` | page |
| `input` | the `input` feature (D91): the values of an output's stdin, argv and option fields, handed to every run and kept with the code | a playground with `inputs` and an output that `takes` input or declares `options`, once its package is loaded | near | `playground` | `packages/core/features/input.ts` | page |
| `argv` | the page's own `argv` as the arguments of a run (D91) | a playground with `argv` and no `inputs` | near | `playground` | `packages/core/features/argv.ts` | page |
| `input-live` | the `input-live` feature (D97): a running program's request for a line, `snapshot.asking`, `playground-ask`, `answer()` | a package whose workers declare the feature `input`, in a variant or for the remote, once its connection is made | near | `playground` | `packages/core/features/input-live.ts` | page |
| `steps` | the `steps` feature (D95): stepping, what the worker still checks, the lines in view, a tag's detail; `snapshot.checked`, `snapshot.checking` | a package whose workers declare `steps`, `checking` or `inspect`, in a variant or for the remote, once its connection is made | near | `playground` | `packages/core/features/steps.ts` | page |
| `stepper` | the `steps` feature's part of the editor (D95): the checked code, the checked and checking bars in a gutter of no width, Escape to leave, the lines in view | the `steps` feature, with an editor above `plain` | edit | `steps`, `editor-basic`, `stepper-lines` | `packages/core/editor/stepper.ts` | page |
| `stepper-lines` | the `steps` feature's `lines` part (the checked lines on the `plain` field and the static code) and the stepper's sheet | the `steps` feature, on every rung | mount | `steps` | `packages/core/editor/stepper-lines.ts` | page |
| `input-line` | a region: the line below the output a running program waits on, its End of input button and its layout (D97, D140) | a program that asks the reader for a line, unless a listener of `playground-ask` cancelled it | use | `playground`, `input-live` | `packages/view/input-line.ts` | page |
| `input-fields` | a region: the fields of an output that asks for input up front (a text area, a line, radio groups) and their layout (D140) | a playground with `inputs`, once its selected output declares input | mount | `playground`, `input` | `packages/view/input-fields.ts` | page |
| `control-copy` | the Copy control (D91, D143): the code, or an output's text (`itemsToText`), on the clipboard | `copy` in a toolbar, `<paidia-control name="copy">`, `command="--copy"`, `<paidia-control name="copy" output="…">`: the output's text | use | `playground` | `packages/core/controls/copy.ts` | page |
| `control-download` | the Download control (D91): the project as a store-only ZIP (`zip.ts`, CRC-32) | `download` in a toolbar, `<paidia-control name="download">`, `command="--download"` | use | `playground` | `packages/core/controls/download.ts` | page |
| `control-pin` | the Pin control (D90, D130): the result an output has now, to compare later ones with | `diff` in a toolbar, `<paidia-control name="diff">` | use | `playground` | `packages/core/controls/pin.ts` | page |
| `control-server` | the Format, Rename and Code actions controls (D94, D130): shown by what the server offers | `format`, `rename` or `code-actions` in a toolbar, `<paidia-control name="format">`, `command="--format"` | use | `playground` | `packages/core/controls/server.ts` | page |
| `control-session` | the Reset session and Run all again controls (D98, D130) | the session chip, `reset-session` or `rerun-session` in a toolbar, `<paidia-control name="reset-session">`, `command="--reset-session"` or `command="--rerun-session"` | use | `playground` | `packages/core/controls/session-reset.ts` | page |
| `control-steps` | the Step back, Step and Step to cursor controls (D95, D130) | `step-back`, `step` or `step-to` in a toolbar, `<paidia-control name="step">`, `command="--step"`, or their keys (Alt+P, Alt+N, Alt+Enter) in an editor | use | `playground` | `packages/core/controls/stepping.ts` | page |
| `examples` | the `examples` feature (D117): the package's example programs | the examples menu, `feature("examples")` | active | `playground` | `packages/core/features/examples.ts` | page |
| `storage-codec` | the stored program's format, the storage adapters and the share link's codec (D105) | the `storage` or `share` feature | active | `playground` | `packages/core/storage.ts` | page |
| `stored` | the `storage` feature (D117): the reader's edits kept in the page's storage | a playground that names a `storage` and a `storageKey` | active | `playground`, `storage-codec` | `packages/core/features/stored.ts` | page |
| `share` | the `share` feature (D117): a program in the page's URL | a playground with `share` | active | `playground`, `storage-codec` | `packages/core/features/share.ts` | page |
| `session` | the `session` feature (D98): playgrounds of one session share the worker's environment, in the order they run | a playground with `session` | near | `playground` | `packages/core/features/session.ts` | page |
| `session-chip` | a region: the session chip at the end of the toolbar, its runs, Reset session, why it ended (D98, D140) | a playground with `session`, once its feature is in | use | `playground` | `packages/view/session-chip.ts` | page |
| `markdown` | `marked`: a server's Markdown as HTML | a Markdown answer to a hover, completion or `inspect`, unless `configure({ sandbox: { markup: "text" } })` | use | – | `marked` | page |
| `editor-vim` | Vim's key bindings | `keymap="vim"`, the keymap control | use | `editor-basic` | `@replit/codemirror-vim` | page |
| `engine` | the engine (D141): its files, workers, runs and restarts, the peer, the router, and the sandbox frame's launch | when a playground first starts (Run, Activate, the editor's server, `autorun`), the pointer or the focus on a control that starts the workers | active | `playground` | `packages/kernel/engine/start.ts` | kernel |
| `launch-remote` | the launcher of a worker on the site's remote (D93) | `configure({ remotes })` and a worker with `remote` | active | `engine` | `packages/kernel/launch-remote.ts` | kernel |
| `sandbox-network` | the `network` switch's page side (D119): the frame documents made for the site's list, and the policy each must report | `configure({ sandbox: { network } })`, built by `paidia site --network` | active | `playground` | `packages/sandbox/network/page.ts` | kernel |
| `sandbox-renderers` | the `renderers` switch's page side (D119): which site packages' own renderers the catalogue hands out | `configure({ sandbox: { renderers } })`, built by `paidia site --renderers` | active | `playground` | `packages/sandbox/renderers/page.ts` | kernel |
| `sandbox-markup` | the `markup` switch's page side (D122): a server's Markdown shown as the text it is, in place of `marked` | a Markdown answer, when `configure({ sandbox: { markup: "text" } })` | use | – | `packages/sandbox/markup/page.ts` | kernel |
| `sandbox-autorun` | the `autorun` switch's page side (D123): when a marked playground runs by itself, one at a time, and the kernel's admission for it | a playground the page marked `autorun`, unless `configure({ sandbox: { autorun: "off" } })` | near | `playground` | `packages/sandbox/autorun/page.ts` | kernel |
| `sandbox-threads` | the `threads` switch's page side (D160): a frame whose workers share memory, opened for a variant that needs threads, and the check that they do | a package with a variant that needs threads, unless `configure({ sandbox: { threads: "off" } })` | active | `playground` | `packages/sandbox/threads/page.ts` | kernel |
| `dagre` | dagre: the layout of a graph item | a graph item without positions | item | – | `@dagrejs/dagre` | page |
| `index` | `@paidia/core/element`: the classes without defining them, `configure`, `upgrade()` | a page's script that imports `index.js` | parse | – | `packages/element/index.ts` | kernel |
| `highlight` | `highlight()` and `highlightRanges()` for a page (`highlight.js`): no engine, no translator | a page's import of the element's `highlight.js` | parse | – | `packages/element/highlight.ts` | page |
| `highlight-build` | `@paidia/core/highlight`, for a build or a bundler: the same, and the `Highlighter` that colours code at build time, translating a grammar's patterns itself (D121) | a page's script that imports `highlight-build.js` | parse | – | `packages/element/highlight-build.ts` | page |
| `items-api` | `@paidia/core/items`: items checked and printed, no DOM | a page's script that imports `items.js` | parse | `define` | `packages/element/items-api.ts` | page |
| `highlight-sheet` | the colours of `highlight()`'s HTML | the page's `<link>` | parse | – | `packages/view/playground.css` | data |
| `loader` | `defineFrom()`: the elements from a CDN, every file checked by hash (D88), its script elements typed by the `paidia-loader` Trusted Types policy (D122) | the page's script | parse | – | `packages/element/loader.ts` | kernel |
| `embed` | the one-script embed: the loader with the chunk table inside (D88), in `cdn/` | the page's script | parse | – | `packages/element/embed.ts` | kernel |
| `embed-frame` | the framed embed's client: a frame of a built directory's `embed/` page and its calls (D101), in `cdn/` | the framing page's script | parse | – | `packages/element/embed-frame.ts` | page |
| `embed-page` | the framed embed's page script: a playground from the URL's fragment, its parent's calls (D101), in `cdn/` | `embed/index.html` of a built directory | parse | – | `packages/element/embed-page.ts` | page |

**Loads:** `parse` with the page's script; `near` when its element comes within one
viewport of the visible area; `mount` when the view draws; `edit` when the editor is
made; `active` on Run or Activate; `item` with the first item of its kind; `use` on
the first call or press that needs it.

**Entry:** the source that loads the rest of the module, or the npm package it is.

**Reach:** `kernel` touches frames, ports, settings or markup; `page` the public model
only; `data` is a sheet.

## Tested configurations

Each runs in Chromium, Firefox and WebKit (`tests/configurations.spec.ts`,
`checks.configurations-<browser>`): it works, the files it fetches in each phase equal
`tests/golden/configurations/<name>.json`, and the code's box does not move. The bytes of
its script: [`sizes.md`](sizes.md).

| Configuration | Page | Also asserts |
|---|---|---|
| `static` | a playground's `<pre>` and `static.css`, no script | no script is requested |
| `below-fold` | two playgrounds three viewports below the top | nothing but `define` is fetched until a playground comes near (D110) |
| `upgrade` | one script with `data-upgrade`, blocks three viewports below the top | nothing but `define` and `upgrade` is fetched until a block comes near (D110) |
| `run` | `editor="none"`, code coloured by the build | no editor chunk, no highlighter chunk before a code item, and, for a package that prints text, no item view, notice or toolbar chunk (D118, D126); a package with a worker per role fetches only the `outputs` worker's files (D113) |
| `parts` | `run` and a `<paidia-control name="run">` beside the playground | the control's chunk is the one file more than `run` fetches (D118) |
| `readonly-none` | `editor="none"` and `<paidia-control name="edit">`, which clears `readonly` and raises the rung | no editor chunk before Edit; Edit loads it once; the code's box does not move (D106) |
| `plain` | `editor="plain"`, code coloured by the build | the field's chunk, no CodeMirror chunk and no highlighter chunk; the code's box does not move (D120) |
| `basic` | `editor="basic"`, a language with a server | no session, completion, lint or `marked` chunk; the highlighter chunk loads and, for a compiled grammar, the translator chunk does not (D121); a package with a worker per role fetches no file only its `lsp` worker lists (D113, D114) |
| `full` | the default, a language with a server | – |
| `headless` | `createModel` and one run, bundled by Vite, in a page | – |
| `embed` | `editor="basic"` by `embed.js` from a second origin, inline frame, a host with no headers | – |
| `wrappers` | React, Preact, Vue, Svelte, Solid and Angular, rendered on a server and hydrated, on `full`; its size is paidia's bytes (the element's files and the wrapper's module), not the framework's or the page's | – |
