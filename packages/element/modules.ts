/**
 * Every module a page can download, as data (docs/plan.md D108): what declares it,
 * when it loads, what it needs, its budget and what its code may reach. Nothing here
 * runs; these read it:
 *
 * - `sizes.ts --check` (`checks.element-size`): each module within its budget, every
 *   built file claimed by a module, every file a row names built;
 * - `tests/configurations.spec.ts` (`checks.configurations`): each tested page within
 *   its budget (`CONFIGURATIONS`);
 * - `packages/adapters/gen/modules.ts`, which prints `docs/modules.md`.
 *
 * A module is files of the built `element/` directory: an entry by its file name
 * (`define.js`), a chunk by its name without the hash (`editor` for
 * `editor-<hash>.js`). Its size is what it adds to what its `needs` load: the brotli
 * bytes (quality 11) of its files and their static imports, less those of its needs'
 * files and theirs. A shared chunk belongs to the first module whose files reach it.
 *
 * A budget is a ceiling: 2 % above the size measured when the row last moved, rounded
 * up to 100 B. Raise one only with the reason in the commit.
 */

/**
 * When a module loads: `parse` with the page's script, `near` when its element comes
 * within one viewport of the visible area, `mount` when the view draws, `edit` when
 * the editor is made, `active` on Run or Activate, `item` with the first item of its
 * kind, `use` on the first call or press that needs it.
 */
export type Phase = "parse" | "near" | "mount" | "edit" | "active" | "item" | "use";

/**
 * What its code may reach: `kernel` frames, ports, settings or markup (page code inside
 * the wall); `page` the public model only; `data` nothing (a sheet).
 */
export type Reach = "kernel" | "page" | "data";

export interface ModuleSpec {
  /** What it holds, in a few words. */
  holds: string;
  /** What declares it: an element, an attribute, a `configure()` key, a method, an item kind, a script. */
  by: readonly string[];
  loads: Phase;
  /** Modules loaded before it; their files do not count in its size. */
  needs: readonly string[];
  /** Its files: entries by file name, chunks by name without the hash. */
  files: readonly string[];
  /** Brotli bytes it may add to its needs. */
  budget: number;
  reach: Reach;
}

