# Elements

The reference of the three custom elements, generated from `packages/element/api.ts` (do not
edit it by hand: `node packages/adapters/gen/write.ts --write`). `paidia/element/define` defines
them under these names; `paidia/element` exports the classes alone. How to use them is in
the README; the look, with every custom property and how to add a stylesheet, is in
[styling.md](styling.md); what the sandbox holds, and that the site's `run()` of a link's
program waits for the reader, is in [sandbox.md](sandbox.md). A member that is not listed here is not
part of the API.

The same description prints the wrappers (`paidia/react`, `/preact`, `/vue`, `/svelte`), the JSX and
template types of the bare elements (`/types/solid`, `/types/vue`, `/types/svelte`) and the editors'
data (`custom-elements.json`, `html-custom-data.json`, `web-types.json`). In the React and Preact
wrappers an attribute is a camelCase prop (`storageKey`, `readOnly`, `htmlFor`), `code`, `setup`,
`prelude`, `tests` and `examples` are children of the element, and an event `playground-x` is the prop
`onX` (`playground-change` is `onCodeChange(code, detail)`). The Vue and Svelte wrappers keep the
attributes' names, camelCased (`readonly`, `storageKey`, `for`): a Vue event is `@x` (`@code-change`,
`v-model:code`) and a Svelte one the prop `onx` (`oncodechange`, `bind:code`). Angular has no wrapper: it binds
the bare element's properties and events, and `paidia/angular` reads the model as signals. The
README's "Frameworks" section has the rest.

`upgrade(selector?, options?)` (from `paidia/element`; or `data-upgrade="<selector>"` on the
script that loads `define.js`) wraps plain `<pre><code class="language-x">` blocks, the default
selector, in a `<paidia-playground>`. A block gives the element its text, its `language-x` class
and these `data-pg-*` attributes only: `id`, `depends-on`, `markers` (lines and plain text; a
`/regex/` is dropped), `argv`, `title`, `label`, `tabs`. It never gives `src`, `integrity`,
`remote`, `base`, `scope`, `storage`, `storage-key`, `share` or `load`, and only a language the
base's index lists is upgraded. This wrap is the only change an element makes to the page's nodes.

An element loads its code when it comes within one viewport of the visible area, or when its
`load` attribute says (`idle`, `click`, `eager`); a page below the fold downloads only
`define.js` until the reader scrolls near. Every element answers before its code has loaded:
attributes and their properties work at once, `queued` methods (`mark`, `seed`, `stop`, …)
run when the implementation arrives, and the others return a promise that waits for it; either
loads the code at once.

## `<paidia-playground>`

