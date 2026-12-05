/**
 * The elements' public API as documentation data (docs/plan.md D69): the one
 * source of `docs/elements.md` and of the Custom Elements Manifest
 * (`custom-elements.json`, which editors and documentation tools read). The
 * generators in `packages/adapters/gen` print the wrappers, the JSX and framework
 * types and the editors' data from it too (D87). `api.test.ts` holds the names
 * equal to what `specs.ts` implements and every committed file equal to what is
 * printed:
 *
 *   node packages/adapters/gen/write.ts --write
 */
import { ALL, plainOf } from "../core/tokens.ts";
import { paidiaPlayground, paidiaItems, paidiaOutput } from "./specs.ts";

export interface Member {
  name: string;
  /** TypeScript type of a property, or the signature of a method. */
  type: string;
  description: string;
}

export interface ElementApi {
  tag: string;
  className: string;
  summary: string;
  attributes: Member[];
  properties: Member[];
  methods: Member[];
  events: Member[];
  /** `:state()` names. */
  states: Member[];
  /** `::part()` names (docs/plan.md D76). */
  parts: Member[];
  /** Named slots a page fills with its own content (D106). */
  slots: Member[];
  /** Values of `commandfor` buttons' `command`. */
  commands: Member[];
}

const m = (name: string, type: string, description: string): Member => ({
  name,
  type,
  description,
});

const MESSAGES_DOC =
  "Texts for this element only, over the page's catalogues: a partial `Messages` (`{ run: \"Go\" }`). The language is the element's own `lang`, else an ancestor's across shadow roots, else `<html lang>`, else English (docs/styling.md, strings).";

const LOAD_DOC =
  "When the element loads its code (docs/plan.md D110): `visible` (the default) when it comes within one viewport of the visible area, `idle` when the browser is idle, `click` on the first pointer, focus or key in it, `eager` at once. Until then the page's own markup shows. A method, setting a property it owns, or an element that needs it (a view of it, a cell built on it) loads it at once.";

/** The parts every element's items have (docs/plan.md D76). */
const itemParts = (): Member[] => [
  m("item", "", "One item's container."),
  m("item-text", "", "A plain text item."),
  m("item-ansi", "", "Text with terminal colours."),
  m("item-code", "", "A highlighted code item."),
  m("item-tree", "", "A tree."),
  m("item-table", "", "A table."),
  m("item-diagnostics", "", "A list of diagnostics."),
  m("item-verdicts", "", "A list of verdicts."),
  m("item-graph", "", "A graph, drawn as SVG."),
  m("item-svg", "", "An SVG image."),
  m("item-custom", "", "An item the language's renderer draws."),
  m("actions", "", "The row of an item's action buttons."),
  m("action", "", "An item's action button."),
  m("graph-save", "", "A graph's download button."),
];