export const MODULES = {
  define: {
    holds: "the four elements as shells, `configure`, the style registry",
    by: ["the page's script"],
    loads: "parse",
    needs: [],
    files: ["define.js"],
    budget: 8800,
    reach: "kernel",
  },
  "static-sheet": {
    holds: "the static view: the page's `<pre>` in the code's box, the toolbar's reserved row",
    by: ["the page's `<link>`"],
    loads: "parse",
    needs: [],
    files: ["static.css"],
    budget: 1700,
    reach: "data",
  },
  upgrade: {
    holds:
      "`upgrade()`: plain code blocks, and generators' blocks, wrapped as playgrounds; the observer",
    by: ["`data-upgrade` on the script", "`upgrade()`"],
    loads: "parse",
    needs: ["define"],
    files: ["upgrade"],
    budget: 9800,
    reach: "page",
  },
  controls: {
    holds:
      "`paidia/controls`: what the toolbar's buttons show and do as data, `defineControl`, the indicator's words and hold (D116)",
    by: [
      "a view with controls (`<paidia-playground>`, `<paidia-output controls>`)",
      "a bundler's `import` of `paidia/controls`",
    ],
    loads: "near",
    needs: [],
    files: ["controls.js"],
    budget: 10400,
    reach: "page",
  },
  pane: {
    holds:
      "the pane's base: text and ANSI items, the item frame and its links, the status indicator; what `<paidia-output>` and `<paidia-items>` draw with and `playground` shares, so neither carries the kernel (D126)",
    by: ["`<paidia-playground>`", "`<paidia-output>`", "`<paidia-items>`"],
    loads: "near",
    needs: ["define", "controls"],
    files: ["pane"],
    budget: 13800,
    reach: "page",
  },
  playground: {
    holds:
      "the model, the engine, frames, the catalogue, the plain-DOM view of `<paidia-playground>` (toolbar, tabs, a pane with its text and ANSI items and its item frames, the live region)",
    by: ["`<paidia-playground>`"],
    loads: "near",
    needs: ["define", "controls", "pane"],
    files: ["playground"],
    budget: 39700,
    reach: "kernel",
  },
  control: {
    holds: "`<paidia-control>`: one control drawn or wrapped, on `paidia/controls`",
    by: ["`<paidia-control>`"],
    loads: "near",
    needs: ["define", "controls", "playground"],
    files: ["control"],
    budget: 1800,
    reach: "page",
  },
  output: {
    holds: "`<paidia-output>`'s view: the pane on its own, its toolbar with `controls`",
    by: ["`<paidia-output>`"],
    loads: "near",
    needs: ["define", "controls", "pane"],
    files: ["output"],
    budget: 1400,
    reach: "page",
  },
  "item-host": {
    holds:
      "what an item view is given (its catalogue, language, translator, linker, actions) and the loader of its chunk",
    by: ["an item of a kind the base pane does not draw"],
    loads: "item",
    needs: ["playground"],
    files: ["host"],
    budget: 700,
    reach: "page",
  },
  "view-code": {
    holds: "the view of a code item: highlighted spans, its mappings linked to the document",
    by: ["a code item"],
    loads: "item",
    needs: ["playground", "highlighter"],
    files: ["view-code"],
    budget: 1300,
    reach: "page",
  },
  "view-table": {
    holds: "the view of a table item",
    by: ["a table item"],
    loads: "item",
    needs: ["playground"],
    files: ["view-table"],
    budget: 300,
    reach: "page",
  },
  "view-tree": {
    holds: "the view of a tree item, its nodes linked to the document",
    by: ["a tree item"],
    loads: "item",
    needs: ["playground"],
    files: ["view-tree"],
    budget: 800,
    reach: "page",
  },
  "view-diagnostics": {
    holds: "the view of a diagnostics item, each linked to the document",
    by: ["a diagnostics item"],
    loads: "item",
    needs: ["playground"],
    files: ["view-diagnostics"],
    budget: 800,
    reach: "page",
  },
  "view-verdicts": {
    holds: "the view of a verdicts item",
    by: ["a verdicts item"],
    loads: "item",
    needs: ["playground"],
    files: ["view-verdicts"],
    budget: 400,
    reach: "page",
  },
  "view-graph": {
    holds: "the view of a graph item: the layout, the drawing, the download button",
    by: ["a graph item"],
    loads: "item",
    needs: ["playground"],
    files: ["view-graph"],
    budget: 2900,
    reach: "page",
  },
  "view-svg": {
    holds: "the view of an SVG item: an `<img>` from a `blob:` URL, themed",
    by: ["an SVG item"],
    loads: "item",
    needs: ["playground"],
    files: ["view-svg"],
    budget: 900,
    reach: "page",
  },
  "view-frame": {
    holds:
      "the view of an item drawn by its renderer: the frame's host, `text/html`'s built-in renderer",
    by: ["`text/html`", "a kind with a granted renderer", "a kind with no view"],
    loads: "item",
    needs: ["playground"],
    files: ["view-frame"],
    budget: 2200,
    reach: "kernel",
  },
  "site-view": {
    holds:
      "the views the site wrote (D124): the registry and its checks, the gate (schema, frozen copy, foreign items refused), the host in the element's light DOM, the narrow context, the guard around the view's calls",
    by: ["an item drawn on a page that called `defineItemView`"],
    loads: "item",
    needs: ["playground"],
    files: ["site"],
    budget: 1200,
    reach: "page",
  },
  "remote-notice": {
    holds: "the consent question for the site's remote, in the pane of the run that asked (D93)",
    by: ["a held-back press of Run (D93)"],
    loads: "use",
    needs: ["playground"],
    files: ["remote-notice"],
    budget: 400,
    reach: "page",
  },
  "pane-toolbar": {
    holds: "the toolbar of `<paidia-output controls>`: title, indicator, Run, Refresh, Stop",
    by: ["`controls` on `<paidia-output>`"],
    loads: "use",
    needs: ["playground"],
    files: ["pane-toolbar"],
    budget: 500,
    reach: "page",
  },
  items: {
    holds: "`<paidia-items>`'s view: checked items, drawn as a pane draws them",
    by: ["`<paidia-items>`"],
    loads: "near",
    needs: ["define", "pane"],
    files: ["items"],
    budget: 6300,
    reach: "page",
  },
  highlighter: {
    holds:
      "the highlighter (D112): Shiki's tokenizer primitives and JavaScript regex scanner, over a package's grammar, with its compiled patterns when it has them (D121)",
    by: [
      "the editor",
      "uncoloured static code in a mounted view (`tokens()`)",
      "a code item",
      "`paidia/highlight`",
    ],
    loads: "mount",
    needs: ["playground"],
    files: ["highlight"],
    budget: 17700,
    reach: "page",
  },
  "catalogue-check": {
    holds:
      "the English catalogue's checks of a translator's file (D103, D130): `checkCatalogue`, the placeholders and plural families of every key",
    by: ["a page in a language other than English: the file the loader fetched is checked"],
    loads: "use",
    needs: ["playground"],
    files: ["messages"],
    budget: 900,
    reach: "page",
  },
  "highlight-translate": {
    holds: "the translator (D121): Oniguruma patterns to JavaScript expressions, `oniguruma-to-es`",
    by: [
      "a package whose manifest lists no usable compiled grammar",
      "`new Highlighter(grammars)` from `paidia/highlight`, given no `compiled` or `translate`",
    ],
    loads: "mount",
    needs: ["highlighter"],
    files: ["highlight-translate", "highlight-translate-lazy"],
    budget: 18300,
    reach: "page",
  },
  "editor-plain": {
    holds:
      "the browser's own text field as the editor (D120): the run key, Tab, read-only in place, the size of the static code",
    by: ['`editor="plain"` on `<paidia-playground>`'],
    loads: "edit",
    needs: ["playground"],
    files: ["plain"],
    budget: 2200,
    reach: "page",
  },
  "editor-basic": {
    holds:
      "CodeMirror: history, keys, brackets, line numbers, the folded hidden parts, colours; read-only in place",
    by: ['`editor="basic"` or `"full"` (the default) on `<paidia-playground>`'],
    loads: "edit",
    needs: ["playground", "highlighter"],
    files: ["editor"],
    budget: 104900,
    reach: "page",
  },
  "editor-lsp": {
    holds:
      "the editor as a client of the session: diagnostics, completion, hover, signature help, inlay hints, semantic tokens, document highlights, folding by the server's ranges, keys for format, definition, rename, references and code actions",
    by: ['`editor="full"` and a worker serving `lsp`, minus what `disable` names'],
    loads: "active",
    needs: ["editor-basic", "lsp"],
    files: ["editor-lsp"],
    budget: 8000,
    reach: "page",
  },
  "editor-capable": {
    holds:
      "what only some servers offer (D94, D130): document highlights, and folding by the server's ranges",
    by: ['`editor="full"` and a server that offers `documentHighlight` or `foldingRange`'],
    loads: "active",
    needs: ["editor-lsp"],
    files: ["capable"],
    budget: 1100,
    reach: "page",
  },
  "editor-refactor": {
    holds:
      "what the editor asks the reader before a request goes to the server (D94): the new name of a rename, the references and the code actions as lists at the cursor",
    by: [
      "F2, Shift+F12 or Ctrl+. in an editor whose server offers it",
      "the `rename` and `actions` controls",
    ],
    loads: "use",
    needs: ["editor-lsp"],
    files: ["refactor"],
    budget: 1500,
    reach: "page",
  },
  degradations: {
    holds:
      "the `degradations` feature (D94): the features the package's first variant declares that the fallback this browser runs lacks",
    by: [
      "a playground on a fallback variant (the feature says what the variant lacks of the first's)",
    ],
    loads: "active",
    needs: ["playground"],
    files: ["degradations"],
    budget: 400,
    reach: "page",
  },
  lsp: {
    holds: "the `lsp` feature (D117): the model's language-server session and its queries (D85)",
    by: ['`editor="full"` and a worker serving `lsp`', "a query method (`hover`, `inlayHints`)"],
    loads: "active",
    needs: ["playground"],
    files: ["lsp"],
    budget: 7100,
    reach: "page",
  },
  "site-features": {
    holds:
      "the site's own features (D124): the checks of `configure({ features })`, `when()`, and the install",
    by: ["`configure({ features })`, on each playground"],
    loads: "active",
    needs: ["playground"],
    files: ["site-features"],
    budget: 800,
    reach: "page",
  },
  "editor-extensions": {
    holds: "the site's CodeMirror extensions (D124): their sources resolved and merged",
    by: ["`configure({ editorExtensions })` or the property, with CodeMirror"],
    loads: "active",
    needs: ["editor-basic"],
    files: ["editor-extensions"],
    budget: 300,
    reach: "page",
  },
  marks: {
    holds: "the `marks` feature (D117): ranges a site marks or links, and the pointer's",
    by: [
      "`mark()` or `link()`, or the first read of what is marked, linked or hovered (an item with ranges)",
      "a playground with `markers` or `bands` (D90)",
    ],
    loads: "active",
    needs: ["playground"],
    files: ["marks"],
    budget: 2700,
    reach: "page",
  },
  bands: {
    holds: "the bands on the parts of an output (D90): which band a part maps to",
    by: ["`bands` on `<paidia-playground>`, with an output part that maps to a source range"],
    loads: "use",
    needs: ["playground"],
    files: ["bands"],
    budget: 1200,
    reach: "page",
  },
  "marks-sheet": {
    holds: "the look of bands and of the compare pane (D90): `marks.css`",
    by: ["the first band drawn on an output part", "`<paidia-output compare>`"],
    loads: "use",
    needs: ["playground"],
    files: ["marks-sheet"],
    budget: 900,
    reach: "page",
  },
  "diff-host": {
    holds: "the `diff` attribute (D90): the after text and the marks that come from the signs",
    by: ["`diff` on `<paidia-playground>`"],
    loads: "near",
    needs: ["playground"],
    files: ["diff-host"],
    budget: 400,
    reach: "page",
  },
  "editor-markers": {
    holds:
      "the editor's marks (D90): line and word marks, labels, deleted lines, band colours and the gutter column, mapped through edits",
    by: ["a playground with `markers`, `bands` or a `diff` fence, in an editor above `plain`"],
    loads: "edit",
    needs: ["editor-basic", "marks"],
    files: ["markers"],
    budget: 2900,
    reach: "page",
  },
  diff: {
    holds:
      "the `diff` feature (D90): the line diff of two outputs and the pinned result a compare reads",
    by: ["`diff()` or `pin()`, a `<paidia-output compare>`, the Pin control"],
    loads: "use",
    needs: ["playground"],
    files: ["diff"],
    budget: 1000,
    reach: "page",
  },
  compare: {
    holds: "the view of a compare (D90): two outputs' text, the changes drawn, unified or split",
    by: ["`<paidia-output compare>`"],
    loads: "use",
    needs: ["playground", "diff"],
    files: ["compare"],
    budget: 1900,
    reach: "page",
  },
  cells: {
    holds: "the `cells` feature (D92, D117): the cells a playground builds on",
    by: ["a playground with a `depends-on` (one with only an `id` is found without it)"],
    loads: "near",
    needs: ["playground"],
    files: ["cells"],
    budget: 800,
    reach: "page",
  },
  remote: {
    holds:
      "the `remote` feature (D93, D117): the reader's agreement to send code to the site's remote",
    by: ["a playground that names a remote, or whose package has a worker on one"],
    loads: "near",
    needs: ["playground"],
    files: ["remote"],
    budget: 900,
    reach: "page",
  },
  autorun: {
    holds:
      "the `autorun` feature (D123): the playground's side of a run by itself, the facts the switch weighs",
    by: [
      "a playground the page marked `autorun`: the attribute, a fence option, `data-pg-autorun`, or `configure({ defaults: { autorun: true } })`",
    ],
    loads: "near",
    needs: ["playground"],
    files: ["autorun"],
    budget: 900,
    reach: "page",
  },
  input: {
    holds:
      "the `input` feature (D91): the values of an output's stdin, argv and option fields, handed to every run and kept with the code",
    by: [
      "a playground with `inputs` and an output that `takes` input or declares `options`, once its package is loaded",
    ],
    loads: "near",
    needs: ["playground"],
    files: ["input"],
    budget: 1100,
    reach: "page",
  },
  argv: {
    holds: "the page's own `argv` as the arguments of a run (D91)",
    by: ["a playground with `argv` and no `inputs`"],
    loads: "near",
    needs: ["playground"],
    files: ["argv"],
    budget: 400,
    reach: "page",
  },
  "input-fields": {
    holds:
      "the fields of an output that asks for input up front (a text area, a line, radio groups) and their layout",
    by: ["a playground with `inputs`, once its selected output declares input"],
    loads: "mount",
    needs: ["playground", "input"],
    files: ["input-fields"],
    budget: 1100,
    reach: "page",
  },
  "control-copy": {
    holds: "the Copy control (D91): the code on the clipboard",
    by: ['`copy` in a toolbar, `<paidia-control name="copy">`, `command="--copy"`'],
    loads: "use",
    needs: ["playground"],
    files: ["copy"],
    budget: 400,
    reach: "page",
  },
  "control-download": {
    holds: "the Download control (D91): the project as a store-only ZIP (`zip.ts`, CRC-32)",
    by: ['`download` in a toolbar, `<paidia-control name="download">`, `command="--download"`'],
    loads: "use",
    needs: ["playground"],
    files: ["download"],
    budget: 1500,
    reach: "page",
  },
  "control-pin": {
    holds: "the Pin control (D90, D130): the result an output has now, to compare later ones with",
    by: ['`diff` in a toolbar, `<paidia-control name="diff">`'],
    loads: "use",
    needs: ["playground"],
    files: ["pin"],
    budget: 200,
    reach: "page",
  },
  "control-server": {
    holds:
      "the Format, Rename and Code actions controls (D94, D130): shown by what the server offers",
    by: [
      '`format`, `rename` or `code-actions` in a toolbar, `<paidia-control name="format">`, `command="--format"`',
    ],
    loads: "use",
    needs: ["playground"],
    files: ["server"],
    budget: 300,
    reach: "page",
  },
  examples: {
    holds: "the `examples` feature (D117): the package's example programs",
    by: ["the examples menu, `examples()`"],
    loads: "active",
    needs: ["playground"],
    files: ["examples"],
    budget: 400,
    reach: "page",
  },
  "storage-codec": {
    holds: "the stored program's format, the storage adapters and the share link's codec (D105)",
    by: ["the `storage` or `share` feature"],
    loads: "active",
    needs: ["playground"],
    files: ["storage"],
    budget: 1600,
    reach: "page",
  },
  stored: {
    holds: "the `storage` feature (D117): the reader's edits kept in the page's storage",
    by: ["a playground that names a `storage` and a `storageKey`"],
    loads: "active",
    needs: ["playground", "storage-codec"],
    files: ["stored"],
    budget: 900,
    reach: "page",
  },
  share: {
    holds: "the `share` feature (D117): a program in the page's URL",
    by: ["a playground with `share`"],
    loads: "active",
    needs: ["playground", "storage-codec"],
    files: ["share"],
    budget: 500,
    reach: "page",
  },
  markdown: {
    holds: "`marked`: a server's Markdown as HTML",
    by: [
      'a Markdown answer to a hover, completion or `inspect`, unless `configure({ sandbox: { markup: "text" } })`',
    ],
    loads: "use",
    needs: [],
    files: ["marked.esm"],
    budget: 10800,
    reach: "page",
  },
  "editor-vim": {
    holds: "Vim's key bindings",
    by: ['`keymap="vim"`', "the keymap control"],
    loads: "use",
    needs: ["editor-basic"],
    files: ["dist"],
    budget: 36700,
    reach: "page",
  },
  "launch-remote": {
    holds: "the launcher of a worker on the site's remote (D93)",
    by: ["`configure({ remotes })` and a worker with `remote`"],
    loads: "active",
    needs: ["playground"],
    files: ["launch-remote"],
    budget: 2400,
    reach: "kernel",
  },
  "sandbox-network": {
    holds:
      "the `network` switch's page side (D119): the frame documents made for the site's list, and the policy each must report",
    by: ["`configure({ sandbox: { network } })`, built by `paidia site --network`"],
    loads: "active",
    needs: ["playground"],
    files: ["sandbox-network"],
    budget: 500,
    reach: "kernel",
  },
  "sandbox-renderers": {
    holds:
      "the `renderers` switch's page side (D119): which site packages' own renderers the catalogue hands out",
    by: ["`configure({ sandbox: { renderers } })`, built by `paidia site --renderers`"],
    loads: "active",
    needs: ["playground"],
    files: ["sandbox-renderers"],
    budget: 100,
    reach: "kernel",
  },
  "sandbox-markup": {
    holds:
      "the `markup` switch's page side (D122): a server's Markdown shown as the text it is, in place of `marked`",
    by: ['a Markdown answer, when `configure({ sandbox: { markup: "text" } })`'],
    loads: "use",
    needs: [],
    files: ["sandbox-markup"],
    budget: 300,
    reach: "kernel",
  },
  "sandbox-autorun": {
    holds:
      "the `autorun` switch's page side (D123): when a marked playground runs by itself, one at a time, and the kernel's admission for it",
    by: [
      'a playground the page marked `autorun`, unless `configure({ sandbox: { autorun: "off" } })`',
    ],
    loads: "near",
    needs: ["playground"],
    files: ["sandbox-autorun"],
    budget: 500,
    reach: "kernel",
  },
  dagre: {
    holds: "dagre: the layout of a graph item",
    by: ["a graph item without positions"],
    loads: "item",
    needs: [],
    files: ["dagre.esm"],
    budget: 14600,
    reach: "page",
  },
  index: {
    holds: "`paidia/element`: the classes without defining them, `configure`, `upgrade()`",
    by: ["a bundler's `import` of `paidia/element`"],
    loads: "parse",
    needs: [],
    files: ["index.js"],
    budget: 9300,
    reach: "kernel",
  },
  highlight: {
    holds:
      "`highlight()` and `highlightRanges()` for a page (`highlight.js`): no engine, no translator",
    by: ["a page's import of the element's `highlight.js`"],
    loads: "parse",
    needs: [],
    files: ["highlight.js"],
    budget: 30400,
    reach: "page",
  },
  "highlight-build": {
    holds:
      "`paidia/highlight`, for a build or a bundler: the same, and the `Highlighter` that colours code at build time, translating a grammar's patterns itself (D121)",
    by: ["a bundler's `import` of `paidia/highlight`"],
    loads: "parse",
    needs: [],
    files: ["highlight-build.js"],
    budget: 48800,
    reach: "page",
  },
  "items-api": {
    holds: "`paidia/items`: items checked and printed, no DOM",
    by: ["a bundler's `import` of `paidia/items`"],
    loads: "parse",
    needs: [],
    files: ["items.js"],
    budget: 7800,
    reach: "page",
  },
  "highlight-sheet": {
    holds: "the colours of `highlight()`'s HTML",
    by: ["the page's `<link>`"],
    loads: "parse",
    needs: [],
    files: ["playground.css"],
    budget: 5900,
    reach: "data",
  },
  loader: {
    holds:
      "`defineFrom()`: the elements from a CDN, every file checked by hash (D88), its script elements typed by the `paidia-loader` Trusted Types policy (D122)",
    by: ["the page's script"],
    loads: "parse",
    needs: [],
    files: ["loader.js"],
    budget: 1600,
    reach: "kernel",
  },
  embed: {
    holds: "the one-script embed: the loader with the chunk table inside (D88), in `cdn/`",
    by: ["the page's script"],
    loads: "parse",
    needs: [],
    files: ["../embed.js"],
    budget: 8700,
    reach: "kernel",
  },
} as const satisfies Record<string, ModuleSpec>;