An editor for one language with a toolbar and its outputs. The code is a `<pre><code>` child (the static view: text a reader and a crawler have with scripts off, which `static.css` draws in the editor's box and the element never changes), the `<pre>` before it with `attach`, a `<template data-code>` or plain text; a `class="language-x"` on the `<code>` names the language. Its other children are templates for `setup`, `prelude`, `tests` and `example`s (`<template data-setup>`, …). It makes a model (`playground`) that the other two elements can show.

### Attributes

| Attribute | Meaning |
|---|---|
| `language` : `string` | The language package: a name from the package index, or an alias. |
| `base` : `string` | Where the packages are served from; the default is beside the built element. |
| `scope` : `string` | Playgrounds share one engine (one loaded runtime and language server) only when their language, base and scope are equal; with no scope, all of a language's playgrounds on the page share it. A scope shares no definitions: every run is a fresh program that sees neither another run nor another playground's code. Give playgrounds whose authors do not trust each other different scopes (docs/plan.md D63). |
| `remote` : `string` | Where the code runs beside the browser: `off`, or the name of a remote the site set in `configure({ remotes })` (a playground with no `remote` uses the site's `default` one, if it has one). Only a name: a URL, or a name the site does not have, is the error `remote-unknown`. The code goes to the remote only after the reader agrees, in a notice that names its host, unless the site set `sandbox.consent` to `"site"` (docs/plan.md D93). |
| `chrome` : `string` | `none` is the editor alone, with no toolbar, tabs or outputs. |
| `tabs` : `string` | The outputs the tabs show: ids separated by spaces, `all` (default) or `none`. |
| `live` : `string` | Which outputs follow the code: `shown` (default), `all`, `none`, or ids. |
| `toolbar` : `string` | The toolbar's items, from `run stop reset examples keymap`, separated by spaces. |
| `readonly` : `boolean` | The reader cannot edit. Live: the editor keeps its selection, scroll position and undo history. |
| `editor` : `string` | How much editor there is: `none` keeps the page's `<pre>` and downloads no editor (read-only is implied), `basic` is CodeMirror alone, `full` (the default) adds the language server's diagnostics, hover, completion and the rest, as a chunk of its own. Live: raising it loads what it needs then, lowering it keeps the text (docs/plan.md D114). |
| `keymap` : `string` | `vim` for Vim's key bindings; otherwise the default. |
| `start` : `string` | `edit` or `focus` starts the language server on the reader's first edit or focus, not only on Run. |
| `label` : `string` | The accessible name of the editor. |
| `depends-on` : `string` | The `id`s of the playgrounds, in the same root and the same language, whose code comes before this one's: ids separated by spaces. A cell's document is its dependencies' documents (each with its own setup and prelude, and what it depends on, in order, each once), then its own setup, prelude and code. Running this playground runs them all in the one document; the editor shows them folded and read-only with the prelude, the toolbar links to them, and a change in one marks this one's outputs stale. A cycle, another language or an id with no playground fails a run with `dependency-cycle`, `dependency-language` or `dependency-missing` (docs/plan.md D92). |
| `disable` : `string` | Editor features to turn off, separated by spaces: `semantic-tokens`, `signature-help`, `inlay-hints`, `completion`, `hover`. |
| `share` : `string` | A name under which `#<name>=…` in the address pre-fills this playground. |
| `storage` : `string` | Where edits are kept: `none` (default), `local`, `session`, `indexeddb`. |
| `storage-key` : `string` | The key edits are kept under; by default the page and the share name. |
| `run-timeout` : `number` | Milliseconds before a run is stopped. |
| `precompute` : `boolean` | Outputs computed at build time are in a `<template data-outputs>`. |
| `attach` : `boolean` | The code is the `<pre>` just before this element, which has no children. The `<pre>` stays in the page, shown until the editor mounts, then hidden. |
| `unstyled` : `boolean` | Leaves out the default look of this element and its editor; what function needs stays (docs/styling.md). |
| `load` : `string` | When the element loads its code (docs/plan.md D110): `visible` (the default) when it comes within one viewport of the visible area, `idle` when the browser is idle, `click` on the first pointer, focus or key in it, `eager` at once. Until then the page's own markup shows. A method, setting a property it owns, or an element that needs it (a view of it, a cell built on it) loads it at once. |

### Properties

| Property | Meaning |
|---|---|
| `code` : `string` | The program. |
| `setup` : `string` | Code run before the program, not shown. |
| `prelude` : `string` | Code shown before the program. |
| `tests` : `string` | Checks run with the program. |
| `examples` : `Example[]` | The page's own examples; the package's are `packageExamples()`. |
| `live` : `Live` | As the attribute. |
| `storage` : `StorageOption` | As the attribute. |
| `messages` : `MessageOverrides \| undefined` | Texts for this element only, over the page's catalogues: a partial `Messages` (`{ run: "Go" }`). The language is the element's own `lang`, else an ancestor's across shadow roots, else `<html lang>`, else English (docs/styling.md, strings). |
| `playground` : `Playground \| undefined` | The model; undefined until the element has made it. |
| `state` : `PlaygroundState` | `engine`, `server`, `editor`: `loading` before the chunk. |
| `outputs` : `OutputInfo[]` | The package's outputs. |
| `diagnostics` : `Diagnostic[]` | The language server's current diagnostics. |
| `selection` : `Range \| undefined` | The editor's selection. |
| `marked` : `Range[]` | Ranges marked with `mark()`. |
| `linked` : `Range[]` | Ranges linked to a hovered item. |
| `ready` : `Promise<void>` | Settles when the model is made and its stored code loaded. |
| `language` : `string` | As the attribute. |
| `base` : `string` | As the `base` attribute. |
| `scope` : `string` | As the `scope` attribute. |
| `remote` : `string` | As the `remote` attribute. |
| `chrome` : `string` | As the `chrome` attribute. |
| `tabs` : `string` | As the `tabs` attribute. |
| `toolbar` : `string` | As the `toolbar` attribute. |
| `keymap` : `string` | As the `keymap` attribute. |
| `start` : `string` | As the `start` attribute. |
| `label` : `string` | As the `label` attribute. |
| `dependsOn` : `string` | As the `depends-on` attribute. |
| `disable` : `string` | As the `disable` attribute. |
| `share` : `string` | As the `share` attribute. |
| `precompute` : `boolean` | As the `precompute` attribute. |
| `readOnly` : `boolean` | As the `readonly` attribute. |
| `editor` : `string` | As the `editor` attribute. |
| `storageKey` : `string` | As the `storage-key` attribute. |
| `runTimeout` : `number` | As the `run-timeout` attribute. |
| `unstyled` : `boolean` | As the `unstyled` attribute. |
| `attach` : `boolean` | As the `attach` attribute. |
| `load` : `string` | As the `load` attribute. |

### Methods

| Method | Meaning |
|---|---|
| `run` : `(output?: string \| string[], options?: RunOptions) => Promise<RunInfo>` | Runs, and resolves with the run's result. |
| `act` : `(output: string, item: number, action: string) => Promise<void>` | An item's action (a proof step, for example). |
| `activate` : `() => Promise<void>` | Starts the engine and the editor now. |
| `insertText` : `(text: string) => Promise<boolean>` | Inserts at the cursor. |
| `hover` : `(offset: number) => Promise<Hover \| null>` | The language server's hover. |
| `inlayHints` : `(range?: RangeInput) => Promise<InlayHint[]>` | The language server's inlay hints. |
| `reset` : `() => Promise<void>` | Restores the original code. |
| `shareLink` : `() => Promise<string>` | An address that pre-fills the playground with the code. |
| `flush` : `() => Promise<void>` | Writes the code to storage now. |
| `clearStored` : `() => Promise<void>` | Forgets the stored code. |
| `openKey` : `(key: string) => Promise<void>` | Switches to the code stored under another key. |
| `packageExamples` : `() => Promise<Example[]>` | The package's examples. |
| `mark` : `(ranges: RangeInput[]) => void` | Marks ranges of the code. |
| `link` : `(ranges: RangeInput[]) => void` | Links ranges as an item does. |
| `seed` : `(snapshot: RunSnapshot) => void` | Shows an output from outside: one a build computed. |
| `stop` : `() => void` | Stops a run. |
| `cancel` : `() => void` | Cancels pending work. |
| `applyChanges` : `(changes: Change[]) => void` | Applies remote changes to the code. |
| `focus` : `(options?: FocusOptions) => void` | Focuses the editor. |
| `output` : `(id: string) => RunInfo` | An output's last result: idle until it ran. |
| `isLive` : `(id: string) => boolean` | Whether the output follows the code. |
| `isStale` : `(id: string) => boolean` | Whether the output shows an earlier version of the code. |
| `tokens` : `() => Token[]` | The grammar's tokens of the code: empty until the highlighter has loaded; the first call starts it and `playground-state` listeners hear when it is there. |
| `progressOf` : `(id: string) => Progress` | An output's progress. |

### Events

| Event | Meaning |
|---|---|
| `playground-change` : `{ changes, code, by }` | The code changed; `by` is who changed it. |
| `playground-state` : `PlaygroundState` | The engine, server or editor changed state. |
| `playground-items` : `ItemsDetail` | An output's items changed. |
| `playground-diagnostics` : `Diagnostic[]` | The diagnostics changed. |
| `playground-link` : `{ ranges }` | Ranges were linked or unlinked. |

### States (`:state()`)

| State | Meaning |
|---|---|
| `static` | The page's own `<pre>` is the view: the element has not mounted its toolbar and editor. |
| `mounted` | The toolbar and the editor are drawn; the page's `<pre>` is hidden. |
| `loading` | The package is loading. |
| `failed` | The package or the engine failed. |
| `idle` | The package is loaded; the engine has not started. |
| `activating` | The engine is loading or starting. |
| `ready` | The engine is ready. |
| `restarting` | The engine is restarting. |
| `running` | A run is in progress. |
| `busy` | The status indicator is showing activity: a download, a start or a run that has lasted past its short delay (a quick one never sets it). |
| `problem` | The status indicator shows a failure: the package, the engine or the language server failed, or a run failed or timed out. |
| `stale` | An output shows an earlier version of the code. |
| `server-starting` | The language server is starting. |
| `server-ready` | The language server is ready. |
| `fallback` | A fallback variant of the package runs. |
| `edited` | The code differs from the original. |

### Parts (`::part()`)

| Part | Is |
|---|---|
| `root` | The outer container: restyle or re-lay it out here (`display: grid` puts the editor and the output side by side). |
| `toolbar` | The toolbar. |
| `language` | The language's name in the toolbar. |
| `indicator` | The status indicator beside Run: a box that is always there and never changes the toolbar's size. Empty when idle. Its name and tooltip are the status words. |
| `indicator-track` | The indicator's ring behind the arc. |
| `indicator-arc` | The indicator's arc: the fraction downloaded, or a turning quarter. |
| `indicator-cross` | The indicator's mark for a failure. |
| `run` | The Run button. |
| `run-label` | Run's label (`Run`, or `Activate`). |
| `run-size` | What follows Run's label before the first press: the download's size. |
| `stop` | The Stop button, while a run is in progress. |
| `stop-label` | Stop's label. |
| `reset` | The Reset button. |
| `reset-label` | Reset's label. |
| `examples` | The examples menu. |
| `keymap` | The Vim keys checkbox and its label. |
| `note` | A note in the toolbar (`JavaScript fallback`). |
| `status` | A line below the code: why the package, the engine or the language server failed. Everything else is the indicator's. |
| `editor` | The box that holds the editor, or the static code before the editor loads. |
| `editor-view` | CodeMirror's own box, inside the editor: the editor's background and border. |
| `editor-scroller` | The editor's scrolling area, gutters and lines. |
| `editor-content` | The editor's lines. |
| `editor-gutters` | The editor's gutters. |
| `editor-line-numbers` | The line numbers' column. |
| `editor-tooltip` | A tooltip: hover, diagnostics, completion. |
| `prelude-toggle` | The button that folds the prelude and the code of the cells this one builds on. |
| `uses` | The toolbar's "Uses" label that links to the cells this one builds on (`depends-on`). |
| `uses-link` | One of those links. |
| `tabs` | The row of tabs. |
| `tab` | One tab. |
| `output` | The selected output. |
| `placeholder` | The text in an output that has not run. |
| `item` | One item's container. |
| `item-text` | A plain text item. |
| `item-ansi` | Text with terminal colours. |
| `item-code` | A highlighted code item. |
| `item-tree` | A tree. |
| `item-table` | A table. |
| `item-diagnostics` | A list of diagnostics. |
| `item-verdicts` | A list of verdicts. |
| `item-graph` | A graph, drawn as SVG. |
| `item-svg` | An SVG image. |
| `item-custom` | An item the language's renderer draws. |
| `actions` | The row of an item's action buttons. |
| `action` | An item's action button. |
| `graph-save` | A graph's download button. |

### Slots (`slot="…"`)

| Slot | Takes |
|---|---|
| `toolbar` | Your own controls, at the end of the toolbar. |
| `run-icon` | An icon or any content before Run's label. Run keeps its name and tooltip. |
| `run-label` | Replaces Run's label with your own content; the name stays the words. |
| `stop-icon` | An icon before Stop's label. |
| `stop-label` | Replaces Stop's label. |
| `reset-icon` | An icon before Reset's label. |
| `reset-label` | Replaces Reset's label. |

### Commands (`commandfor`)

| Command | Meaning |
|---|---|
| `--run` | Runs. |
| `--activate` | Activates. |
| `--stop` | Stops. |
| `--reset` | Resets. |

## `<paidia-output>`

Shows one output of a `paidia-playground`, anywhere on the page. It finds the playground by `for` (an id in the same tree) or by its `playground` property.

### Attributes

| Attribute | Meaning |
|---|---|
| `for` : `string` | The id of the `paidia-playground` to show. |
| `output` : `string` | The output to show; the first by default. |
| `controls` : `boolean` | A run button and the status. |
| `chrome` : `string` | `full` or `none`. |
| `unstyled` : `boolean` | Leaves out the default look; what function needs stays. |
| `load` : `string` | When the element loads its code (docs/plan.md D110): `visible` (the default) when it comes within one viewport of the visible area, `idle` when the browser is idle, `click` on the first pointer, focus or key in it, `eager` at once. Until then the page's own markup shows. A method, setting a property it owns, or an element that needs it (a view of it, a cell built on it) loads it at once. |

### Properties

| Property | Meaning |
|---|---|
| `playground` : `Playground \| Element` | The model or its element. |
| `messages` : `MessageOverrides \| undefined` | Texts for this element only, over the page's catalogues: a partial `Messages` (`{ run: "Go" }`). The language is the element's own `lang`, else an ancestor's across shadow roots, else `<html lang>`, else English (docs/styling.md, strings). |
| `snapshot` : `RunInfo` | What is shown. |
| `htmlFor` : `string` | As `for`. |
| `output` : `string` | As the attribute. |
| `controls` : `boolean` | As the attribute. |
| `chrome` : `string` | As the attribute. |
| `unstyled` : `boolean` | As the attribute. |
| `load` : `string` | As the attribute. |

### Events

| Event | Meaning |
|---|---|
| `playground-bind` : `{ playground }` | It found, or lost, its model. |
| `playground-render` : `{ width, height }` | Its content's size changed. |

### States (`:state()`)

| State | Meaning |
|---|---|
| `bound` | It has a model. |
| `stale` | It shows an earlier version of the code. |
| `seeded` | It shows a seeded output. |

### Parts (`::part()`)

| Part | Is |
|---|---|
| `root` | The outer container. |
| `output` | The output. |
| `toolbar` | The toolbar, with `controls`. |
| `title` | The output's title in the toolbar. |
| `indicator` | The status indicator in the toolbar, with `controls`. |
| `indicator-track` | The indicator's ring behind the arc. |
| `indicator-arc` | The indicator's arc. |
| `indicator-cross` | The indicator's mark for a failure. |
| `run` | The Run button. |
| `run-label` | Run's label. |
| `refresh` | The Refresh button of an output that runs on demand. |
| `refresh-label` | Refresh's label. |
| `stop` | The Stop button, while a run is in progress. |
| `stop-label` | Stop's label. |
| `status` | A line of status: why a run failed or timed out. |
| `placeholder` | The text in an output that has not run. |
| `item` | One item's container. |
| `item-text` | A plain text item. |
| `item-ansi` | Text with terminal colours. |
| `item-code` | A highlighted code item. |
| `item-tree` | A tree. |
| `item-table` | A table. |
| `item-diagnostics` | A list of diagnostics. |
| `item-verdicts` | A list of verdicts. |
| `item-graph` | A graph, drawn as SVG. |
| `item-svg` | An SVG image. |
| `item-custom` | An item the language's renderer draws. |
| `actions` | The row of an item's action buttons. |
| `action` | An item's action button. |
| `graph-save` | A graph's download button. |

### Slots (`slot="…"`)

| Slot | Takes |
|---|---|
| `run-icon` | An icon or any content before Run's label. |
| `run-label` | Replaces Run's label; its name stays the words. |
| `refresh-icon` | An icon before Refresh's label. |
| `refresh-label` | Replaces Refresh's label. |
| `stop-icon` | An icon before Stop's label. |
| `stop-label` | Replaces Stop's label. |

## `<paidia-items>`

Draws output items: of a `paidia-playground` (by `for`), or the ones it is given in `items` or `snapshot`, with no model at all.

### Attributes

| Attribute | Meaning |
|---|---|
| `for` : `string` | The id of the `paidia-playground` to show. |
| `output` : `string` | The output to show. |
| `chrome` : `string` | `full` or `none`. |
| `readonly` : `boolean` | Items offer no actions. |
| `language` : `string` | The language whose renderers draw the items, with no playground. |
| `base` : `string` | Where the packages are served from. |
| `unstyled` : `boolean` | Leaves out the default look; what function needs stays. |
| `load` : `string` | When the element loads its code (docs/plan.md D110): `visible` (the default) when it comes within one viewport of the visible area, `idle` when the browser is idle, `click` on the first pointer, focus or key in it, `eager` at once. Until then the page's own markup shows. A method, setting a property it owns, or an element that needs it (a view of it, a cell built on it) loads it at once. |

### Properties

| Property | Meaning |
|---|---|
| `playground` : `Playground \| Element` | The model or its element. |
| `messages` : `MessageOverrides \| undefined` | Texts for this element only, over the page's catalogues: a partial `Messages` (`{ run: "Go" }`). The language is the element's own `lang`, else an ancestor's across shadow roots, else `<html lang>`, else English (docs/styling.md, strings). |
| `snapshot` : `RunInfo` | What to draw. |
| `items` : `Item[]` | What to draw, as bare items. |
| `htmlFor` : `string` | As `for`. |
| `output` : `string` | As the attribute. |
| `chrome` : `string` | As the attribute. |
| `readOnly` : `boolean` | As the `readonly` attribute. |
| `language` : `string` | As the attribute. |
| `base` : `string` | As the attribute. |
| `unstyled` : `boolean` | As the attribute. |
| `load` : `string` | As the attribute. |

### Events

| Event | Meaning |
|---|---|
| `playground-bind` : `{ playground }` | It found, or lost, its model. |
| `playground-render` : `{ width, height }` | Its content's size changed. |

### States (`:state()`)

| State | Meaning |
|---|---|
| `empty` | There is nothing to draw. |
| `bound` | It has a model. |
| `live` | Its output follows the code. |
| `stale` | It shows an earlier version of the code. |

### Parts (`::part()`)

| Part | Is |
|---|---|
| `root` | The outer container. |
| `items` | The list of items. |
| `item` | One item's container. |
| `item-text` | A plain text item. |
| `item-ansi` | Text with terminal colours. |
| `item-code` | A highlighted code item. |
| `item-tree` | A tree. |
| `item-table` | A table. |
| `item-diagnostics` | A list of diagnostics. |
| `item-verdicts` | A list of verdicts. |
| `item-graph` | A graph, drawn as SVG. |
| `item-svg` | An SVG image. |
| `item-custom` | An item the language's renderer draws. |
| `actions` | The row of an item's action buttons. |
| `action` | An item's action button. |
| `graph-save` | A graph's download button. |