export const API: ElementApi[] = [
  {
    tag: "paidia-playground",
    className: "PaidiaPlayground",
    summary:
      'An editor for one language with a toolbar and its outputs. The code is a `<pre><code>` child (the static view: text a reader and a crawler have with scripts off, which `static.css` draws in the editor\'s box and the element never changes), the `<pre>` before it with `attach`, a `<template data-code>` or plain text; a `class="language-x"` on the `<code>` names the language. Its other children are templates for `setup`, `prelude`, `tests` and `example`s (`<template data-setup>`, …). It makes a model (`playground`) that the other two elements can show.',
    attributes: [
      m("language", "string", "The language package: a name from the package index, or an alias."),
      m(
        "base",
        "string",
        "Where the packages are served from; the default is beside the built element.",
      ),
      m(
        "scope",
        "string",
        "Playgrounds share one engine (one loaded runtime and language server) only when their language, base and scope are equal; with no scope, all of a language's playgrounds on the page share it. A scope shares no definitions: every run is a fresh program that sees neither another run nor another playground's code. Give playgrounds whose authors do not trust each other different scopes (docs/plan.md D63).",
      ),
      m(
        "remote",
        "string",
        'Where the code runs beside the browser: `off`, or the name of a remote the site set in `configure({ remotes })` (a playground with no `remote` uses the site\'s `default` one, if it has one). Only a name: a URL, or a name the site does not have, is the error `remote-unknown`. The code goes to the remote only after the reader agrees, in a notice that names its host, unless the site set `sandbox.consent` to `"site"` (docs/plan.md D93).',
      ),
      m("chrome", "string", "`none` is the editor alone, with no toolbar, tabs or outputs."),
      m(
        "tabs",
        "string",
        "The outputs the tabs show: ids separated by spaces, `all` (default) or `none`.",
      ),
      m(
        "live",
        "string",
        "Which outputs follow the code: `shown` (default), `all`, `none`, or ids.",
      ),
      m(
        "toolbar",
        "string",
        "The toolbar's items, from `run stop reset examples keymap`, separated by spaces.",
      ),
      m(
        "readonly",
        "boolean",
        "The reader cannot edit. Live: the editor keeps its selection, scroll position and undo history.",
      ),
      m(
        "editor",
        "string",
        "How much editor there is: `none` keeps the page's `<pre>` and downloads no editor (read-only is implied), `basic` is CodeMirror alone, `full` (the default) adds the language server's diagnostics, hover, completion and the rest, as a chunk of its own. Live: raising it loads what it needs then, lowering it keeps the text (docs/plan.md D114).",
      ),
      m("keymap", "string", "`vim` for Vim's key bindings; otherwise the default."),
      m(
        "start",
        "string",
        "`edit` or `focus` starts the language server on the reader's first edit or focus, not only on Run.",
      ),
      m("label", "string", "The accessible name of the editor."),
      m(
        "depends-on",
        "string",
        "The `id`s of the playgrounds, in the same root and the same language, whose code comes before this one's: ids separated by spaces. A cell's document is its dependencies' documents (each with its own setup and prelude, and what it depends on, in order, each once), then its own setup, prelude and code. Running this playground runs them all in the one document; the editor shows them folded and read-only with the prelude, the toolbar links to them, and a change in one marks this one's outputs stale. A cycle, another language or an id with no playground fails a run with `dependency-cycle`, `dependency-language` or `dependency-missing` (docs/plan.md D92).",
      ),
      m(
        "disable",
        "string",
        "Editor features to turn off, separated by spaces: `semantic-tokens`, `signature-help`, `inlay-hints`, `completion`, `hover`.",
      ),
      m(
        "share",
        "string",
        "A name under which `#<name>=…` in the address pre-fills this playground.",
      ),
      m(
        "storage",
        "string",
        "Where edits are kept: `none` (default), `local`, `session`, `indexeddb`.",
      ),
      m(
        "storage-key",
        "string",
        "The key edits are kept under; by default the page and the share name.",
      ),
      m("run-timeout", "number", "Milliseconds before a run is stopped."),
      m(
        "precompute",
        "boolean",
        "Outputs computed at build time are in a `<template data-outputs>`.",
      ),
      m(
        "attach",
        "boolean",
        "The code is the `<pre>` just before this element, which has no children. The `<pre>` stays in the page, shown until the editor mounts, then hidden.",
      ),
      m(
        "unstyled",
        "boolean",
        "Leaves out the default look of this element and its editor; what function needs stays (docs/styling.md).",
      ),
      m("load", "string", LOAD_DOC),
    ],
    properties: [
      m("code", "string", "The program."),
      m("setup", "string", "Code run before the program, not shown."),
      m("prelude", "string", "Code shown before the program."),
      m("tests", "string", "Checks run with the program."),
      m("examples", "Example[]", "The page's own examples; the package's are `packageExamples()`."),
      m("live", "Live", "As the attribute."),
      m("storage", "StorageOption", "As the attribute."),
      m("messages", "MessageOverrides | undefined", MESSAGES_DOC),
      m(
        "playground",
        "Playground | undefined",
        "The model; undefined until the element has made it.",
      ),
      m("state", "PlaygroundState", "`engine`, `server`, `editor`: `loading` before the chunk."),
      m("outputs", "OutputInfo[]", "The package's outputs."),
      m("diagnostics", "Diagnostic[]", "The language server's current diagnostics."),
      m("selection", "Range | undefined", "The editor's selection."),
      m("marked", "Range[]", "Ranges marked with `mark()`."),
      m("linked", "Range[]", "Ranges linked to a hovered item."),
      m("ready", "Promise<void>", "Settles when the model is made and its stored code loaded."),
      m("language", "string", "As the attribute."),
      m("base", "string", "As the `base` attribute."),
      m("scope", "string", "As the `scope` attribute."),
      m("remote", "string", "As the `remote` attribute."),
      m("chrome", "string", "As the `chrome` attribute."),
      m("tabs", "string", "As the `tabs` attribute."),
      m("toolbar", "string", "As the `toolbar` attribute."),
      m("keymap", "string", "As the `keymap` attribute."),
      m("start", "string", "As the `start` attribute."),
      m("label", "string", "As the `label` attribute."),
      m("dependsOn", "string", "As the `depends-on` attribute."),
      m("disable", "string", "As the `disable` attribute."),
      m("share", "string", "As the `share` attribute."),
      m("precompute", "boolean", "As the `precompute` attribute."),
      m("readOnly", "boolean", "As the `readonly` attribute."),
      m("editor", "string", "As the `editor` attribute."),
      m("storageKey", "string", "As the `storage-key` attribute."),
      m("runTimeout", "number", "As the `run-timeout` attribute."),
      m("unstyled", "boolean", "As the `unstyled` attribute."),
      m("attach", "boolean", "As the `attach` attribute."),
      m("load", "string", "As the `load` attribute."),
    ],
    methods: [
      m(
        "run",
        "(output?: string | string[], options?: RunOptions) => Promise<RunInfo>",
        "Runs, and resolves with the run's result.",
      ),
      m(
        "act",
        "(output: string, item: number, action: string) => Promise<void>",
        "An item's action (a proof step, for example).",
      ),
      m("activate", "() => Promise<void>", "Starts the engine and the editor now."),
      m("insertText", "(text: string) => Promise<boolean>", "Inserts at the cursor."),
      m("hover", "(offset: number) => Promise<Hover | null>", "The language server's hover."),
      m(
        "inlayHints",
        "(range?: RangeInput) => Promise<InlayHint[]>",
        "The language server's inlay hints.",
      ),
      m("reset", "() => Promise<void>", "Restores the original code."),
      m(
        "shareLink",
        "() => Promise<string>",
        "An address that pre-fills the playground with the code.",
      ),
      m("flush", "() => Promise<void>", "Writes the code to storage now."),
      m("clearStored", "() => Promise<void>", "Forgets the stored code."),
      m(
        "openKey",
        "(key: string) => Promise<void>",
        "Switches to the code stored under another key.",
      ),
      m("packageExamples", "() => Promise<Example[]>", "The package's examples."),
      m("mark", "(ranges: RangeInput[]) => void", "Marks ranges of the code."),
      m("link", "(ranges: RangeInput[]) => void", "Links ranges as an item does."),
      m(
        "seed",
        "(snapshot: RunSnapshot) => void",
        "Shows an output from outside: one a build computed.",
      ),
      m("stop", "() => void", "Stops a run."),
      m("cancel", "() => void", "Cancels pending work."),
      m("applyChanges", "(changes: Change[]) => void", "Applies remote changes to the code."),
      m("focus", "(options?: FocusOptions) => void", "Focuses the editor."),
      m("output", "(id: string) => RunInfo", "An output's last result: idle until it ran."),
      m("isLive", "(id: string) => boolean", "Whether the output follows the code."),
      m(
        "isStale",
        "(id: string) => boolean",
        "Whether the output shows an earlier version of the code.",
      ),
      m(
        "tokens",
        "() => Token[]",
        "The grammar's tokens of the code: empty until the highlighter has loaded; the first call starts it and `playground-state` listeners hear when it is there.",
      ),
      m("progressOf", "(id: string) => Progress", "An output's progress."),
    ],
    events: [
      m("playground-change", "{ changes, code, by }", "The code changed; `by` is who changed it."),
      m("playground-state", "PlaygroundState", "The engine, server or editor changed state."),
      m("playground-items", "ItemsDetail", "An output's items changed."),
      m("playground-diagnostics", "Diagnostic[]", "The diagnostics changed."),
      m("playground-link", "{ ranges }", "Ranges were linked or unlinked."),
    ],
    states: [
      m(
        "static",
        "",
        "The page's own `<pre>` is the view: the element has not mounted its toolbar and editor.",
      ),
      m("mounted", "", "The toolbar and the editor are drawn; the page's `<pre>` is hidden."),
      m("loading", "", "The package is loading."),
      m("failed", "", "The package or the engine failed."),
      m("idle", "", "The package is loaded; the engine has not started."),
      m("activating", "", "The engine is loading or starting."),
      m("ready", "", "The engine is ready."),
      m("restarting", "", "The engine is restarting."),
      m("running", "", "A run is in progress."),
      m(
        "busy",
        "",
        "The status indicator is showing activity: a download, a start or a run that has lasted past its short delay (a quick one never sets it).",
      ),
      m(
        "problem",
        "",
        "The status indicator shows a failure: the package, the engine or the language server failed, or a run failed or timed out.",
      ),
      m("stale", "", "An output shows an earlier version of the code."),
      m("server-starting", "", "The language server is starting."),
      m("server-ready", "", "The language server is ready."),
      m("fallback", "", "A fallback variant of the package runs."),
      m("edited", "", "The code differs from the original."),
    ],
    parts: [
      m(
        "root",
        "",
        "The outer container: restyle or re-lay it out here (`display: grid` puts the editor and the output side by side).",
      ),
      m("toolbar", "", "The toolbar."),
      m("language", "", "The language's name in the toolbar."),
      m(
        "indicator",
        "",
        "The status indicator beside Run: a box that is always there and never changes the toolbar's size. Empty when idle. Its name and tooltip are the status words.",
      ),
      m("indicator-track", "", "The indicator's ring behind the arc."),
      m("indicator-arc", "", "The indicator's arc: the fraction downloaded, or a turning quarter."),
      m("indicator-cross", "", "The indicator's mark for a failure."),
      m("run", "", "The Run button."),
      m("run-label", "", "Run's label (`Run`, or `Activate`)."),
      m("run-size", "", "What follows Run's label before the first press: the download's size."),
      m("stop", "", "The Stop button, while a run is in progress."),
      m("stop-label", "", "Stop's label."),
      m("reset", "", "The Reset button."),
      m("reset-label", "", "Reset's label."),
      m("examples", "", "The examples menu."),
      m("keymap", "", "The Vim keys checkbox and its label."),
      m("note", "", "A note in the toolbar (`JavaScript fallback`)."),
      m(
        "status",
        "",
        "A line below the code: why the package, the engine or the language server failed. Everything else is the indicator's.",
      ),
      m("editor", "", "The box that holds the editor, or the static code before the editor loads."),
      m(
        "editor-view",
        "",
        "CodeMirror's own box, inside the editor: the editor's background and border.",
      ),
      m("editor-scroller", "", "The editor's scrolling area, gutters and lines."),
      m("editor-content", "", "The editor's lines."),
      m("editor-gutters", "", "The editor's gutters."),
      m("editor-line-numbers", "", "The line numbers' column."),
      m("editor-tooltip", "", "A tooltip: hover, diagnostics, completion."),
      m(
        "prelude-toggle",
        "",
        "The button that folds the prelude and the code of the cells this one builds on.",
      ),
      m(
        "uses",
        "",
        'The toolbar\'s "Uses" label that links to the cells this one builds on (`depends-on`).',
      ),
      m("uses-link", "", "One of those links."),
      m("tabs", "", "The row of tabs."),
      m("tab", "", "One tab."),
      m("output", "", "The selected output."),
      m("placeholder", "", "The text in an output that has not run."),
      ...itemParts(),
    ],
    slots: [
      m("toolbar", "", "Your own controls, at the end of the toolbar."),
      m(
        "run-icon",
        "",
        "An icon or any content before Run's label. Run keeps its name and tooltip.",
      ),
      m("run-label", "", "Replaces Run's label with your own content; the name stays the words."),
      m("stop-icon", "", "An icon before Stop's label."),
      m("stop-label", "", "Replaces Stop's label."),
      m("reset-icon", "", "An icon before Reset's label."),
      m("reset-label", "", "Replaces Reset's label."),
    ],
    commands: [
      m("--run", "", "Runs."),
      m("--activate", "", "Activates."),
      m("--stop", "", "Stops."),
      m("--reset", "", "Resets."),
    ],
  },
  {
    tag: "paidia-output",
    className: "PaidiaOutput",
    summary:
      "Shows one output of a `paidia-playground`, anywhere on the page. It finds the playground by `for` (an id in the same tree) or by its `playground` property.",
    attributes: [
      m("for", "string", "The id of the `paidia-playground` to show."),
      m("output", "string", "The output to show; the first by default."),
      m("controls", "boolean", "A run button and the status."),
      m("chrome", "string", "`full` or `none`."),
      m("unstyled", "boolean", "Leaves out the default look; what function needs stays."),
      m("load", "string", LOAD_DOC),
    ],
    properties: [
      m("playground", "Playground | Element", "The model or its element."),
      m("messages", "MessageOverrides | undefined", MESSAGES_DOC),
      m("snapshot", "RunInfo", "What is shown."),
      m("htmlFor", "string", "As `for`."),
      m("output", "string", "As the attribute."),
      m("controls", "boolean", "As the attribute."),
      m("chrome", "string", "As the attribute."),
      m("unstyled", "boolean", "As the attribute."),
      m("load", "string", "As the attribute."),
    ],
    methods: [],
    events: [
      m("playground-bind", "{ playground }", "It found, or lost, its model."),
      m("playground-render", "{ width, height }", "Its content's size changed."),
    ],
    states: [
      m("bound", "", "It has a model."),
      m("stale", "", "It shows an earlier version of the code."),
      m("seeded", "", "It shows a seeded output."),
    ],
    parts: [
      m("root", "", "The outer container."),
      m("output", "", "The output."),
      m("toolbar", "", "The toolbar, with `controls`."),
      m("title", "", "The output's title in the toolbar."),
      m("indicator", "", "The status indicator in the toolbar, with `controls`."),
      m("indicator-track", "", "The indicator's ring behind the arc."),
      m("indicator-arc", "", "The indicator's arc."),
      m("indicator-cross", "", "The indicator's mark for a failure."),
      m("run", "", "The Run button."),
      m("run-label", "", "Run's label."),
      m("refresh", "", "The Refresh button of an output that runs on demand."),
      m("refresh-label", "", "Refresh's label."),
      m("stop", "", "The Stop button, while a run is in progress."),
      m("stop-label", "", "Stop's label."),
      m("status", "", "A line of status: why a run failed or timed out."),
      m("placeholder", "", "The text in an output that has not run."),
      ...itemParts(),
    ],
    slots: [
      m("run-icon", "", "An icon or any content before Run's label."),
      m("run-label", "", "Replaces Run's label; its name stays the words."),
      m("refresh-icon", "", "An icon before Refresh's label."),
      m("refresh-label", "", "Replaces Refresh's label."),
      m("stop-icon", "", "An icon before Stop's label."),
      m("stop-label", "", "Replaces Stop's label."),
    ],
    commands: [],
  },
  {
    tag: "paidia-items",
    className: "PaidiaItems",
    summary:
      "Draws output items: of a `paidia-playground` (by `for`), or the ones it is given in `items` or `snapshot`, with no model at all.",
    attributes: [
      m("for", "string", "The id of the `paidia-playground` to show."),
      m("output", "string", "The output to show."),
      m("chrome", "string", "`full` or `none`."),
      m("readonly", "boolean", "Items offer no actions."),
      m("language", "string", "The language whose renderers draw the items, with no playground."),
      m("base", "string", "Where the packages are served from."),
      m("unstyled", "boolean", "Leaves out the default look; what function needs stays."),
      m("load", "string", LOAD_DOC),
    ],
    properties: [
      m("playground", "Playground | Element", "The model or its element."),
      m("messages", "MessageOverrides | undefined", MESSAGES_DOC),
      m("snapshot", "RunInfo", "What to draw."),
      m("items", "Item[]", "What to draw, as bare items."),
      m("htmlFor", "string", "As `for`."),
      m("output", "string", "As the attribute."),
      m("chrome", "string", "As the attribute."),
      m("readOnly", "boolean", "As the `readonly` attribute."),
      m("language", "string", "As the attribute."),
      m("base", "string", "As the attribute."),
      m("unstyled", "boolean", "As the attribute."),
      m("load", "string", "As the attribute."),
    ],
    methods: [],
    events: [
      m("playground-bind", "{ playground }", "It found, or lost, its model."),
      m("playground-render", "{ width, height }", "Its content's size changed."),
    ],
    states: [
      m("empty", "", "There is nothing to draw."),
      m("bound", "", "It has a model."),
      m("live", "", "Its output follows the code."),
      m("stale", "", "It shows an earlier version of the code."),
    ],
    parts: [
      m("root", "", "The outer container."),
      m("items", "", "The list of items."),
      ...itemParts(),
    ],
    slots: [],
    commands: [],
  },
];