export type ModuleName = keyof typeof MODULES;

export interface Configuration {
  /** The page. */
  page: string;
  /**
   * Script a reader downloads (brotli, every phase): every `.js` file of the elements
   * the page fetches, and on a framework's page all of its script (the framework bundles
   * the elements with its own code). The ceiling: 2 % above the measured total, rounded
   * up to 100 B; the most of the page's variants (a language, a framework).
   */
  budget: number;
  /** The ceiling of the script a reader downloads before any playground is near, when the page sets one (same measure as `budget`). */
  parse?: number;
  /** What else the check asserts, beyond: it works, the files fetched in each phase equal the golden list, the code's box does not move. */
  asserts: string;
}

/**
 * The tested configurations (docs/plan.md D108): each a page in
 * `tests/configurations.spec.ts`, in Chromium, Firefox and WebKit, with the files it
 * fetches in each phase held equal to `tests/golden/configurations/<name>.json`.
 */
export const CONFIGURATIONS = {
  static: {
    page: "a playground's `<pre>` and `static.css`, no script",
    budget: 0,
    asserts: "no script is requested",
  },
  "below-fold": {
    page: "two playgrounds three viewports below the top",
    budget: 209100,
    asserts: "nothing but `define` is fetched until a playground comes near (D110)",
  },
  upgrade: {
    page: "one script with `data-upgrade`, blocks three viewports below the top",
    budget: 210800,
    parse: 20500,
    asserts: "nothing but `define` and `upgrade` is fetched until a block comes near (D110)",
  },
  run: {
    page: '`editor="none"`, code coloured by the build',
    budget: 90500,
    asserts:
      "no editor chunk, no highlighter chunk before a code item, and, for a package that prints text, no item view, notice or toolbar chunk (D118, D126); a package with a worker per role fetches only the `outputs` worker's files (D113)",
  },
  parts: {
    page: '`run` and a `<paidia-control name="run">` beside the playground',
    budget: 92300,
    asserts: "the control's chunk is the one file more than `run` fetches (D118)",
  },
  "readonly-none": {
    page: '`editor="none"` and `<paidia-control name="edit">`, which clears `readonly` and raises the rung',
    budget: 212700,
    asserts: "no editor chunk before Edit; Edit loads it once; the code's box does not move (D106)",
  },
  plain: {
    page: '`editor="plain"`, code coloured by the build',
    budget: 92700,
    asserts:
      "the field's chunk, no CodeMirror chunk and no highlighter chunk; the code's box does not move (D120)",
  },
  basic: {
    page: '`editor="basic"`, a language with a server',
    budget: 195500,
    asserts:
      "no session, completion, lint or `marked` chunk; the highlighter chunk loads and, for a compiled grammar, the translator chunk does not (D121); a package with a worker per role fetches no file only its `lsp` worker lists (D113, D114)",
  },
  full: {
    page: "the default, a language with a server",
    budget: 211000,
    asserts: "",
  },
  headless: {
    page: "`createModel` and one run, bundled by Vite, in a page",
    budget: 40300,
    asserts: "",
  },
  embed: {
    page: '`editor="basic"` by `embed.js` from a second origin, inline frame, a host with no headers',
    budget: 202400,
    asserts: "",
  },
  wrappers: {
    page: "React, Preact, Vue, Svelte, Solid and Angular, rendered on a server and hydrated, on `full`; the budget is paidia's bytes (the element's files and the wrapper's module), not the framework's or the page's",
    budget: 217900,
    asserts: "",
  },
} as const satisfies Record<string, Configuration>;

export type ConfigurationName = keyof typeof CONFIGURATIONS;
