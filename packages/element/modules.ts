/**
 * Every module a page can download, as data (docs/plan.md D108): what declares it,
 * when it loads, what it needs, the source it is entered by and what its code may reach.
 * Nothing here runs; these read it:
 *
 * - `build.ts`, which builds each `file` from its `entry` and names the other chunks after the
 *   rows (`chunks.ts`' `chunkName`);
 * - `sizes.ts`, which reports each module's size and each tested page's (`docs/sizes.md`);
 *   with `--check` (`checks.element-size`) it fails for a module of the source that an
 *   `import()` loads and no row names, for a row with no built file, and for a need of a module a
 *   tested page fetches that neither the build nor the pages' golden lists bear out
 *   (`unborneNeeds`); the needs of a module no tested page fetches are not judged;
 * - `tests/configurations.spec.ts` (`checks.configurations-<browser>`), which runs the pages of
 *   `CONFIGURATIONS`;
 * - `packages/build/module-report.ts`, the `--modules` report of a package;
 * - `packages/adapters/gen/modules.ts`, which prints `docs/modules.md`.
 *
 * A row states what a person decides. Which files a module is made of, and which of them it
 * shares with others, follows from the sources and from `needs` (D135, `groups.ts`): a module is
 * the built file of its entry and what that file imports statically. Its size is what it adds to
 * what its `needs` load: the brotli bytes (quality 11) of those files, less the ones its needs
 * load too. A size is reported, never limited (D131).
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
  /**
   * Modules loaded before it, on every page: what it shares with them stays in their files, and
   * their files do not count in its size. `sizes.ts --check` holds those of a module a tested page
   * fetches against the build and the pages (`unborneNeeds`); the others are written by hand.
   */
  needs: readonly string[];
  /**
   * The source it is entered by: a path below `packages/`, or the name of an npm package. An
   * `import()` names it, or a page or an export does (then it has a `file`). The rows `pane`,
   * `snapshot` and `storage-codec` name a module that several others import.
   */
  entry: string;
  /** Its built file, for one a page or an export names. Any other is the chunk `chunkName(entry)`. */
  file?: string;
  reach: Reach;
}