/** The names `specs.ts` implements for a tag, by kind. */
export function implemented(tag: string) {
  const spec = [paidiaPlayground, paidiaOutput, paidiaItems].find((s) => s.tag === tag);
  if (!spec) throw new Error(`no element ${tag}`);
  return {
    attributes: [...spec.attributes],
    properties: [
      ...new Set([
        ...spec.reflected.map((r) => r.name),
        ...Object.keys(spec.early),
        ...(spec.lazy ?? []),
      ]),
    ],
    methods: [...spec.waits, ...spec.queued, ...Object.keys(spec.answers)],
  };
}

/** The Custom Elements Manifest (schema 2.1.0). */
export function manifest(): object {
  return {
    schemaVersion: "2.1.0",
    readme: "",
    modules: [
      {
        kind: "javascript-module",
        path: "element/index.js",
        declarations: API.map((e) => ({
          kind: "class",
          name: e.className,
          description: e.summary,
          customElement: true,
          tagName: e.tag,
          superclass: { name: "HTMLElement" },
          attributes: e.attributes.map((a) => ({
            name: a.name,
            type: { text: a.type },
            description: a.description,
          })),
          members: [
            ...e.properties.map((p) => ({
              kind: "field",
              name: p.name,
              type: { text: p.type },
              description: p.description,
            })),
            ...e.methods.map((p) => ({
              kind: "method",
              name: p.name,
              description: p.description,
              return: { type: { text: p.type } },
            })),
          ],
          events: e.events.map((v) => ({
            name: v.name,
            type: { text: v.type },
            description: v.description,
          })),
          cssStates: e.states.map((s) => ({ name: s.name, description: s.description })),
          cssParts: e.parts.map((p) => ({ name: p.name, description: p.description })),
          slots: e.slots.map((s) => ({ name: s.name, description: s.description })),
          cssProperties: ALL.map((t) => ({
            name: `--pg-${t.name}`,
            description: t.doc,
            default: plainOf(t),
          })),
        })),
        exports: [
          ...API.map((e) => ({
            kind: "js",
            name: e.className,
            declaration: { name: e.className, module: "element/index.js" },
          })),
          ...API.map((e) => ({
            kind: "custom-element-definition",
            name: e.tag,
            declaration: { name: e.className, module: "element/index.js" },
          })),
        ],
      },
    ],
  };
}