export const MODULES = {
  define: {
    holds: "the elements as shells, `configure`, the style registry",
    by: ["the page's script"],
    loads: "parse",
    needs: [],
    entry: "element/define.ts",
    file: "define.js",
    reach: "kernel",
  },
  "static-sheet": {
    holds:
      "the static view: the page's `<pre>` in the code's box, its tokens' colours, the reserved place of the toolbar, the tabs and the pane",
    by: ["the page's `<link>`"],
    loads: "parse",
    needs: [],
    entry: "element/static.css",
    file: "static.css",
    reach: "data",
  },
  upgrade: {
    holds:
      "`upgrade()`: plain code blocks, and generators' blocks, wrapped as playgrounds; the observer",
    by: ["`data-upgrade` on the script", "`upgrade()`"],
    loads: "parse",
    needs: ["define"],
    entry: "element/upgrade.ts",
    reach: "page",
  },
  controls: {
    holds:
      "`@paidia/core/controls`: what the toolbar's buttons show and do as data, `defineControl`, the indicator's words and hold (D116)",
    by: [
      "a view with controls (`<paidia-playground>`, `<paidia-output controls>`)",
      "a page's script that imports `controls.js`",
    ],
    loads: "near",
    needs: [],
    entry: "element/controls.ts",
    file: "controls.js",
    reach: "page",
  },
  snapshot: {
    holds: "what an output holds: the snapshot's and the items' validators",
    by: ["`<paidia-playground>`", "`<paidia-output>`", "a page's script that imports `items.js`"],
    loads: "near",
    needs: ["define"],
    entry: "data/snapshot.ts",
    reach: "page",
  },
  pane: {
    holds:
      "the pane's base: text and ANSI items, the item frame and its links, the status indicator; what `<paidia-output>` draws with and `playground` shares, so it carries no kernel (D126)",
    by: ["`<paidia-playground>`", "`<paidia-output>`"],
    loads: "near",
    needs: ["define", "controls"],
    entry: "view/pane.ts",
    reach: "page",
  },
  playground: {
    holds:
      "the model, the engine, frames, the package index, the plain-DOM view of `<paidia-playground>` (toolbar, tabs, a pane with its text and ANSI items and its item frames, the live region)",
    by: ["`<paidia-playground>`"],
    loads: "near",
    needs: ["define", "controls", "pane"],
    entry: "element/playground.ts",
    reach: "kernel",
  },
  "not-loaded-words": {
    holds: "the words that tell the reader to load the page again (D247), in the page's language",
    by: ["a playground whose own code did not come at a second turn either"],
    loads: "use",
    needs: ["define", "controls"],
    entry: "element/not-loaded-words.ts",
    reach: "page",
  },
  html: {
    holds:
      "the one HTML sink (D111, D134): a server's Markdown as safe nodes, and an inline frame's document; the `paidia` Trusted Types policy",
    by: [
      "a hover, completion or signature help in Markdown",
      "a sandbox frame with no served document",
    ],
    loads: "use",
    needs: ["playground"],
    entry: "kernel/html.ts",
    reach: "kernel",
  },
  diagnose: {
    holds:
      "why a sandbox frame never spoke: the frame document, fetched by the page, and the error that names the cause (D69, D134)",
    by: ["a sandbox frame that fails", "`diagnoseSandbox()`"],
    loads: "use",
    needs: ["define"],
    entry: "kernel/diagnose.ts",
    reach: "kernel",
  },
  control: {
    holds: "`<paidia-control>`: one control drawn or wrapped, on `@paidia/core/controls`",
    by: ["`<paidia-control>`"],
    loads: "near",
    needs: ["define", "controls"],
    entry: "element/control.ts",
    reach: "page",
  },
  tabs: {
    holds:
      "`<paidia-tabs>`: the row of tabs over a group of playgrounds, the choice kept for groups of one name (D196)",
    by: ["`<paidia-tabs>`"],
    loads: "near",
    needs: ["define", "controls", "pane", "playground"],
    entry: "element/tabs.ts",
    reach: "page",
  },
  output: {
    holds: "`<paidia-output>`'s view: the pane on its own, its toolbar with `controls`",
    by: ["`<paidia-output>`"],
    loads: "near",
    needs: ["define", "controls", "pane"],
    entry: "element/output.ts",
    reach: "page",
  },
  "item-host": {
    holds:
      "what an item view is given (its package index, language, translator, linker, actions) and the table of item views: a row per kind the framework draws, with the loader of its chunk (D140)",
    by: ["an item of a kind the base pane does not draw"],
    loads: "item",
    needs: ["playground"],
    entry: "view/items/host.ts",
    reach: "page",
  },
  "view-code": {
    holds: "the view of a code item: highlighted spans, its mappings linked to the document",
    by: ["a code item"],
    loads: "item",
    needs: ["pane", "highlighter"],
    entry: "view/items/view-code.ts",
    reach: "page",
  },
  "view-rare": {
    holds:
      "the rare item views, one chunk (D157): a table; a tree, its nodes linked to the document; test verdicts",
    by: ["a table item", "a tree item", "a verdicts item"],
    loads: "item",
    needs: ["playground"],
    entry: "view/items/rare.ts",
    reach: "page",
  },
  "view-formula": {
    holds:
      "the view of a formula item (D194): the reader of its MathML, a closed list of elements and attributes, and the elements made from it",
    by: ["a formula item"],
    loads: "item",
    needs: ["item-host"],
    entry: "view/items/view-formula.ts",
    reach: "page",
  },
  "view-state": {
    holds:
      "the view of a state item (D256): named values in groups, in columns or as a stack, each changed one with what it was",
    by: ["a state item"],
    loads: "item",
    needs: ["item-host"],
    entry: "view/items/view-state.ts",
    reach: "page",
  },
  "view-cells": {
    holds:
      "the view of a state as memory cells (D271): registers as boxes, vectors and arrays as rows, a stack as places, and the drawing that a static copy has too",
    by: ["a state item in a part of an output with the view `cells`"],
    loads: "item",
    needs: ["item-host", "arranged"],
    entry: "view/items/view-cells.ts",
    reach: "page",
  },
  "view-sound": {
    holds:
      "the view of a sound item (D258): the reader of its WAV file, its player, the bar with Play, the slider and the time, and the texts of its cues",
    by: ["a sound item"],
    loads: "item",
    needs: ["item-host"],
    entry: "view/items/view-sound.ts",
    reach: "page",
  },
  "view-wave": {
    holds: "the view of a sound as its wave (D269): the shapes, the axis, and the slider over them",
    by: ["a sound item in a part of an output with the view `wave`"],
    loads: "item",
    needs: ["item-host", "arranged"],
    entry: "view/items/view-wave.ts",
    reach: "page",
  },
  "view-trace": {
    holds:
      "the view of a trace item (D198): the slider, Back and Next, the step's place in words, and the frames of the step's items",
    by: ["a trace item"],
    loads: "item",
    needs: ["item-host"],
    entry: "view/items/view-trace.ts",
    reach: "page",
  },
  "view-long-table": {
    holds:
      "what a table of more than 100 rows has beside them (D194): its pages and their buttons, the heads that sort",
    by: ["a table item of more than 100 rows"],
    loads: "item",
    needs: ["view-rare"],
    entry: "view/items/long-table.ts",
    reach: "page",
  },
  "view-tags": {
    holds:
      "tags on an item's text (D95): the view of a text item with tags, the tags of goals and code, their detail through `inspect`, the keys between them",
    by: ["a text item with tags, a goals item, a code item with tags"],
    loads: "item",
    needs: ["pane"],
    entry: "view/items/view-tags.ts",
    reach: "kernel",
  },
  "view-goals": {
    holds: "the view of a goals item (D95): hypotheses over a rule and the conclusion of each goal",
    by: ["a goals item"],
    loads: "item",
    needs: ["pane", "view-tags"],
    entry: "view/items/view-goals.ts",
    reach: "page",
  },
  "view-diagnostics": {
    holds: "the view of a diagnostics item, each linked to the document",
    by: ["a diagnostics item"],
    loads: "item",
    needs: ["playground"],
    entry: "view/items/view-diagnostics.ts",
    reach: "page",
  },
  "view-graph": {
    holds: "the view of a graph item: the layout, the drawing, the download button",
    by: ["a graph item"],
    loads: "item",
    needs: ["playground"],
    entry: "view/items/view-graph.ts",
    reach: "page",
  },
  "view-svg": {
    holds: "the view of an SVG item: an `<img>` from a `blob:` URL, themed",
    by: ["an SVG item"],
    loads: "item",
    needs: ["playground"],
    entry: "view/items/view-svg.ts",
    reach: "page",
  },
  "view-image": {
    holds:
      "the view of an image of pixels (D168): an `<img>` from a `blob:` URL, or its `alt` as text if it does not decode or has too many pixels",
    by: ["a PNG, JPEG or WebP item"],
    loads: "item",
    needs: ["playground"],
    entry: "view/items/view-image.ts",
    reach: "page",
  },
  "view-areas": {
    holds:
      "the areas of a picture (D268): a button over each part that shows a part of the code, and the keys between them",
    by: ["a picture with areas"],
    loads: "item",
    needs: ["playground"],
    entry: "view/items/areas.ts",
    reach: "page",
  },
  "view-file": {
    holds:
      "the view of a file a program hands the reader (D194): its name, cleaned, its size and a Download button",
    by: ["a file item"],
    loads: "item",
    needs: ["playground"],
    entry: "view/items/view-file.ts",
    reach: "page",
  },
  "view-frame": {
    holds:
      "the view of an item drawn by its renderer: the frame's host, `text/html`'s built-in renderer, and the row above a drawn page: its Pause button and the slider of its width (D202)",
    by: ["`text/html`", "a kind with a granted renderer", "a kind with no view"],
    loads: "item",
    needs: ["playground"],
    entry: "view/items/view-frame.ts",
    reach: "kernel",
  },
  "view-canvas": {
    holds:
      "the view of a program's canvas (D203): the page's side of its frame, when it stands still, its words, and the way out of it",
    by: ["the canvas of a running program, where the site turned `sandbox.canvas` on"],
    loads: "item",
    needs: ["view-frame"],
    entry: "view/items/view-canvas.ts",
    reach: "kernel",
  },
  "site-view": {
    holds:
      "the views the site wrote (D124): the registry, the gate (schema, frozen copy, foreign items refused), the host in the element's light DOM, the narrow context, the guard around the view's calls",
    by: ["an item of a kind the framework does not draw, on a page that called `defineItemView`"],
    loads: "item",
    needs: ["item-host"],
    entry: "view/items/site.ts",
    reach: "page",
  },
  "two-versions": {
    holds:
      "a region: the two buttons below the code when the store holds another version of it than the editor, to keep this one or to show the other (D140, D246)",
    by: [
      "an edit that would write over what another tab saved, or a program the page did not show",
    ],
    loads: "use",
    needs: ["playground"],
    entry: "view/two-versions.ts",
    reach: "page",
  },
  "remote-notice": {
    holds:
      "a region: the consent question for the site's remote, at the start of the pane whose Run was pressed, else of the playground's own (D93, D140, D174)",
    by: ["a held-back press of Run (D93)", "only the language server on a remote (D125)"],
    loads: "use",
    needs: ["playground"],
    entry: "view/remote-notice.ts",
    reach: "page",
  },
  arranged: {
    holds:
      "a pane of parts of an output, or of several outputs, a section each with its title, and what the names of a comparison stand for (D174); each draws with the base pane",
    by: [
      "an `output` of `<paidia-output>` that names parts (`run.figures`), a group or several outputs",
      "a tab that is a part or a group",
      "a package with groups, where a playground's `tabs` or a `<paidia-output>`'s `output` names nothing",
    ],
    loads: "mount",
    needs: ["playground", "parts"],
    entry: "view/arranged.ts",
    reach: "page",
  },
  parts: {
    holds:
      "the names of a package's parts and groups (D174): what of them this version reads, what a name stands for, the default tabs",
    by: ["the module `arranged`", "a control whose `output` names a part or a group"],
    loads: "use",
    needs: ["playground"],
    entry: "core/controls/parts.ts",
    reach: "page",
  },
  "pane-toolbar": {
    holds: "the toolbar of an output: title, indicator, Run, Stop",
    by: [
      "`controls` on `<paidia-output>`",
      "the tab of an output that needs a place in the code (D157)",
    ],
    loads: "use",
    needs: ["pane"],
    entry: "view/pane-toolbar.ts",
    reach: "page",
  },
  items: {
    holds: "items the page gives `<paidia-output>`: checked, and drawn as a pane draws them (D191)",
    by: ["`items` or `snapshot` set on `<paidia-output>`"],
    loads: "use",
    needs: ["pane"],
    entry: "view/items-view.ts",
    reach: "page",
  },
  highlighter: {
    holds:
      "the highlighter (D112): Shiki's tokenizer primitives and JavaScript regex scanner, over a package's grammar, with its compiled patterns when it has them (D121)",
    by: [
      "the editor",
      "uncoloured static code in a mounted view (`tokens()`)",
      "a code item",
      "`@paidia/core/highlight`",
    ],
    loads: "mount",
    needs: ["pane"],
    entry: "core/highlight.ts",
    reach: "page",
  },
  "catalogue-check": {
    holds:
      "the English catalogue's checks of a translator's file (D103, D130): `checkCatalogue`, the placeholders and plural families of every key",
    by: ["a page in a language other than English: the file the loader fetched is checked"],
    loads: "use",
    needs: ["playground"],
    entry: "kernel/catalogue-check.ts",
    reach: "page",
  },
  titles: {
    holds:
      "a package's titles in the language of the page (D205): its file for that language, checked, and the site's own titles over it",
    by: [
      "a package with a file (`l10n`) for the page's language",
      "a package that `configure({ titles })` names",
      "a package from outside the site's sources: its titles are cleaned",
    ],
    loads: "mount",
    needs: ["playground"],
    entry: "kernel/titles-read.ts",
    reach: "page",
  },
  "highlight-translate": {
    holds: "the translator (D121): Oniguruma patterns to JavaScript expressions, `oniguruma-to-es`",
    by: [
      "a package whose manifest lists no usable compiled grammar",
      "`new Highlighter(grammars)` from `@paidia/core/highlight`, given no `compiled` or `translate`",
    ],
    loads: "mount",
    needs: ["highlighter"],
    entry: "core/highlight-translate-lazy.ts",
    reach: "page",
  },
  "editor-keys": {
    holds:
      "a control's key in the editor (D116, D138): a key press read as CodeMirror reads one, and the control of that key pressed with it",
    by: ["an editor the playground makes, on the `plain`, `basic` and `full` rungs"],
    loads: "edit",
    needs: ["playground", "controls"],
    entry: "core/editor/keys.ts",
    reach: "page",
  },
  "editor-plain": {
    holds:
      "the browser's own text field as the editor (D120): a control's key, Tab, read-only in place, the size of the static code",
    by: ['`editor="plain"` on `<paidia-playground>`'],
    loads: "edit",
    needs: ["playground"],
    entry: "core/editor/plain.ts",
    reach: "page",
  },
  "editor-lines": {
    holds:
      "the lines a feature's `lines` part marks, numbers and hides on the `plain` field and the static code (D152)",
    by: [
      "a feature with a `lines` part, on the `plain` and `none` rungs, and where it is there before the code is drawn (`notes`, D182; `markers` and a `diff` fence, D188)",
    ],
    loads: "mount",
    needs: ["playground"],
    entry: "core/editor/lines.ts",
    reach: "page",
  },
  "editor-basic": {
    holds:
      "CodeMirror: history, keys, brackets, line numbers, the folded hidden parts, colours, the problems a server or a run names and the keys that go to them; read-only in place",
    by: ['`editor="basic"` or `"full"` (the default) on `<paidia-playground>`'],
    loads: "edit",
    needs: ["playground"],
    entry: "core/editor.ts",
    reach: "page",
  },
  "editor-problems": {
    holds: "the list of the code's problems (D169)",
    by: ["Ctrl/⌘+Shift+M in an editor above `plain`"],
    loads: "use",
    needs: ["editor-basic"],
    entry: "core/editor/problem-list.ts",
    reach: "page",
  },
  "editor-search": {
    holds: "search and replace in the code (D169): CodeMirror's search panel",
    by: ["Ctrl/⌘+F in an editor above `plain`"],
    loads: "use",
    needs: ["editor-basic"],
    entry: "core/editor/search.ts",
    reach: "page",
  },
  "code-link": {
    holds: "the link of a diagnostic's code to the page that describes it (D169), its host shown",
    by: ["a diagnostic with a `codeDescription`, of the site's own code and package, once shown"],
    loads: "use",
    needs: ["playground"],
    entry: "core/code-link.ts",
    reach: "page",
  },
  "other-places": {
    holds:
      "the other places that a problem names (D267), in its tooltip and in the list of problems",
    by: ["a problem of the language server with `relatedInformation`"],
    loads: "use",
    needs: ["editor-lsp"],
    entry: "core/editor/other-places.ts",
    reach: "page",
  },
  "editor-lsp": {
    holds:
      "the editor as a client of the session: diagnostics, completion, hover, signature help, inlay hints, semantic tokens, document highlights, folding by the server's ranges, keys for format, definition, rename, references and code actions",
    by: ['`editor="full"` and a worker serving `lsp`, minus what `disable` names'],
    loads: "active",
    needs: ["lsp-editor"],
    entry: "core/editor-lsp.ts",
    reach: "page",
  },
  "lsp-editor": {
    holds:
      "the `lsp` feature's part of the editor (D138): the session's extensions in each editor on the `full` rung, the diagnostics it shows, and the toolbar's Rename and Actions run there",
    by: ['`editor="full"` and a worker serving `lsp`, once the session is open'],
    loads: "active",
    needs: ["lsp", "editor-basic"],
    entry: "core/features/lsp.editor.ts",
    reach: "page",
  },
  "editor-capable": {
    holds:
      "what only some servers offer (D94, D130): document highlights, and folding by the server's ranges",
    by: [
      '`editor="full"` and a server that offers `documentHighlight`, `references` or `foldingRange`',
    ],
    loads: "active",
    needs: ["editor-lsp"],
    entry: "core/editor/capable.ts",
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
    entry: "core/editor/refactor.ts",
    reach: "page",
  },
  "editor-pointer": {
    holds: "the name under the pointer underlined while a click would go to its definition (D187)",
    by: [
      "the pointer moved over the code with Ctrl or ⌘ held, in an editor whose server offers `definition`",
    ],
    loads: "use",
    needs: ["editor-lsp"],
    entry: "core/editor/pointer.ts",
    reach: "page",
  },
  "editor-library": {
    holds: "a file of the language server's own, such as a library's, read below the code (D187)",
    by: ["a definition in such a file, gone to, if the server gives its text"],
    loads: "use",
    needs: ["editor-lsp"],
    entry: "core/editor/library.ts",
    reach: "page",
  },
  abbreviations: {
    holds:
      "the `abbreviations` feature (D260): the package's table of symbols, fetched and checked",
    by: ["a package with `editor.abbreviations`, once its connection is made"],
    loads: "near",
    needs: ["playground"],
    entry: "core/features/abbreviations.ts",
    reach: "page",
  },
  "abbreviations-editor": {
    holds:
      "the `abbreviations` feature's part of the editor (D260): a symbol for the name typed, their list, and how to type the symbol under the pointer",
    by: ["the `abbreviations` feature, with an editor above `plain`"],
    loads: "edit",
    needs: ["abbreviations", "editor-basic"],
    entry: "core/features/abbreviations.editor.ts",
    reach: "page",
  },
  degradations: {
    holds:
      "the `degradations` feature (D94): the features the package's first variant declares that the variant that runs here lacks",
    by: [
      "a playground on a fallback variant that lacks a feature the first declares (the feature says which)",
    ],
    loads: "active",
    needs: ["playground"],
    entry: "core/features/degradations.ts",
    reach: "page",
  },
  lsp: {
    holds: "the `lsp` feature (D117): the model's language-server session and its queries (D85)",
    by: [
      '`editor="full"` and a worker serving `lsp`; one that runs no outputs, once the reader turns to the editor (D178)',
      "a query method (`hover`, `inlayHints`)",
    ],
    loads: "active",
    needs: ["playground"],
    entry: "core/features/lsp.ts",
    reach: "page",
  },
  "site-features": {
    holds: "the site's own features (D124): what each one's `load()` gives, checked",
    by: ["`configure({ features })`, on a playground whose `when()` says yes"],
    loads: "active",
    needs: ["playground"],
    entry: "core/site-features.ts",
    reach: "page",
  },
  "editor-extensions": {
    holds: "the site's CodeMirror extensions (D124): their sources resolved and merged",
    by: ["`configure({ editorExtensions })` or the property, with CodeMirror"],
    loads: "active",
    needs: ["editor-basic"],
    entry: "core/editor-extensions.ts",
    reach: "page",
  },
  marks: {
    holds: "the `marks` feature (D117): ranges a site marks or links, and the pointer's",
    by: ['`feature("marks")`, an item with ranges', "a playground with `markers` or `bands` (D90)"],
    loads: "near",
    needs: ["playground"],
    entry: "core/features/marks.ts",
    reach: "page",
  },
  bands: {
    holds: "the bands on the parts of an output (D90): which band a part maps to",
    by: ["`bands` on `<paidia-playground>`, with an output part that maps to a source range"],
    loads: "use",
    needs: ["playground"],
    entry: "view/bands.ts",
    reach: "page",
  },
  "marks-sheet": {
    holds: "the look of bands and of a line diff (D90): `marks.css`, and a diff's line",
    by: [
      "the first band drawn on an output part",
      "`<paidia-output compare>`",
      "an exercise's hints or solution (D172)",
    ],
    loads: "use",
    needs: ["playground"],
    entry: "view/marks-sheet.ts",
    reach: "page",
  },
  "diff-host": {
    holds: "the `diff` attribute (D90): the after text and the marks that come from the signs",
    by: ["`diff` on `<paidia-playground>`"],
    loads: "near",
    needs: ["playground"],
    entry: "element/diff-host.ts",
    reach: "page",
  },
  "marks-places": {
    holds:
      "where the notation of `markers` points in the code as the reader's edits left it (D261), and a line diff",
    by: ['`<paidia-control name="mark">`, `feature("marks")` with a notation for its places'],
    loads: "use",
    needs: ["marks"],
    entry: "core/features/marks.places.ts",
    reach: "page",
  },
  "marks-lines": {
    holds:
      "the `marks` feature's parts on the static code, before the editor is there and with none: the page's marks and deleted lines (D188), what is marked and linked now, on the `plain` field too (D261), and their look",
    by: [
      "a playground with `markers` or a `diff` fence, on every rung but `plain`",
      "ranges marked or linked where no CodeMirror draws them",
    ],
    loads: "near",
    needs: ["marks", "editor-lines"],
    entry: "core/features/marks.lines.ts",
    reach: "page",
  },
  "marks-editor": {
    holds:
      "the `marks` feature's part of the editor (D138): the marked and linked ranges, the pointer's position, and the drawing of the page's marks",
    by: ["the `marks` feature, with an editor above `plain`"],
    loads: "edit",
    needs: ["marks", "editor-basic"],
    entry: "core/features/marks.editor.ts",
    reach: "page",
  },
  notes: {
    holds:
      "the `notes` feature (D96): the notes a build answered, kept where the reader's edits move them, the text after the code and the files beside it in the document, the hover asked again; and its part on the `plain` field and the static code: boxes, highlights, hidden spans (D182)",
    by: ["a playground with `notes` (the attribute, or a fence's flag where the build allows it)"],
    loads: "near",
    needs: ["playground", "editor-lines"],
    entry: "core/features/notes.ts",
    reach: "page",
  },
  "notes-editor": {
    holds:
      "the `notes` feature's part of the editor (D96): boxes after their lines, highlights, hidden spans the cursor steps over, the gutter's numbers past them, the files folded above the code",
    by: ["the `notes` feature, with an editor above `plain`"],
    loads: "edit",
    needs: ["notes", "editor-basic"],
    entry: "core/features/notes.editor.ts",
    reach: "page",
  },
  "notes-button": {
    holds:
      "an author's notes on lines (D206): the numbered button at a line's end on every rung, over the field on `plain`, on the parts fixed beside the code too; the text it opens; the list on paper; their look",
    by: ["a playground with an author's note (`@note:`, or one of the kind `note`)"],
    loads: "near",
    needs: ["notes"],
    entry: "core/features/notes.button.ts",
    reach: "page",
  },
  checks: {
    holds:
      "the `checks` feature (D193): what the page's tests came to, for the snapshot, the event and the state `passed`",
    by: ["a playground with tests, whose package has an output that answers them"],
    loads: "near",
    needs: ["playground"],
    entry: "core/features/checks.ts",
    reach: "page",
  },
  hints: {
    holds:
      "the `hints` feature (D172): an exercise's hints and solution, and what the reader opened of them",
    by: ["a playground with `<template data-hint>` or `<template data-solution>`"],
    loads: "near",
    needs: ["playground"],
    entry: "core/features/hints.ts",
    reach: "page",
  },
  "hidden-region": {
    holds:
      "a region: the line above the code on the `plain` and `none` rungs that unfolds the hidden code before it, and its look (D140, D242)",
    by: ["a setup, or a prelude that is not shown, on the `plain` and `none` rungs"],
    loads: "mount",
    needs: ["playground"],
    entry: "view/hidden-region.ts",
    reach: "page",
  },
  "files-region": {
    holds:
      "a region: the files beside the code above it on the `plain` and `none` rungs, a button per file that shows its text, and their look (D140, D164)",
    by: ["the `notes` feature with files, on the `plain` and `none` rungs"],
    loads: "mount",
    needs: ["playground", "notes"],
    entry: "view/files-region.ts",
    reach: "page",
  },
  "editor-markers": {
    holds:
      "the editor's marks (D90): line and word marks, labels, deleted lines, band colours and the gutter column, mapped through edits",
    by: ["a playground with `markers`, `bands` or a `diff` fence, in an editor above `plain`"],
    loads: "edit",
    needs: ["marks-editor"],
    entry: "core/editor/markers.ts",
    reach: "page",
  },
  diff: {
    holds:
      "the `diff` feature (D90): the line diff of two outputs and the pinned result a compare reads",
    by: ['`feature("diff")`, a `<paidia-output compare>`, the Pin control'],
    loads: "use",
    needs: ["playground"],
    entry: "core/features/diff.ts",
    reach: "page",
  },
  compare: {
    holds: "the view of a compare (D90): two outputs' text, the changes drawn, unified or split",
    by: ["`<paidia-output compare>`"],
    loads: "use",
    needs: ["playground", "diff"],
    entry: "view/compare.ts",
    reach: "page",
  },
  follow: {
    holds:
      "the `follow` feature (D95): an output that follows the cursor produced again where it rests, or at the step position",
    by: ['a package with an output that declares `follow: "cursor"`, once its connection is made'],
    loads: "near",
    needs: ["playground"],
    entry: "core/features/follow.ts",
    reach: "page",
  },
  "follow-editor": {
    holds: "the `follow` feature's part of the editor (D95): each move of the cursor told to it",
    by: [
      "the `follow` feature, once an output that follows the cursor ran, with an editor above `plain`",
    ],
    loads: "active",
    needs: ["follow", "editor-basic"],
    entry: "core/features/follow.editor.ts",
    reach: "page",
  },
  cells: {
    holds: "the `cells` feature (D92, D117): the cells a playground builds on",
    by: ["a playground with a `depends-on` (one with only an `id` is found without it)"],
    loads: "near",
    needs: ["playground"],
    entry: "core/features/cells.ts",
    reach: "page",
  },
  "linked-files": {
    holds:
      "the `linked-files` feature (D262): the text of a file beside the code that another playground makes, its program or what an output of it shows, and the run of that one first",
    by: ["a playground with `notes` and a `<template data-file>` that has `data-from`"],
    loads: "near",
    needs: ["cells", "notes"],
    entry: "core/features/linked-files.ts",
    reach: "page",
  },
  remote: {
    holds:
      "the `remote` feature (D93, D117): the reader's agreement to send code to the site's remote",
    by: ["a playground that names a remote, or whose package has a worker on one"],
    loads: "near",
    needs: ["playground"],
    entry: "core/features/remote.ts",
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
    entry: "core/features/autorun.ts",
    reach: "page",
  },
  preload: {
    holds:
      "the `preload` feature (D175): the page's queue of the playgrounds whose language is made ready ahead of the reader, and each one's turn",
    by: [
      "a playground with `preload` (`files` or `engine`), or `configure({ defaults: { preload } })`",
    ],
    loads: "near",
    needs: ["playground"],
    entry: "core/features/preload.ts",
    reach: "page",
  },
  input: {
    holds:
      "the `input` feature (D91): the values of an output's fields (stdin, argv, options and parameters), handed to every run and kept with the code",
    by: [
      "a playground with `inputs`, beside its package; it acts where an output `takes` input or declares `options` or `params`",
    ],
    loads: "near",
    needs: ["playground"],
    entry: "core/features/input.ts",
    reach: "page",
  },
  argv: {
    holds: "the page's own `argv` as the arguments of a run (D91)",
    by: ["a playground with `argv` and no `inputs`"],
    loads: "near",
    needs: ["playground"],
    entry: "core/features/argv.ts",
    reach: "page",
  },
  canvas: {
    holds: "the `canvas` feature (D203): a running program's canvas, from its request to its view",
    by: [
      "a package with an output that names the canvas's kind, once its connection is made, where the site turned `sandbox.canvas` on",
    ],
    loads: "near",
    needs: ["playground"],
    entry: "core/features/canvas.ts",
    reach: "page",
  },
  "input-live": {
    holds:
      "the `input-live` feature (D97): a running program's request for a line, `snapshot.asking`, `playground-ask`, `answer()`",
    by: [
      "a package whose workers declare the feature `input`, in a variant or for the remote, once its connection is made",
    ],
    loads: "near",
    needs: ["playground"],
    entry: "core/features/input-live.ts",
    reach: "page",
  },
  steps: {
    holds:
      "the `steps` feature (D95): stepping, what the worker still checks, the lines in view, a tag's detail; `snapshot.checked`, `snapshot.checking`",
    by: [
      "a package whose workers declare `steps`, `checking` or `inspect`, in a variant or for the remote, once its connection is made",
    ],
    loads: "near",
    needs: ["playground"],
    entry: "core/features/steps.ts",
    reach: "page",
  },
  stepper: {
    holds:
      "the `steps` feature's part of the editor (D95): the checked code, the checked and checking bars in a gutter of no width, Escape to leave, the lines in view",
    by: ["the `steps` feature, with an editor above `plain`"],
    loads: "edit",
    needs: ["steps", "editor-basic", "stepper-lines"],
    entry: "core/editor/stepper.ts",
    reach: "page",
  },
  "stepper-lines": {
    holds:
      "the `steps` feature's `lines` part (the checked lines on the `plain` field and the static code) and the stepper's sheet",
    by: ["the `steps` feature, on every rung"],
    loads: "mount",
    needs: ["steps"],
    entry: "core/editor/stepper-lines.ts",
    reach: "page",
  },
  "input-line": {
    holds:
      "a region: the line below the output a running program waits on, its End of input button and its layout (D97, D140)",
    by: [
      "a program that asks the reader for a line, unless a listener of `playground-ask` cancelled it",
    ],
    loads: "use",
    needs: ["playground", "input-live"],
    entry: "view/input-line.ts",
    reach: "page",
  },
  "hints-region": {
    holds:
      "a region: the row of Hint and Solution below the code, the open hints, the solution as the lines it changes in the reader's code, and their look (D140, D172)",
    by: [
      "a playground with hints or a solution; where its toolbar names one of the two, once the reader opens one",
    ],
    loads: "near",
    needs: ["playground", "hints", "marks-sheet"],
    entry: "view/hints-region.ts",
    reach: "page",
  },
  "input-fields": {
    holds:
      "a region: the fields of an output that asks for input up front (a text area, a line, radio groups, lists) and their layout (D140)",
    by: [
      "a playground with `inputs` that shows outputs, beside its package; drawn once the selected output declares input",
    ],
    loads: "mount",
    needs: ["playground", "input"],
    entry: "view/input-fields.ts",
    reach: "page",
  },
  "control-copy": {
    holds:
      "the Copy control (D91, D143): the code, or an output's text (`itemsToText`), on the clipboard",
    by: [
      '`copy` in a toolbar, `<paidia-control name="copy">`, `command="--copy"`',
      '`<paidia-control name="copy" output="…">`: the output\'s text',
    ],
    loads: "use",
    needs: ["playground"],
    entry: "core/controls/copy.ts",
    reach: "page",
  },
  "control-download": {
    holds:
      "the Download control (D91, D194): the project as a store-only ZIP (`zip.ts`, CRC-32), or what an output holds to save",
    by: ['`download` in a toolbar, `<paidia-control name="download">`, `command="--download"`'],
    loads: "use",
    needs: ["playground"],
    entry: "core/controls/download.ts",
    reach: "page",
  },
  "control-share": {
    holds: "the Share control (D191): the link that carries the code, copied or in the share sheet",
    by: ['`share` in a toolbar, `<paidia-control name="share">`, `command="--share"`'],
    loads: "use",
    needs: ["playground"],
    entry: "core/controls/share-link.ts",
    reach: "page",
  },
  "control-check": {
    holds: "the Check control of an exercise with tests (D193, D130)",
    by: [
      'a playground with tests, `check` in a toolbar, `<paidia-control name="check">`, `command="--check"`',
    ],
    loads: "near",
    needs: ["playground"],
    entry: "core/controls/check.ts",
    reach: "page",
  },
  "control-exercise": {
    holds: "the Hint and Solution controls of an exercise (D172, D130)",
    by: [
      'a playground with hints or a solution, `hint` or `solution` in a toolbar, `<paidia-control name="hint">`, `command="--hint"` or `command="--solution"`',
    ],
    loads: "near",
    needs: ["playground"],
    entry: "core/controls/exercise.ts",
    reach: "page",
  },
  "control-expand": {
    holds: "the Expand control (D173): its two labels, and the press that the view answers",
    by: ['`expand` in a toolbar, `<paidia-control name="expand">`, `command="--expand"`'],
    loads: "use",
    needs: ["playground"],
    entry: "core/controls/expand.ts",
    reach: "page",
  },
  "control-mark": {
    holds: "the `mark` control (D261): a phrase of the text that marks its place in the code",
    by: ['`<paidia-control name="mark">`'],
    loads: "use",
    needs: ["playground", "marks-places"],
    entry: "core/controls/mark.ts",
    reach: "page",
  },
  "control-pin": {
    holds: "the Pin control (D90, D130): the result an output has now, to compare later ones with",
    by: ['`pin` in a toolbar, `<paidia-control name="pin">`'],
    loads: "use",
    needs: ["playground"],
    entry: "core/controls/pin.ts",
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
    entry: "core/controls/server.ts",
    reach: "page",
  },
  "control-session": {
    holds: "the Reset session and Run all again controls (D98, D130)",
    by: [
      'the session chip, `reset-session` or `rerun-session` in a toolbar, `<paidia-control name="reset-session">`, `command="--reset-session"` or `command="--rerun-session"`',
    ],
    loads: "use",
    needs: ["playground"],
    entry: "core/controls/session-reset.ts",
    reach: "page",
  },
  "control-steps": {
    holds: "the Step back, Step and Step to cursor controls (D95, D130)",
    by: [
      '`step-back`, `step` or `step-to` in a toolbar, `<paidia-control name="step">`, `command="--step"`, or their keys (Alt+P, Alt+N, Alt+Enter) in an editor',
    ],
    loads: "use",
    needs: ["playground"],
    entry: "core/controls/stepping.ts",
    reach: "page",
  },
  "control-history": {
    holds: "the Undo and Redo controls (D171, D130): the editor's own steps",
    by: [
      '`undo` or `redo` in a toolbar, `<paidia-control name="undo">`, `command="--undo"` or `command="--redo"`',
    ],
    loads: "use",
    needs: ["playground"],
    entry: "core/controls/undo-redo.ts",
    reach: "page",
  },
  "control-undo": {
    holds:
      "the Undo reset control (D171, D130), which takes Reset's place while a Reset can be undone",
    by: [
      'a Reset that replaced the reader\'s text, `undo-reset` in a toolbar, `<paidia-control name="undo-reset">`, `command="--undo-reset"`',
    ],
    loads: "use",
    needs: ["playground"],
    entry: "core/controls/undo-reset.ts",
    reach: "page",
  },
  "control-wrap": {
    holds: "the Wrap lines control (D191)",
    by: ['`wrap` in a toolbar, `<paidia-control name="wrap">`, `command="--wrap"`'],
    loads: "use",
    needs: ["playground"],
    entry: "core/controls/wrap.ts",
    reach: "page",
  },
  examples: {
    holds: "the `examples` feature (D117): the package's example programs",
    by: ['the examples menu, `feature("examples")`, a program that names an example (D263)'],
    loads: "active",
    needs: ["playground"],
    entry: "core/features/examples.ts",
    reach: "page",
  },
  "storage-codec": {
    holds: "the stored program's format, the storage adapters and the share link's codec (D105)",
    by: ["the `storage` or `share` feature"],
    loads: "active",
    needs: ["playground"],
    entry: "core/storage.ts",
    reach: "page",
  },
  stored: {
    holds: "the `storage` feature (D117): the reader's edits kept in the page's storage",
    by: ["a playground that names a `storage`"],
    loads: "active",
    needs: ["playground", "storage-codec"],
    entry: "core/features/stored.ts",
    reach: "page",
  },
  share: {
    holds: "the `share` feature (D117): a program in the page's URL",
    by: ["a playground with `share`"],
    loads: "active",
    needs: ["playground", "storage-codec"],
    entry: "core/features/share.ts",
    reach: "page",
  },
  session: {
    holds:
      "the `session` feature (D98): playgrounds of one session share the worker's environment, in the order they run",
    by: ["a playground with `session`"],
    loads: "near",
    needs: ["playground"],
    entry: "core/features/session.ts",
    reach: "page",
  },
  "session-chip": {
    holds:
      "a region: the session chip at the end of the toolbar, its runs, Reset session, why it ended (D98, D140)",
    by: ["a playground with `session`, once its feature is in"],
    loads: "use",
    needs: ["playground"],
    entry: "view/session-chip.ts",
    reach: "page",
  },
  "full-window": {
    holds:
      "the playground in the browser's top layer, its layout there, and the page behind it inert (D173)",
    by: ["a press of the `expand` control"],
    loads: "use",
    needs: ["playground"],
    entry: "view/full-window.ts",
    reach: "page",
  },
  markdown: {
    holds: "`marked`: a server's Markdown as HTML",
    by: [
      'a Markdown answer to a hover, completion or `inspect`, an author\'s note or a hint that the reader opens, unless `configure({ sandbox: { markup: "text" } })`',
    ],
    loads: "use",
    needs: [],
    entry: "marked",
    reach: "page",
  },
  "editor-vim": {
    holds: "Vim's key bindings",
    by: ['`keymap="vim"`', "the keymap control"],
    loads: "use",
    needs: ["editor-basic"],
    entry: "@replit/codemirror-vim",
    reach: "page",
  },
  engine: {
    holds:
      "the engine (D141): its files, workers, runs and restarts, the peer, the router, and the sandbox frame's launch",
    by: [
      "when a playground first starts (Run, Activate, the editor's server, `autorun`)",
      "the pointer or the focus on a control that starts the workers",
      "with `ahead`, behind the page",
    ],
    loads: "active",
    needs: ["playground"],
    entry: "kernel/engine/start.ts",
    reach: "kernel",
  },
  ahead: {
    holds:
      "what makes a language ready ahead of the reader (D175): its files, fetched behind the page and kept until the start, and its engine, started and waiting",
    by: [
      "a playground with `preload`, behind the page",
      'a script\'s `preload("files" | "engine")`',
    ],
    loads: "active",
    needs: ["engine"],
    entry: "kernel/engine/early.ts",
    reach: "kernel",
  },
  unpack: {
    holds:
      "the script that unpacks a package's files stored as brotli (D19), with brotli's decoder as WebAssembly, for a worker of a sandbox frame",
    by: ["a language package with such a file"],
    loads: "active",
    needs: ["engine"],
    entry: "kernel/brotli/unpacker.ts",
    reach: "kernel",
  },
  "launch-remote": {
    holds:
      "the launcher of a worker on the site's remote (D93), and what the engine does only for workers there: it asks for one that the remote took away once more (D226), and lets one that nobody uses sleep (D240)",
    by: ["`configure({ remotes })` and a worker with `remote`"],
    loads: "active",
    needs: ["engine"],
    entry: "kernel/launch-remote.ts",
    reach: "kernel",
  },
  "sandbox-network": {
    holds:
      "the `network` switch's page side (D119): the frame documents made for the site's list, and the policy each must report",
    by: ["`configure({ sandbox: { network } })`, built by `paidia site --network`"],
    loads: "active",
    needs: ["playground"],
    entry: "sandbox/network/page.ts",
    reach: "kernel",
  },
  "sandbox-renderers": {
    holds:
      "the `renderers` switch's page side (D119): which site packages' own renderers the package index hands out",
    by: ["`configure({ sandbox: { renderers } })`, built by `paidia site --renderers`"],
    loads: "active",
    needs: ["playground"],
    entry: "sandbox/renderers/page.ts",
    reach: "kernel",
  },
  "sandbox-canvas": {
    holds:
      "the `canvas` switch's page side (D203): what runs in the frame of a program's canvas, and the check of what that frame says",
    by: ['a program that asks for a canvas, when `configure({ sandbox: { canvas: "on" } })`'],
    loads: "item",
    needs: ["playground"],
    entry: "sandbox/canvas/page.ts",
    reach: "kernel",
  },
  "sandbox-markup": {
    holds:
      "the `markup` switch's page side (D122): a server's Markdown shown as the text it is, in place of `marked`",
    by: ['Markdown to show, when `configure({ sandbox: { markup: "text" } })`'],
    loads: "use",
    needs: [],
    entry: "sandbox/markup/page.ts",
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
    entry: "sandbox/autorun/page.ts",
    reach: "kernel",
  },
  "sandbox-threads": {
    holds:
      "the `threads` switch's page side (D160): a frame whose workers share memory, opened for a variant that needs threads, and the check that they do",
    by: [
      'a package with a variant that needs threads, unless `configure({ sandbox: { threads: "off" } })`',
    ],
    loads: "active",
    needs: ["playground"],
    entry: "sandbox/threads/page.ts",
    reach: "kernel",
  },
  dagre: {
    holds: "dagre: the layout of a graph item",
    by: ["a graph item without positions"],
    loads: "item",
    needs: [],
    entry: "@dagrejs/dagre",
    reach: "page",
  },
  index: {
    holds: "`@paidia/core/element`: the classes without defining them, `configure`, `upgrade()`",
    by: ["a page's script that imports `index.js`"],
    loads: "parse",
    needs: [],
    entry: "element/index.ts",
    file: "index.js",
    reach: "kernel",
  },
  highlight: {
    holds:
      "`highlight()` and `highlightRanges()` for a page (`highlight.js`): no engine, no translator",
    by: ["a page's import of the element's `highlight.js`"],
    loads: "parse",
    needs: [],
    entry: "element/highlight.ts",
    file: "highlight.js",
    reach: "page",
  },
  "highlight-build": {
    holds:
      "`@paidia/core/highlight`, for a build or a bundler: the same, and the `Highlighter` that colours code at build time, translating a grammar's patterns itself (D121)",
    by: ["a page's script that imports `highlight-build.js`"],
    loads: "parse",
    needs: [],
    entry: "element/highlight-build.ts",
    file: "highlight-build.js",
    reach: "page",
  },
  "items-api": {
    holds: "`@paidia/core/items`: items checked and printed, no DOM",
    by: ["a page's script that imports `items.js`"],
    loads: "parse",
    needs: ["define"],
    entry: "element/items-api.ts",
    file: "items.js",
    reach: "page",
  },
  "highlight-sheet": {
    holds: "the colours of `highlight()`'s HTML",
    by: ["the page's `<link>`"],
    loads: "parse",
    needs: [],
    entry: "view/playground.css",
    file: "playground.css",
    reach: "data",
  },
  loader: {
    holds:
      "`defineFrom()`: the elements from a CDN, every file checked by hash (D88), its script elements typed by the `paidia-loader` Trusted Types policy (D122)",
    by: ["the page's script"],
    loads: "parse",
    needs: [],
    entry: "element/loader.ts",
    file: "loader.js",
    reach: "kernel",
  },
  embed: {
    holds: "the one-script embed: the loader with the chunk table inside (D88), in `cdn/`",
    by: ["the page's script"],
    loads: "parse",
    needs: [],
    entry: "element/embed.ts",
    file: "../embed.js",
    reach: "kernel",
  },
  "embed-frame": {
    holds:
      "the framed embed's client: a frame of a built directory's `embed/` page and its calls (D101), in `cdn/`",
    by: ["the framing page's script"],
    loads: "parse",
    needs: [],
    entry: "element/embed-frame.ts",
    file: "../embed-frame.js",
    reach: "page",
  },
  "embed-page": {
    holds:
      "the framed embed's page script: a playground from the URL's fragment, its parent's calls (D101), in `cdn/`",
    by: ["`embed/index.html` of a built directory"],
    loads: "parse",
    needs: [],
    entry: "element/embed-page.ts",
    file: "../embed-page.js",
    reach: "page",
  },
  pack: {
    holds:
      "a pack's code: the import map of the modules it carries, and the files of its languages (D251); in `cdn/`, for `paidia pack` to write into the script that a page loads",
    by: ["the script that `paidia pack` wrote"],
    loads: "parse",
    needs: [],
    entry: "element/pack.ts",
    file: "../pack.js",
    reach: "page",
  },
} as const satisfies Record<string, ModuleSpec>;