const table = (rows: Member[], head: [string, string]) =>
  rows.length === 0
    ? ""
    : `| ${head[0]} | ${head[1]} |\n|---|---|\n${rows
        .map(
          (r) =>
            `| \`${r.name}\`${r.type ? ` : \`${r.type.replaceAll("|", "\\|")}\`` : ""} | ${r.description} |`,
        )
        .join("\n")}\n`;

/** `docs/elements.md`. */
export function markdown(): string {
  const parts = [
    `# Elements

The reference of the three custom elements, generated from \`packages/element/api.ts\` (do not
edit it by hand: \`node packages/adapters/gen/write.ts --write\`). \`paidia/element/define\` defines
them under these names; \`paidia/element\` exports the classes alone. How to use them is in
the README; the look, with every custom property and how to add a stylesheet, is in
[styling.md](styling.md); what the sandbox holds, and that the site's \`run()\` of a link's
program waits for the reader, is in [sandbox.md](sandbox.md). A member that is not listed here is not
part of the API.

The same description prints the wrappers (\`paidia/react\`, \`/preact\`, \`/vue\`, \`/svelte\`), the JSX and
template types of the bare elements (\`/types/solid\`, \`/types/vue\`, \`/types/svelte\`) and the editors'
data (\`custom-elements.json\`, \`html-custom-data.json\`, \`web-types.json\`). In the React and Preact
wrappers an attribute is a camelCase prop (\`storageKey\`, \`readOnly\`, \`htmlFor\`), \`code\`, \`setup\`,
\`prelude\`, \`tests\` and \`examples\` are children of the element, and an event \`playground-x\` is the prop
\`onX\` (\`playground-change\` is \`onCodeChange(code, detail)\`). The Vue and Svelte wrappers keep the
attributes' names, camelCased (\`readonly\`, \`storageKey\`, \`for\`): a Vue event is \`@x\` (\`@code-change\`,
\`v-model:code\`) and a Svelte one the prop \`onx\` (\`oncodechange\`, \`bind:code\`). Angular has no wrapper: it binds
the bare element's properties and events, and \`paidia/angular\` reads the model as signals. The
README's "Frameworks" section has the rest.

\`upgrade(selector?, options?)\` (from \`paidia/element\`; or \`data-upgrade="<selector>"\` on the
script that loads \`define.js\`) wraps plain \`<pre><code class="language-x">\` blocks, the default
selector, in a \`<paidia-playground>\`. A block gives the element its text, its \`language-x\` class
and these \`data-pg-*\` attributes only: \`id\`, \`depends-on\`, \`markers\` (lines and plain text; a
\`/regex/\` is dropped), \`argv\`, \`title\`, \`label\`, \`tabs\`. It never gives \`src\`, \`integrity\`,
\`remote\`, \`base\`, \`scope\`, \`storage\`, \`storage-key\`, \`share\` or \`load\`, and only a language the
base's index lists is upgraded. This wrap is the only change an element makes to the page's nodes.

An element loads its code when it comes within one viewport of the visible area, or when its
\`load\` attribute says (\`idle\`, \`click\`, \`eager\`); a page below the fold downloads only
\`define.js\` until the reader scrolls near. Every element answers before its code has loaded:
attributes and their properties work at once, \`queued\` methods (\`mark\`, \`seed\`, \`stop\`, …)
run when the implementation arrives, and the others return a promise that waits for it; either
loads the code at once.
`,
  ];
  for (const e of API) {
    parts.push(`\n## \`<${e.tag}>\`\n\n${e.summary}\n`);
    const sections: [string, Member[], [string, string]][] = [
      ["Attributes", e.attributes, ["Attribute", "Meaning"]],
      ["Properties", e.properties, ["Property", "Meaning"]],
      ["Methods", e.methods, ["Method", "Meaning"]],
      ["Events", e.events, ["Event", "Meaning"]],
      ["States (`:state()`)", e.states, ["State", "Meaning"]],
      ["Parts (`::part()`)", e.parts, ["Part", "Is"]],
      ['Slots (`slot="…"`)', e.slots, ["Slot", "Takes"]],
      ["Commands (`commandfor`)", e.commands, ["Command", "Meaning"]],
    ];
    for (const [title, rows, head] of sections)
      if (rows.length > 0) parts.push(`\n### ${title}\n\n${table(rows, head)}`);
  }
  return parts.join("");
}