export type ModuleName = keyof typeof MODULES;

export interface Configuration {
  /** The page. */
  page: string;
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
    asserts: "no script is requested",
  },
  "below-fold": {
    page: "two playgrounds three viewports below the top",
    asserts: "nothing but `define` is fetched until a playground comes near (D110)",
  },
  upgrade: {
    page: "one script with `data-upgrade`, blocks three viewports below the top",
    asserts: "nothing but `define` and `upgrade` is fetched until a block comes near (D110)",
  },
  run: {
    page: '`editor="none"`, code coloured by the build',
    asserts:
      "no editor chunk, no highlighter chunk before a code item, and, for a package that prints text, no item view, notice or toolbar chunk (D118, D126); a package with a worker per role fetches only the `outputs` worker's files (D113)",
  },
  "run-click": {
    page: '`run` with `load="click"` and the Run that a build draws',
    asserts:
      "nothing but `define` is fetched until the press, and that first press prints the output (D230)",
  },
  parts: {
    page: '`run` and a `<paidia-control name="run">` beside the playground',
    asserts: "the control's chunk is the one file more than `run` fetches (D118)",
  },
  "readonly-none": {
    page: '`editor="none"` and `<paidia-control name="edit">`, which clears `readonly` and raises the rung',
    asserts: "no editor chunk before Edit; Edit loads it once; the code's box does not move (D106)",
  },
  plain: {
    page: '`editor="plain"`, code coloured by the build',
    asserts:
      "the field's chunk, no CodeMirror chunk and no highlighter chunk; the code's box does not move (D120)",
  },
  basic: {
    page: '`editor="basic"`, a language with a server',
    asserts:
      "no session, completion, lint or `marked` chunk; the highlighter chunk loads and, for a compiled grammar, the translator chunk does not (D121); a package with a worker per role fetches no file only its `lsp` worker lists (D113, D114)",
  },
  full: {
    page: "the default, a language with a server",
    asserts:
      "a package with a worker per role fetches the files only its `lsp` worker lists once the reader clicks into the code, not with Run (D178)",
  },
  headless: {
    page: "`createModel` and one run, bundled by Vite, in a page",
    asserts: "",
  },
  embed: {
    page: '`editor="basic"` by `embed.js` from a second origin, inline frame, a host with no headers',
    asserts: "",
  },
  wrappers: {
    page: "React, Preact, Vue, Svelte, Solid and Angular, rendered on a server and hydrated, on `full`; its size is paidia's bytes (the element's files and the wrapper's module), not the framework's or the page's",
    asserts: "",
  },
} as const satisfies Record<string, Configuration>;

export type ConfigurationName = keyof typeof CONFIGURATIONS;
