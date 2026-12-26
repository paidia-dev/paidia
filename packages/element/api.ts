/**
 * The elements' public API as documentation data (docs/plan.md D69): the one
 * source of `docs/elements.md` and of the Custom Elements Manifest
 * (`custom-elements.json`, which editors and documentation tools read). The
 * generators in `packages/adapters/gen` print the wrappers, the JSX and framework
 * types and the editors' data from it too (D87). An element's attributes are its
 * table's rows (`data/attributes.ts`, D139): here is their prose, keyed by the table,
 * and the type and what a change does are read from the row. `api.test.ts` holds the
 * other names equal to what `specs.ts` implements and every committed file equal to
 * what is printed:
 *
 *   node packages/adapters/gen/write.ts --write
 */
import { plainOf } from "../core/tokens.ts";
import { ALL } from "../core/tokens-all.ts";
import {
  ATTRIBUTES,
  type AttributeRow,
  type AttributeTable,
  CONTROL_ATTRIBUTES,
  OUTPUT_ATTRIBUTES,
  TABS_ATTRIBUTES,
} from "../data/attributes.ts";
import { CONTROLS } from "../core/controls/builtin.ts";
import { OUTPUT_STATUSES, type OutputStatus } from "../data/snapshot.ts";
import { paidiaControl, paidiaOutput, paidiaPlayground, paidiaTabs } from "./specs.ts";

export interface Member {
  name: string;
  /** TypeScript type of a property (what it reads), or the signature of a method. */
  type: string;
  description: string;
  /** What a property takes, where that is not what it reads (a getter and setter pair). */
  set?: string;
}

/** What a row that is a flag too takes and reads: `true` alone, `false` absent, else its words; an empty text it takes as `false`. */
const FLAG = "boolean | string";

/** An attribute: its row, and the type and text printed from it. */
export interface AttributeMember extends Member {
  /** `string`, `boolean` or `number`, what the row's `type` reads it as; both for a row that is a flag too. */
  type: "string" | "boolean" | "number" | typeof FLAG;
  /** What its text may be, as TypeScript: the words where they are fixed. */
  text: string;
  /** What its property and a wrapper's prop take: also a list where it is several words, and data. */
  accepts: string;
  row: AttributeRow;
}

export interface ElementApi {
  tag: string;
  className: string;
  summary: string;
  attributes: AttributeMember[];
  properties: Member[];
  methods: Member[];
  events: Member[];
  /**
   * The element dispatches every other event its model dispatches too (D137): what the reference
   * says of them, after the table. Its event map is the model's, with the events above.
   */
  forwards?: string;
  /** `:state()` names. */
  states: Member[];
  /** `::part()` names (docs/plan.md D76). */
  parts: Member[];
  /** Named slots a page fills with its own content (D106). */
  slots: Member[];
  /** Values of `commandfor` buttons' `command`. */
  commands: Member[];
}

const m = (name: string, type: string, description: string, set?: string): Member => ({
  name,
  type,
  description,
  ...(set === undefined ? {} : { set }),
});

/** What a property that reflects an attribute reads, by its row (`shell.ts`'s `reflectedValue`). */
export function reflectedType(row: AttributeRow): string {
  if (row.type === "boolean") return "boolean";
  if (row.type === "number" || row.type === "duration-ms") return "number | undefined";
  return row.flag ? FLAG : "string";
}

/** A view's `playground`: what it reads, and what a page may set. */
const PLAYGROUND_DOC =
  "The model shown: undefined until bound. Set it to a model or a `<paidia-playground>` to show that one; `null` or `undefined` lets `for` decide.";
const viewPlayground = () =>
  m(
    "playground",
    "PlaygroundModel | undefined",
    PLAYGROUND_DOC,
    "PlaygroundModel | Element | null | undefined",
  );

/** What a value of each attribute type is, in the docs and the wrappers' props. */
const DOCUMENTED: Readonly<Record<AttributeRow["type"], AttributeMember["type"]>> = {
  string: "string",
  words: "string",
  boolean: "boolean",
  number: "number",
  "duration-ms": "number",
};

/** The type an attribute's value is documented as; a type with no entry throws. */
export function attributeType(row: AttributeRow): AttributeMember["type"] {
  const type = Object.hasOwn(DOCUMENTED, row.type) ? DOCUMENTED[row.type] : undefined;
  if (type === undefined) throw new Error(`api.ts documents no attribute type ${row.type}`);
  return row.flag ? FLAG : type;
}

/** What a change of the attribute does, said after its prose, by the row's `live`. */
const LIVE: Readonly<Record<AttributeRow["live"], string>> = {
  update: "",
  view: "",
  remake:
    "A change makes a new playground with the code as it is: the outputs, the fields' values and the editor's history go with the old one.",
};

/** The sentence a row's `live` adds to its prose; a value with no entry throws. */
export function liveSentence(row: AttributeRow): string {
  const sentence = Object.hasOwn(LIVE, row.live) ? LIVE[row.live] : undefined;
  if (sentence === undefined) throw new Error(`api.ts documents no live value ${row.live}`);
  return sentence;
}

/** What an attribute's text may be: a row's words, one of them, are a type; the rest is any text. */
function textType(row: AttributeRow): string {
  const type = attributeType(row);
  if (type !== "string" || row.type === "words" || !row.values) return type;
  return row.values.map((word) => JSON.stringify(word)).join(" | ");
}

/** What the property takes: the text, or the words as a list. */
function acceptedType(row: AttributeRow): string {
  if (row.type !== "words") return textType(row);
  const word = row.values?.map((value) => JSON.stringify(value)).join(" | ");
  return `${attributeType(row)} | readonly ${word ? `(${word})` : "string"}[]`;
}

/**
 * An element's attributes: the prose of each row of its table, in the prose's order. `accepts`: what
 * a property takes that its row does not say; `texts`: what an attribute's text may be, likewise.
 */
export function attributesOf<T extends AttributeTable>(
  table: T,
  prose: NoInfer<{ readonly [K in keyof T]: string }>,
  accepts: NoInfer<{ readonly [K in keyof T]?: string }> = {},
  texts: NoInfer<{ readonly [K in keyof T]?: string }> = {},
): AttributeMember[] {
  for (const name of Object.keys(table))
    if (!Object.hasOwn(prose, name)) throw new Error(`api.ts: attribute ${name} has no prose`);
  return Object.entries(prose).map(([name, text]) => {
    if (!Object.hasOwn(table, name)) throw new Error(`api.ts: no attribute ${name} in its table`);
    const row = table[name] as AttributeRow;
    const live = liveSentence(row);
    return {
      name,
      type: attributeType(row),
      text: texts[name] ?? textType(row),
      accepts: accepts[name] ?? acceptedType(row),
      description: live ? `${text} ${live}` : text,
      row,
    };
  });
}

/** What each built-in control's command does (`command="--<name>"`); every built-in control that is pressed has one. */
const COMMAND_DOC: Readonly<Record<string, string>> = {
  check:
    "Runs the page's tests of the exercise, as the Check button; nothing where the page has none or the package answers none. On a foreign document, only on a press that names `run`: the toolbar's button, a `<paidia-control>`, or a button with `data-pg-act=\"run\"`.",
  "code-actions":
    "Lists the language server's code actions at the cursor. On a foreign document, only on a press that names `activate`, as `--step`.",
  copy: 'Copies the code to the clipboard; the playground\'s live region then says "Copied" once, and its Copy button, if it draws one, says it for about 2 s.',
  download: "Saves the program as a ZIP file: the code and the project's files.",
  edit: 'Makes the code editable; with `editor="none"`, loads the editor then.',
  expand:
    'Fills the window with the playground, or puts it back in its place; nothing with `chrome="none"`, which has no button to leave by.',
  format:
    "Formats the code with the language server. On a foreign document, only on a press that names `activate`, as `--step`.",
  hint: "Opens the next hint of the exercise; nothing where none is left or the page wrote none.",
  keymap:
    "Turns the Vim keys on or off, in every playground of the page; the choice is kept in this browser.",
  pin: "Pins the first output's result, or unpins it: later runs are compared with it.",
  redo: "Takes the step again that `--undo` took back.",
  rename:
    "Opens the box for the new name of the name at the cursor. On a foreign document, only on a press that names `activate`, as `--step`.",
  "rerun-session":
    "Once the session's environment ended, runs the playgrounds that had run in it again, in order.",
  reset: "Resets, always: a Reset is undone by `--undo-reset`.",
  "reset-session":
    "Resets the playground's session (`session`): the next run starts a fresh environment.",
  run: "Runs, as the Run button: the `run` outputs, else the `demand` ones that need no place in the code; a package with neither activates. The one command that names the reader's act: another admits no foreign document unless the button pressed carries `data-pg-act`.",
  share:
    'Makes the link that carries the code (`share`) and copies it, or opens the system\'s share sheet where a finger is the pointer; nothing without `share`. The playground\'s live region says "Link copied" or "Link too long" once.',
  solution: "Opens the exercise's solution, or closes it; nothing where the page wrote none.",
  step: 'Checks one more step of the code (a sentence, a tactic), for a package that steps; nothing for another. On a foreign document it steps only on a press that names `activate`: the toolbar\'s button, a `<paidia-control>`, or a button with `data-pg-act="activate"`; never on a key.',
  "step-back":
    "Moves the checked code back by one step. On a foreign document, only on a press that names `activate`, as `--step`.",
  "step-to":
    "Checks the code up to the cursor. On a foreign document, only on a press that names `activate`, as `--step`.",
  stop: "Stops the run in progress; the engine stays.",
  undo: 'Takes the last step in the editor back, as its key does; nothing with `editor="plain"` or `"none"`.',
  "undo-reset":
    "Brings back what the last Reset replaced: the code, whose it was, and the reader's input. Nothing once the reader edited, a run started or the page set the code.",
  wrap: "Wraps the long lines of the code or lets them scroll, in every playground of the page; the choice is kept in this browser.",
};

/** The built-in controls' names, in the table's order, as the reference lists them. */
const CONTROL_NAMES = CONTROLS.map((row) => `\`${row.name}\``).join(", ");

/** The output's status as a state of `<paidia-output>` (`OutputSnapshot.status`). */
const OUTPUT_STATUS_DOC: Record<OutputStatus, string> = {
  idle: "The output has not run since the code was loaded or reset.",
  running: "The output is running.",
  ok: "The last run ended well.",
  error: "The last run ended with the program's error.",
  timeout: "The last run took longer than its limit.",
  failed: "The last run did not finish: the package or the engine failed, or it printed too much.",
  cancelled: "The last run was stopped.",
};

const MESSAGES_DOC =
  "Texts for this element only, over the page's catalogues: a partial `Messages` (`{ run: \"Go\" }`). The language is the element's own `lang`, else an ancestor's across shadow roots, else `<html lang>`, else English (https://github.com/paidia-dev/paidia/blob/main/docs/styling.md, strings).";

const LOAD_DOC =
  "When the element loads its code: `visible` (the default) when it comes within one viewport of the visible area, `idle` when the browser is idle, `click` on the first pointer, focus or key in it, `eager` at once. Until then the page's own markup shows. A method, setting a property it owns, or an element that needs it (a view of it, a cell built on it) loads it at once.";

/** The part that every button has beside its own (docs/plan.md D222); `but` says which have it not. */
const buttonPart = (but = ""): Member =>
  m(
    "button",
    "",
    `Every button the element draws, beside the part of its own (\`button run\`): \`::part(button)\` speaks of all of them, \`::part(run)\` of one.${but}`,
  );
const BUTTON_PART = buttonPart();

/** The parts of a pane that shows several outputs (docs/plan.md D174). */
const sectionParts = (): Member[] => [
  m("sections", "", "Several outputs in one pane, one below the other: a group, a list of names."),
  m("section", "", "One of them: its title and its output."),
  m("section-title", "", "Its title."),
];

/** The parts every element's items have (docs/plan.md D76). */
const itemParts = (): Member[] => [
  m("item", "", "One item's container."),
  m("item-text", "", "A plain text item."),
  m("item-ansi", "", "Text with terminal colours."),
  m("item-code", "", "A highlighted code item."),
  m("item-tree", "", "A tree."),
  m("item-formula", "", "A formula (MathML)."),
  m("item-table", "", "A table."),
  m(
    "table-pages",
    "",
    "The row above a table of more than 100 rows: which are shown, and the buttons to the others (`action`).",
  ),
  m("table-sort", "", "A head of such a table: the button that sorts by its column."),
  m("item-diagnostics", "", "A list of diagnostics."),
  m("item-verdicts", "", "A list of verdicts."),
  m("verdicts-count", "", "The line above three verdicts or more: how many tests passed."),
  m("item-graph", "", "A graph, drawn as SVG, or as a list where it is too large."),
  m("item-svg", "", "An SVG image."),
  m("item-image", "", "An image of pixels (PNG, JPEG, WebP), or its text where it is not drawn."),
  m(
    "item-file",
    "",
    "A file the program hands the reader: its name, its size, Download (`action`).",
  ),
  m(
    "item-trace",
    "",
    "The steps of a run: the bar, the step's place and its items, each in its own part.",
  ),
  m(
    "trace-bar",
    "",
    "The bar of a trace: Back (`action`), the slider (`trace-slider`) and Next (`action`).",
  ),
  m("trace-slider", "", "The slider that moves through the steps of a trace."),
  m("trace-place", "", "The step's place, in words, and its title."),
  m("trace-body", "", "The items of the step shown."),
  m("item-goals", "", "The goals of a proof."),
  m("goal", "", "One goal: its hypotheses, a rule and its conclusion."),
  m(
    "tag",
    "",
    "A span of an item's text the reader can point at: its detail comes after a rest of 300 ms, or on Enter; the arrow keys move between tags.",
  ),
  m(
    "tag-detail",
    "",
    "What the language says about the tag pointed at, below the item or, in an output that ends before that, at its lower edge; Escape closes it. It may hold Go to definition (`action`).",
  ),
  m("item-compare", "", "The line diff of a pane that compares two outputs (`compare`)."),
  m(
    "item-custom",
    "",
    "A web page (`text/html`), a program's canvas, or an item the language's renderer draws.",
  ),
  m(
    "page-controls",
    "",
    "The row above a drawn web page or a program's canvas: the slider of a page's width, when a canvas takes the keyboard and its Pause button (`action`), each while it has a use.",
  ),
  m("page-width", "", "The slider of a drawn web page's width, with its name and the width."),
  m("actions", "", "The row of an item's action buttons."),
  m("action", "", "An item's action button."),
  m("graph-save", "", "A graph's download button."),
  m(
    "full-size",
    "",
    "The button of a picture wider than its place, which shows it at its full size and back.",
  ),
];

export const API: ElementApi[] = [
  {
    tag: "paidia-playground",
    className: "PaidiaPlayground",
    summary:
      "An editor for one language with a toolbar and its outputs. The code is a `<pre><code>` child (the static view: text a reader and a crawler have with scripts off, which `static.css` draws in the editor's box and the element never changes), a `<template data-code>` (the browser parses what is in a template, and only its text is read: write `<` as `&lt;`) or plain text (these two have no static view: plain text shows collapsed until the element mounts, a template shows nothing); a `class=\"language-x\"` on the `<code>` names the language. Its other children are templates for `setup`, `prelude`, `tests`, `stdin` (with `inputs` the input field's text while the reader has typed nothing there, otherwise the standard input each run sends), an exercise's `hint`s and `solution` and `example`s (`<template data-setup>`, …); each is live, and each is a property too, which wins while it is set. It makes a model (`playground`) that the other two elements can show.",
    attributes: attributesOf(
      ATTRIBUTES,
      {
        name: "The name the code is submitted under in a form (the element is form-associated, like a `<textarea>`).",
        language: "The language package: a name from the package index, or an alias.",
        base: "Where the packages are served from; the default is beside the built element.",
        scope:
          "Playgrounds share one engine (one loaded runtime and language server) only when their language, base, scope, remote and choice of variants (`variant`) are equal; with none of these set, all of a language's playgrounds on the page share it. A scope shares no definitions: every run is a fresh program that sees neither another run nor another playground's code. Give playgrounds whose authors do not trust each other different scopes.",
        remote:
          'Where the code runs beside the browser: `off`, or the name of a remote the site set in `configure({ remotes })` (a playground with no `remote` uses the site\'s `default` one, if it has one). Only a name: a URL, or a name the site does not have, is the error `remote-unknown`. The code goes to the remote only after the reader agrees, in a notice that names its host, unless the site set `sandbox.consent` to `"site"`; a playground marked `autorun` sends its own original text without asking.',
        variant:
          "Which of the language's variants may run here, in place of what `configure({ variants })` says of the language: `auto` (all of them, in the package's order), `single` (those that need no threads), `threads` (those that do, and no other in their place), or indices in its manifest, in its order, separated by spaces. It only leaves variants out: threads still need a build with them on, a host that sends their headers and the site's own code, and one whose requirement does not hold is passed over with its reason (`snapshot.variant`). With none left the playground says that the language cannot run here, unless the site's remote takes it. Playgrounds share an engine when what they name leaves the same variants; one that names none shares it with the others that name none. Anything else is dropped with one console warning. Not read from content.",
        preload:
          "What is made ready behind the page, before the reader presses anything: `files` (also `preload` alone) downloads the language; `engine` then starts it too and leaves it waiting, told nothing, so that Run answers at once. Every visitor pays for it, also one who never runs anything: https://github.com/paidia-dev/paidia/blob/main/docs/sites.md#ready-before-the-reader-gets-there says what it costs, when it begins and where not to use it. On a device with little memory, or with a touch screen alone, `engine` only downloads. `none`, the default, is for a playground of a page whose `configure({ defaults: { preload } })` asks for more. Any other word is `none`, with one console warning. Not read from content.",
        chrome:
          "`none` is the editor alone, with no toolbar, tabs or outputs, in the static view too: an output a build wrote is not drawn.",
        wrap: 'Long lines of the code wrap instead of scrolling, in the static view, before the editor is there and in the editor (`basic`, `full`); the line numbers stay with their lines. `editor="none"` and `"plain"` always wrap. Live: the editor keeps its selection and undo history. A fence\'s word `wrap` and a block\'s `data-pg-wrap` set it too. At the start, what the reader chose with the control `wrap` before stands over it; after that the later of the two holds.',
        tabs: "The outputs the tabs show: `all` (default), `none`, or ids separated by spaces, of outputs, of their parts (`run.figures`) and of the package's groups, a tab each in the package's order. With `all`, a group stands in place of the outputs it shows.",
        live: "Which outputs follow the code: `shown` (default), `all`, `none`, or ids. An output that runs on Run follows only where its id is given, and after the reader's first press of it here: then it runs again when they pause in typing. Foreign code never does.",
        toolbar: `The toolbar's items, from the built-in controls' names (${CONTROL_NAMES}) and the names of the site's controls (\`defineControl\`, \`acme.submit\`), separated by spaces. \`default\` stands for the stock toolbar, which is also what stands there without the attribute or with an empty one: \`run stop reset\`, with \`check\` after \`run\` where the page has tests that the package answers. So \`default copy\` adds Copy, \`default -reset\` leaves Reset out, \`run copy\` names every control, and \`none\` leaves out all. The row of \`hint\` and \`solution\` below the code of an exercise stays unless the list names one of the two, or is \`none\`. A site's control is drawn as a button with its label, state and press once it is defined, also when that is after the element mounted; its \`view\` is drawn only by \`<paidia-control>\`. Any other name is left out, with one console warning. \`format\`, \`rename\` and \`code-actions\` ask the language server: they are not there when the package has none or the server cannot do it, are there and cannot be pressed until the language runs, so the toolbar never changes its line (a press starts a server that waits for the reader to turn to the editor), and refuse in a read-only editor. \`step-back\`, \`step\` and \`step-to\` are for a package that checks in steps: Alt+P, Alt+N and Alt+Enter press them in the editor (Alt+Enter alone on a Mac); for another package they are not there once it has loaded, and the keys stay the editor's. A step is a check: on a foreign document what follows it waits for the reader's Run. \`expand\` fills the window with the playground, over the page, and leaves it again; while it does the toolbar has the button, named here or not.`,
        readonly:
          "The reader cannot edit. Live: the editor keeps its selection, scroll position and undo history.",
        editor:
          "How much editor there is: `none` keeps the page's `<pre>` and downloads no editor (read-only is implied), `plain` is the browser's own text field (no colours while typing, no language server; a chunk of about 4 kB), `basic` is CodeMirror alone, `full` (the default) adds the language server's diagnostics, hover, completion and the rest, as a chunk of its own. Live: raising it loads what it needs then, lowering it keeps the text.",
        keymap:
          "`vim` for Vim's key bindings; otherwise the default. At the start, what the reader chose with the control `keymap` before stands over it; after that the later of the two holds.",
        start:
          "`edit` or `focus` starts the language and its server on the reader's first edit or focus, without waiting for Run.",
        label:
          "The accessible name of the editor. The element is then also a group of this name for a screen reader, unless the page gave it a `role` of its own.",
        argv: "The command line a run sends an output that takes `argv`, and the text of the arguments field while the reader has typed nothing there, when `inputs` shows it: words split at spaces, `'…'` and `\"…\"` for words with spaces. A fence's `argv` and a block's `data-pg-argv` set it too; a share link or the store never does, and neither carries the reader's arguments. Live: the next run sends it.",
        inputs:
          "Shows the fields an output asks the reader for up front: below the code, standard input, arguments and a group of choices for each option. Present and empty, every field the selected output declares; a list of `stdin`, `argv` and `options`, only those. Live: what the reader typed stays. Without it no field is drawn, a run sends only the page's `argv` and `stdin`, and nothing stored or shared is applied. A fence's `inputs` and a block's `data-pg-inputs` set it too. The fields appear when the manifest arrives, below the code, and their place is not kept before; `<paidia-output>` has none.",
        "depends-on":
          "The `id`s of the playgrounds, in the same root and the same language, whose code comes before this one's: ids separated by spaces. A cell's document is its dependencies' documents (each with its own setup and prelude, and what it depends on, in order, each once), then its own setup, prelude and code. Running this playground runs them all in the one document; the editor shows them folded and read-only with the prelude, the toolbar links to them, and a change in one marks this one's outputs stale. A cycle, another language or an id with no playground fails a run with `dependency-cycle`, `dependency-language` or `dependency-missing`.",
        disable:
          "Editor features to turn off, separated by spaces: `semantic-tokens`, `signature-help`, `inlay-hints`, `completion`, `hover`, `definition`, `format`, `rename`, `references`, `highlight` (the other places of the name at the cursor), `folding`, `code-actions`, `search` (Ctrl/⌘+F is the browser's then), `closing-brackets`, `active-line`, `line-numbers`, `problems` (their underlines, texts and keys) and `syntax-highlighting` (the code's colours, with every `editor`: the highlighter is not downloaded for it).",
        shown:
          "The hidden parts that stand unfolded and read-only beside the code, separated by spaces: `prelude` and `after`. A page's content says the same with the flag `data-shown` on `<template data-prelude>` or `<template data-after>` (a Markdown part fence's word `shown`). The fixed lines are the program's, not the reader's: typing, paste, undo, Reset, Format, Rename and a shared text leave them, and the reader's code, its storage, share link and `code` do not hold them. `after` needs no `notes`: the text is on the page. On `basic` and `full` the text before and after the code are lines of the editor, numbered through, and the language server's document holds them, so errors, hover and definition reach them; on `plain` and `none` each is a block of its own beside the field, and errors in a part are listed with the line the reader sees.",
        session:
          "The name of a session: playgrounds that share an engine (see `scope`) and have the same name run in one live environment of the worker, in the order the reader runs them, for the outputs that declare `session`: a run sees what earlier runs defined. A chip at the end of the toolbar says \"Session nb · 3 runs\", this playground's own run and whether its code changed since, with Reset session. A timeout, a crash or a Stop that had to restart the engine ends the environment: its outputs turn stale, the chip says why with Run all again, and the next run starts a fresh one. With `depends-on`, the cells of the session this one builds on run first, those not run there since their last edit, and a run sends only what the session has not run. The editor also knows what the earlier playgrounds of the session on the page define, run or not. Foreign code (a share link, another user's entry) runs in an environment of its own, never in the page's. A fence sets it only where the site's build allows it (`allow: [\"session\"]`), `upgrade()` never. Letters, digits, `.`, `_` and `-`, up to 64, starting with a letter or digit. Another name set as the property, or given to `createPlayground()`, is a `TypeError`; in markup the element drops it with one console warning and runs without a session. For a program that must give the same result whatever the reader ran before, prefer `depends-on` alone: it is deterministic and survives a restart.",
        notes:
          'The code carries notes (https://github.com/paidia-dev/paidia/blob/main/docs/fences.md "Notes"): the answers a build wrote (`paidia pages`) in `<template data-notes>`, the text after the code in `<template data-after>` and the files beside it in `<template data-file="<path>">`; and its author\'s notes on lines (`@note:`), each a numbered button at the end of its line that opens the text. The static view and every editor show each answer as text in a box under its line (with `editor="plain"`, at the line\'s end) and hide the code\'s hidden spans (none while the document is foreign); a hover asks the language server again once it runs and 500 ms after the reader stops typing. The notes follow the reader\'s edits and are drawn only for the page\'s own code, not a stored or shared program. Run and the language server read the whole program: the hidden spans, the text after the code, and the files. An edit that touches a hidden span (enters it, crosses its edge, covers it or takes a line break beside it) is made whole and shows the span from then on. In CodeMirror the cursor steps over a hidden span, the gutter counts the lines shown, and the files are folded above the code; with `editor="plain"` or `"none"` a row above the code holds a button per file, which shows its text. A fence sets it only where the site\'s build allows it (`allow: ["notes"]`), `upgrade()` never.',
        share:
          "A link can carry this playground's code: `#pg.<id>=…` in the page's address fills it (`#pg=…` where the element has no `id`), and `feature(\"share\")` makes such a link. A page with more than one gives each an `id`. A page opened by such a link brings that playground into the window once, as a link to an `id` does: out of a closed `<details>` and a tab that is not shown, not after the reader has scrolled, and without moving the focus. A link that is damaged fills nothing, and a line below the code says so.",
        storage:
          "Where edits are kept: `none` (default), `local`, `session`, `indexeddb`. While the browser does not keep them, or two tabs changed the same code, a line below the code says so.",
        "storage-key":
          "The key edits are kept under, for a site that has to keep the keys it has. By default the page's path and query, without what only traces where a visitor came from (`utm_source`, `fbclid` and the like), then `#<id>` where the element has an `id`. A site whose pages differ only in the fragment of the address (`#/lesson-2`) names a key for each.",
        "run-timeout":
          "A ceiling for a whole run, in milliseconds. It can stop a run sooner than the package's own limit for the output (its `timeoutMs`), and never gives it longer. It counts from the press of Run, also while the run waits for another playground's.",
        "follow-delay":
          'Milliseconds the cursor rests in the editor (`basic`, `full`) before an output with `follow: "cursor"` is produced again: 250 by default, 0 at once. While the reader steps, it is produced at the step position at once. On a foreign document the reader presses Run first. Live. Not read from content.',
        precompute:
          "Outputs computed at build time are in a `<template data-outputs>`. Only the build reads it: a change on the page does nothing.",
        autorun:
          "Runs the playground by itself, once, when it comes near the viewport and the document is visible: only the page's own text (what this markup says, not a script's later `value`, a stored edit, a share link or a changed page text), in the browser or on the site's remote (which gets this text alone, without the reader's question), one playground at a time in document order, never with Save-Data set. Anything else shows Run. The site's `configure({ sandbox: { autorun: \"off\" } })` refuses every mark; `configure({ defaults: { autorun: true } })` marks every playground. Set later, it marks the new playground only if no playground of this element had the mark; removed before the run, it withdraws the mark.",
        markers:
          'Lines and words of the code to mark, in the notation of a fence (https://github.com/paidia-dev/paidia/blob/main/docs/fences.md): `{3,5-7} ins={3} del={2} {"A":6-10} "word" /re/`. `ins` and `del` mark inserted and deleted code, a label names a range, `"word"` and `/re/` mark every match. Lines count the code from 1. The editor and the static view draw the same classes (`--pg-mark`, `--pg-ins`, `--pg-del`; `<mark>`, `<ins>`, `<del>` in the static view) and a label, a sign and a hidden word say what colour does; marks follow the reader\'s edits and leave with their text (the `plain` editor draws none). A `/re/` here is the page\'s own: `upgrade()` and Markdown never pass one. As a property, an array of `{ lines: [from, to], type?, label? }` and `{ text, type? }` markers.',
        bands:
          "Colours each distinct source range that a part of an output maps to (an item's `source`, a code item's `mappings`, a tree or graph node's `range`) with `--pg-band-1` to `-8`, in the editor and in the output parts alike, with its number in the editor's gutter and by the part. Kept while the reader edits elsewhere.",
        diff: 'The code has `+` and `-` lines (a space starts a kept one): the text that runs is the "after", the `+` lines are marked `ins`, and each `-` line is shown above its place, struck through and read-only, never in the code.',
        unstyled:
          "Leaves out the default look of this element and its editor; what function needs stays (https://github.com/paidia-dev/paidia/blob/main/docs/styling.md).",
        load: `${LOAD_DOC} So do, whatever the word is, a page address that has a program for it (a share link, with \`share\`) and a press of a button that names it with \`command\`. Loading runs nothing.`,
      },
      {
        markers: "string | readonly Marker[]",
        storage: "StorageOption",
        toolbar: "string | readonly ControlName[]",
        variant: "string | readonly number[]",
      },
    ),
    properties: [
      m(
        "value",
        "string",
        "The program: what a form submits, as a `<textarea>`'s `value`, each line break `\\n`. Setting it from the page replaces the code (the site's text), whatever the reader has typed; the text that is there already changes nothing. `null` and `undefined` bring the page's own text back.",
      ),
      m(
        "defaultValue",
        "string",
        "The page's own text: the `<pre><code>`, the `<template data-code>` or the text, the last one the page wrote there itself: not one it heard from the element, nor a stranger's. A form reset, `reset()` and `value = null` return to it.",
      ),
      m("name", "string", "As the `name` attribute."),
      m("form", "HTMLFormElement | null", "The form the element belongs to (read-only)."),
      m(
        "labels",
        "NodeList",
        "The `<label>`s of the element (read-only); a click on one focuses the editor.",
      ),
      m(
        "setup",
        "string | undefined",
        "Code run before the program, folded: a line above the program says that it runs first, and shows it.",
      ),
      m("prelude", "string | undefined", "Code shown before the program."),
      m(
        "tests",
        "string | undefined",
        "The tests of an exercise, in the form the package documents: Check runs them on the reader's code. The reader can read them. Other tests make the last result stale.",
      ),
      m(
        "stdin",
        "string | undefined",
        "The input text, as `<template data-stdin>` gives it: the text of the input field while the reader has typed nothing there, with `inputs`; otherwise the standard input each run sends. Set, it wins over the template.",
      ),
      m(
        "hints",
        "readonly string[] | undefined",
        "An exercise's hints, in order, as the `<template data-hint>`s give them: the reader opens one after the other with the `hint` control. The page's words, in Markdown, and never part of the program. Set, they win over the templates and are read back as a frozen copy.",
      ),
      m(
        "solution",
        "string | undefined",
        "An exercise's solution, as `<template data-solution>` gives it: the `solution` control opens it as the lines it changes in the reader's code. In the page's source for anyone who looks. Only a text of the page's own: another reader's program is shown with `loadText(text, { provenance: 'foreign' })`. Set, it wins over the template.",
      ),
      m(
        "afterCode",
        "string | undefined",
        "Text after the code, which a run and the language server read, as `<template data-after>` gives it while `notes` is on or `shown` has `after`: the editor shows it only then. Set, it wins over the template, with or without `notes`. Not `after`: that is the DOM's own `after()`.",
      ),
      m(
        "files",
        "readonly SiblingFile[] | undefined",
        'The files beside the code, `{ name, text }` with a relative path, as the `<template data-file="<path>">`s give them while `notes` is on: a run and the language server have them with the code: F12 on a name from a file opens the file above the code. Set, they win over the templates, with or without `notes`, and are read back as a frozen copy.',
      ),
      m(
        "noteList",
        "readonly Note[] | undefined",
        "The notes a build answered (`paidia pages`) and the author's own (`kind: \"note\"`, a range on one line, `text` in Markdown, `part` for a line of `prelude` or `after` that is shown), set by the page: they win over `<template data-notes>`, which counts while `notes` is on, and count with or without `notes`. Undefined until the page sets them, then a frozen copy: the template's notes are not read back here.",
      ),
      m(
        "examples",
        "readonly Example[]",
        'The page\'s own examples, as the `<template data-example>`s give them (`data-label`, `data-id`); one with no `label` is called "Example 1" by its place in the menu, in the language of the playground (the text `exampleN`). Set, they win over the templates and are read back as a frozen copy. The package\'s are the model\'s: `(await element.ready).feature("examples")`.',
      ),
      m(
        "live",
        "Live",
        "As the attribute, read as a `Live` before and after the element's code has loaded; set it to the attribute's words as one text or to the outputs' ids.",
      ),
      m(
        "storage",
        "StorageOption",
        "As the attribute (a word it does not take reads `none`), or a `ProgramStorage` of the site's own.",
      ),
      m("messages", "MessageOverrides | undefined", MESSAGES_DOC),
      m(
        "editorExtensions",
        "readonly unknown[] | (() => Promise<unknown>) | undefined",
        "CodeMirror extensions for this playground's editor (the `basic` and `full` rungs), after the site's `configure({ editorExtensions })`: an array, or a lazy `() => import(...)` of a module whose default export or `extensions` are them. Set before the editor is made; the `plain` rung ignores them. Needs a bundler that gives the site and Paidia one copy of `@codemirror/state` and `@codemirror/view` (https://github.com/paidia-dev/paidia/blob/main/docs/elements.md, \"Extending\").",
      ),
      m(
        "editorFactory",
        "EditorFactory | undefined",
        'Makes an editor of the site\'s own in place of the built-in one: `({ host, doc, onLocalChange, … }) => adapter`, as `pg.attach(host, { editor })` takes it (https://github.com/paidia-dev/paidia/blob/main/docs/model.md, "An editor of your own"). Set before the editor is made; `editor="none"` has no editor, and `editorExtensions` are for the built-in one.',
      ),
      m(
        "playground",
        "PlaygroundModel | undefined",
        'The model; undefined until the element has made it. Everything the element does not name is the model\'s: its `state`, `snapshot` (outputs, diagnostics, marks), `output(id)`, `applyChanges`, and its features (`feature("marks")`, `"lsp"`, `"share"`, `"storage"`, `"examples"`).',
      ),
      m(
        "ready",
        "Promise<PlaygroundModel>",
        "Resolves with the model once the element has made it, loading the element's code at once: `(await element.ready).feature(\"marks\")`. The model's own `ready` waits for its package. `playground-bind` tells when another model takes its place.",
      ),
      m("language", "string", "As the attribute."),
      m("base", "string", "As the `base` attribute."),
      m("scope", "string", "As the `scope` attribute."),
      m("remote", "string", "As the `remote` attribute."),
      m(
        "variant",
        "string",
        "As the `variant` attribute; set it to its text or to a list of indices. Any other value is a `TypeError`.",
        "string | readonly number[] | null | undefined",
      ),
      m(
        "preload",
        "string",
        'As the `preload` attribute. From a script, `(await element.ready).preload("files")` does it at once.',
      ),
      m("chrome", "string", "As the `chrome` attribute."),
      m("tabs", "string", "As the `tabs` attribute."),
      m("toolbar", "string", "As the `toolbar` attribute."),
      m("keymap", "string", "As the `keymap` attribute."),
      m("wrap", "boolean", "As the `wrap` attribute."),
      m("start", "string", "As the `start` attribute."),
      m("label", "string", "As the `label` attribute."),
      m("dependsOn", "string", "As the `depends-on` attribute."),
      m("argv", "string", "As the `argv` attribute."),
      m(
        "inputs",
        "boolean | string",
        "As the `inputs` attribute: `true` for the attribute alone (every field), `false` for none, else its words. Set to an empty text it is none, as HTML's `hidden` is.",
      ),
      m("disable", "string", "As the `disable` attribute."),
      m("shown", "string", "As the `shown` attribute."),
      m("session", "string", "As the `session` attribute."),
      m(
        "notes",
        "boolean",
        "As the `notes` attribute: whether the page's notes count. A list of notes goes in `noteList`; here it counts as true, with a warning.",
      ),
      m("share", "boolean", "As the `share` attribute."),
      m("precompute", "boolean", "As the `precompute` attribute."),
      m("readOnly", "boolean", "As the `readonly` attribute."),
      m("editor", "string", "As the `editor` attribute."),
      m("storageKey", "string", "As the `storage-key` attribute."),
      m(
        "runTimeoutMs",
        "number | undefined",
        "As the `run-timeout` attribute, in milliseconds: a ceiling that never extends the package's `timeoutMs`: undefined when absent or not a number above zero.",
      ),
      m(
        "followDelayMs",
        "number | undefined",
        "As the `follow-delay` attribute, in milliseconds: undefined when absent or not a number; below 0 counts as 0.",
      ),
      m("unstyled", "boolean", "As the `unstyled` attribute."),
      m("autorun", "boolean", "As the `autorun` attribute."),
      m(
        "markers",
        "string | readonly Marker[]",
        "As the `markers` attribute, or markers as data; setting it replaces the attribute's until the attribute changes.",
      ),
      m("bands", "boolean", "As the `bands` attribute."),
      m("diff", "boolean", "As the `diff` attribute."),
      m("load", "string", "As the `load` attribute."),
    ],
    methods: [
      m(
        "run",
        "(output?: string | readonly string[], options?: RunOptions) => Promise<RunResult>",
        "Runs, and resolves with the run's result: the run and each output's snapshot.",
      ),
      m("activate", "() => Promise<void>", "Starts the engine and the editor now."),
      m("reset", "() => Promise<void>", "Restores the original code."),
      m(
        "stop",
        "(output?: string) => void",
        "Ends the run of an output, or every run, as the Stop button does, and keeps the engine. Before the element's code has loaded, it loads it and stops then.",
      ),
      m(
        "release",
        "() => void",
        "Ends every run and gives the engine up. The engine stops, and frees its memory, once every playground that shares it (`scope`) has given it up: at once where this is the only one. A playground holds it again as soon as it runs, or asks the language server, again.",
      ),
      m(
        "focus",
        "(options?: FocusOptions) => void",
        "Focuses the editor; before the element's code has loaded, once it is there.",
      ),
    ],
    events: [
      m(
        "playground-change",
        '{ changes: readonly Change[]; code: string; by: "site" | "reader" | "foreign" }',
        "The code changed; `by` is who changed it. What the reader asked for is their change too: a press of Reset, of Undo reset or of the solution's button, an example, Format, a rename, a fix. `reset()` from your script, a form's reset and `insertText()` are `site`; an edit of a CodeMirror extension that does not show it is the reader's (https://github.com/paidia-dev/paidia/blob/main/docs/sandbox.md) is `foreign`.",
      ),
      m(
        "input",
        "",
        "The reader changed the code, by typing or by a control (Reset, an example, Format); `value` holds the text. Not fired for a change from the page.",
      ),
      m("change", "", "The reader left the editor with the code changed since they entered it."),
      m(
        "playground-bind",
        "{ playground: PlaygroundModel | undefined }",
        "The element has its model, `playground`: once its code has loaded, and again when a change of an attribute, such as `language`, made a new one. `undefined` once the element has left the page.",
      ),
      m("playground-state", "PlaygroundState", "The engine, server or editor changed state."),
      m(
        "playground-items",
        "ItemsDetail",
        "An output's items changed. The last one of a Check says in `checks` what the page's tests came to: the reader's browser says it, so it proves nothing to a server.",
      ),
      m("playground-diagnostics", "{ diagnostics: Diagnostic[] }", "The diagnostics changed."),
      m(
        "playground-link",
        '{ ranges: CodeRange[] | null; origin: "hover" | "mark" }',
        "Ranges were linked or unlinked: from hovering the editor, or a mark.",
      ),
      m(
        "playground-ask",
        "AskDetail",
        "A running program asks the reader for a line. Cancelable: `preventDefault()` keeps the playground's own line away, and the page answers with `playground.feature(\"input-live\")`'s `answer({ text })` or `answer({ eof: true })`.",
      ),
    ],
    forwards:
      "Every other event of the model reaches the element as the model dispatched it, bubbling and composed: `playground-input` (the reader changed an output's fields) and each event a site's feature emits (a name with a dot, `acme.graded`). A feature's event that may be cancelled is cancelled for it by `preventDefault()` on the element. A site declares its events in `PlaygroundEvents` of `@paidia/core`, and the element's listeners are typed by them.",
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
      m("asking", "", "A running program waits for the reader to type a line (`snapshot.asking`)."),
      m(
        "busy",
        "",
        "The status indicator is showing activity: a download, a start or a run that has lasted past its short delay (a quick one never sets it).",
      ),
      m(
        "problem",
        "",
        "The status indicator shows a failure: the package, the engine or the language server failed, checking the code did not finish, or a run failed or timed out.",
      ),
      m("stale", "", "An output shows an earlier version of the code."),
      m("server-starting", "", "The language server is starting."),
      m("server-ready", "", "The language server is ready."),
      m("fallback", "", "A fallback variant of the package runs."),
      m("edited", "", "The code differs from the original."),
      m(
        "passed",
        "",
        "The page's tests passed on the code as it is (`snapshot.checks`): gone with the next edit.",
      ),
      m("expanded", "", "The playground fills the window (the `expand` control)."),
    ],
    parts: [
      m(
        "root",
        "",
        "The outer container: restyle or re-lay it out here (`display: grid` puts the editor and the output side by side).",
      ),
      m("toolbar", "", "The toolbar."),
      m(
        "pane-toolbar",
        "",
        "The row with a Refresh of its own, above an output that needs a place in the code.",
      ),
      m(
        "language",
        "",
        "What the toolbar begins with: the caption, if the page gives one, and the language's name, which gives way to it.",
      ),
      m("title", "", "The caption in it: the element's `title`."),
      m(
        "indicator",
        "",
        "The status indicator beside Run: a box that is always there and never changes the toolbar's size. Empty when idle. Its name and tooltip are the status words.",
      ),
      m("indicator-track", "", "The indicator's ring behind the arc."),
      m("indicator-arc", "", "The indicator's arc: the fraction downloaded, or a turning quarter."),
      m("indicator-cross", "", "The indicator's mark for a failure."),
      buttonPart(
        " Not the editor's own, between and around the lines of the code (the `prelude-toggle` there): their look is the editor's.",
      ),
      m("run", "", "The Run button."),
      m("run-label", "", "Run's label (`Run`, or `Activate`)."),
      m("run-size", "", "What follows Run's label before the first press: the download's size."),
      m("stop", "", "The Stop button, while a run is in progress."),
      m("stop-label", "", "Stop's label."),
      m(
        "reset",
        "",
        "The Reset button. While a Reset can be undone it is the Undo reset button, and has the part `undo-reset` too.",
      ),
      m("reset-label", "", "Reset's label, and Undo reset's in its place."),
      m("undo-reset", "", "The Undo reset button, in Reset's place or in a `<paidia-control>`."),
      m("undo-reset-label", "", "The label of an Undo reset button of its own."),
      m(
        "undo",
        "",
        "The Undo button, where the page names `undo` in `toolbar`: the editor's own step back.",
      ),
      m("undo-label", "", "Undo's label."),
      m("redo", "", "The Redo button, where the page names `redo` in `toolbar`."),
      m("redo-label", "", "Redo's label."),
      m(
        "edit",
        "",
        "The Edit button: in the toolbar only where the page names `edit` in `toolbar`; hidden while the code is editable.",
      ),
      m("edit-label", "", "Edit's label."),
      m(
        "format",
        "",
        "The Format button, where the page names `format` in `toolbar` and the language server can format.",
      ),
      m(
        "rename",
        "",
        "The Rename button, where the page names `rename` in `toolbar` and the language server can rename.",
      ),
      m(
        "code-actions",
        "",
        "The Code actions button, where the page names `code-actions` in `toolbar` and the language server offers code actions.",
      ),
      m("format-label", "", "Format's label."),
      m("rename-label", "", "Rename's label."),
      m("code-actions-label", "", "Code actions' label."),
      m(
        "check",
        "",
        "The Check button of an exercise with tests: beside Run in the stock toolbar, or where the page names `check` in `toolbar`.",
      ),
      m("check-label", "", "Check's label."),
      m(
        "check-size",
        "",
        "What follows Check's label before the first press: the download's size.",
      ),
      m(
        "hint",
        "",
        "The Hint button of an exercise with hints: in the row below the code (`hints-bar`), or where the page names `hint` in `toolbar`.",
      ),
      m("hint-label", "", "Hint's label."),
      m("hint-size", "", "What follows Hint's label: how many hints are left."),
      m(
        "solution",
        "",
        "The Solution button of an exercise with a solution, a toggle: in the row below the code (`hints-bar`), or where the page names `solution` in `toolbar`.",
      ),
      m("solution-label", "", "Solution's label."),
      m(
        "hints",
        "",
        "An exercise's help below the code, a named group: the row of its controls and what the reader opened.",
      ),
      m(
        "hints-bar",
        "",
        "The row of Hint and Solution below the code, where the page set no `toolbar`.",
      ),
      m("hint-list", "", "The hints the reader opened, a numbered list."),
      m(
        "solution-diff",
        "",
        "The solution while it is open: the lines it changes in the reader's code, with the look of a compare pane (`--pg-ins`, `--pg-del`).",
      ),
      m(
        "use-solution",
        "",
        "The button that puts the solution in the editor, and until the code changes again takes it back.",
      ),
      m(
        "copy",
        "",
        'The Copy button, where the page names `copy` in `toolbar`. After a press it says "Copied" for about 2 s, in the room its label keeps.',
      ),
      m("copy-label", "", "Copy's label."),
      m(
        "download",
        "",
        "The Download button, where the page names `download` in `toolbar`: not drawn for a package from outside the site's sources.",
      ),
      m("download-label", "", "Download's label."),
      m(
        "share",
        "",
        'The Share button, where the page names `share` in `toolbar` and the playground has `share`. After a press it says "Link copied" or "Link too long" for about 2 s, in the room its label keeps.',
      ),
      m("share-label", "", "Share's label."),
      m(
        "expand",
        "",
        "The Expand button, where the page names `expand` in `toolbar`, and in every toolbar while the playground fills the window: then it says Leave full window.",
      ),
      m("expand-label", "", "Expand's label."),
      m("step-back", "", "The Step back button, where the page names `step-back` in `toolbar`."),
      m("step-back-label", "", "Step back's label."),
      m("step", "", "The Step button, where the page names `step` in `toolbar`."),
      m("step-label", "", "Step's label."),
      m("step-to", "", "The Step to cursor button, where the page names `step-to` in `toolbar`."),
      m("step-to-label", "", "Step to cursor's label."),
      m(
        "input",
        "",
        "The fields below the code, for a playground with `inputs`: standard input, arguments, one group of choices for each option, as far as the selected output declares them.",
      ),
      m(
        "stdin",
        "",
        "The standard input's text area. Empty, its placeholder says when the program can ask while it runs.",
      ),
      m("argv", "", "The command-line arguments' field."),
      m("option", "", "The group of choices for one of the output's options."),
      m(
        "stdin-note",
        "",
        "A note under the standard input's text area: here a program cannot pause for input, so the reader types it before Run.",
      ),
      m(
        "ask",
        "",
        'The line below the output from a running program\'s first request for a line until the run is over: the prompt, the field and the end-of-input button. While the program does not wait for the reader it has no `data-waits`, and its prompt is hidden in its place. Drawn unless a listener of `playground-ask` cancelled it, or `chrome="none"`.',
      ),
      m("ask-prompt", "", "The prompt the program gave, the field's label."),
      m(
        "ask-line",
        "",
        "The text field the reader types the line in: Enter sends it, Ctrl+D ends the input.",
      ),
      m("ask-end", "", "The button that sends the end of input."),
      m(
        "ask-note",
        "",
        "A note under the line once the run's hold is spent: its time limit counts while it waits.",
      ),
      m("examples", "", "The button that opens the menu of the examples."),
      m("examples-label", "", "The examples' label."),
      m("examples-menu", "", "The menu of the examples, a `popover`."),
      m("example", "", "An example in the menu."),
      m("keymap", "", "The Vim keys checkbox and its label."),
      m(
        "wrap",
        "",
        'The Wrap lines button, where the page names `wrap` in `toolbar`: pressed while long lines wrap. Not there with `editor="plain"` or `"none"`, which always wrap.',
      ),
      m("wrap-label", "", "Wrap lines' label."),
      m(
        "note",
        "",
        "A note in the toolbar: `JavaScript fallback`, or `This browser lacks jspi` where the variant that runs is WebAssembly too.",
      ),
      m(
        "status",
        "",
        "A line below the code: why the package, the engine or the language server failed, or that checking the code did not finish. Everything else is the indicator's.",
      ),
      m(
        "files",
        "",
        'The files beside the code, above it, with `editor="plain"` or `"none"` and `notes`: a row of buttons and the text of the file shown.',
      ),
      m("file", "", "One file's button, named by its path: shows or hides its text."),
      m("file-text", "", "The text of the file shown, read only."),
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
        "The button that unfolds the hidden code before the reader's: the setup, the prelude and, but for `plain` and `none`, the code of the cells this one builds on.",
      ),
      m(
        "prelude-text",
        "",
        'The hidden code that this button unfolded, with `editor="plain"` or `"none"`; else its lines are the editor\'s.',
      ),
      m(
        "uses",
        "",
        'The toolbar\'s "Uses" label that links to the cells this one builds on (`depends-on`).',
      ),
      m("uses-link", "", "One of those links."),
      m("session", "", "The session chip at the end of the toolbar (`session`)."),
      m("session-label", "", 'The session\'s name and its runs: "Session nb · 3 runs".'),
      m(
        "session-cell",
        "",
        "This playground's own latest run in the session, and whether its code changed since.",
      ),
      m(
        "session-lost",
        "",
        "Why the session's environment ended: a timeout, or that the engine stopped (a crash, a restart after Stop).",
      ),
      m(
        "session-reset",
        "",
        "Reset session: forgets the environment; the next run starts a fresh one.",
      ),
      m(
        "session-rerun",
        "",
        "Run all again, once the environment ended: the session's playgrounds run again in order.",
      ),
      m("tabs", "", "The row of tabs."),
      m("tab", "", "One tab."),
      m("caption", "", "The name in the row of the tabs where there is one: no tab."),
      m("output", "", "The selected output."),
      ...sectionParts(),
      m("placeholder", "", "The text in an output that has not run."),
      m(
        "degraded",
        "",
        "A note above an output: the build of the language that runs here lacks features the package declares.",
      ),
      m(
        "lacks",
        "",
        "A note above an output: what the build that runs here lacks, as a list in the package's own words.",
      ),
      m(
        "outdated",
        "",
        "A note above an output that may be out of date, as the code has changed since or its session has ended, or that is an earlier run's, as the last one has shown nothing yet or could not run.",
      ),
      m("running", "", "What a run that takes over 3 seconds does, in the place of `outdated`."),
      m(
        "run-time",
        "",
        "The line below an output that says how long its run took, where the site asks for it (`configure({ showRunTime: true })`).",
      ),
      m(
        "versions",
        "",
        "The two buttons below the code while the store holds another version of it than the editor.",
      ),
      m("keep-version", "", "The button that keeps the version in the editor."),
      m(
        "show-version",
        "",
        "The button that shows the other version, and then the first one again.",
      ),
      m("remote", "", "The question whether the code may go to the site's remote, in an output."),
      m("remote-text", "", "Its words, with the host's name."),
      m("remote-send", "", "Its button that agrees and runs."),
      m("remote-cancel", "", "Its button that closes it."),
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
      m(
        "undo-reset-icon",
        "",
        "An icon before Undo reset's label; without it, Reset's stays in Reset's place.",
      ),
      m("undo-reset-label", "", "Replaces Undo reset's label."),
      m("undo-icon", "", "An icon before Undo's label."),
      m("undo-label", "", "Replaces Undo's label."),
      m("redo-icon", "", "An icon before Redo's label."),
      m("redo-label", "", "Replaces Redo's label."),
      m("edit-icon", "", "An icon before Edit's label."),
      m("edit-label", "", "Replaces Edit's label."),
      m("examples-icon", "", "An icon before the examples' label."),
      m("examples-label", "", "Replaces the examples' label."),
      m("pin-icon", "", "An icon before Pin's label."),
      m("pin-label", "", "Replaces Pin's label."),
      m("format-icon", "", "An icon before Format's label."),
      m("format-label", "", "Replaces Format's label."),
      m("rename-icon", "", "An icon before Rename's label."),
      m("rename-label", "", "Replaces Rename's label."),
      m("code-actions-icon", "", "An icon before Code actions' label."),
      m("code-actions-label", "", "Replaces Code actions' label."),
      m("check-icon", "", "An icon before Check's label."),
      m("check-label", "", "Replaces Check's label."),
      m("hint-icon", "", "An icon before Hint's label."),
      m("hint-label", "", "Replaces Hint's label."),
      m("solution-icon", "", "An icon before Solution's label."),
      m("solution-label", "", "Replaces Solution's label."),
      m("copy-icon", "", "An icon before Copy's label."),
      m("copy-label", "", "Replaces Copy's label."),
      m("share-icon", "", "An icon before Share's label."),
      m("share-label", "", "Replaces Share's label."),
      m("download-icon", "", "An icon before Download's label."),
      m("download-label", "", "Replaces Download's label."),
      m("expand-icon", "", "An icon before Expand's label."),
      m(
        "expand-label",
        "",
        "Replaces Expand's label, both of them: style what it holds by `:state(expanded)`.",
      ),
      m("step-back-icon", "", "An icon before Step back's label."),
      m("step-back-label", "", "Replaces Step back's label."),
      m("step-icon", "", "An icon before Step's label."),
      m("step-label", "", "Replaces Step's label."),
      m("step-to-icon", "", "An icon before Step to cursor's label."),
      m("step-to-label", "", "Replaces Step to cursor's label."),
      m("wrap-icon", "", "An icon before Wrap lines' label."),
      m("wrap-label", "", "Replaces Wrap lines' label."),
    ],
    commands: [
      // The examples' menu is a choice, not a press.
      ...CONTROLS.filter((row) => row.name !== "examples").map((row) =>
        m(`--${row.name}`, "", COMMAND_DOC[row.name] ?? ""),
      ),
      m(
        "--<name>",
        "",
        "Presses the site's control `<name>` (`defineControl`) if its definition says `command: true`; without it the command is ignored, since markup in content may name any control. Every command presses its control with the event: only a trusted press runs or activates.",
      ),
    ],
  },
  {
    tag: "paidia-control",
    className: "PaidiaControl",
    summary:
      "One control of a `paidia-playground`, anywhere on the page: Run, Check, Stop, Reset, Undo reset, Undo, Redo, Edit, Examples, Keymap, Format, Rename, Code actions, Copy, Download, Expand, Step back, Step or Step to cursor, or one a site defined. It finds the playground by `for` (an id in the same tree) or by the playground it is in. With a `<button>` (or any element) inside, it wraps it: the site's element is the control and the element only keeps its `disabled` (`aria-disabled` while that has the focus), `aria-busy` and `aria-pressed` and sends the press; empty, it draws the framework's own button in its shadow root. An empty one reserves the button's box before its code arrives.",
    attributes: attributesOf(
      CONTROL_ATTRIBUTES,
      {
        for: "The id of the `paidia-playground` to control.",
        name: `The control: a built-in's name (${CONTROL_NAMES}) or one the site defined with \`defineControl\`.`,
        output:
          "The output a control such as Run or Copy is for, or several and their parts, named as on `<paidia-output>`; every output by default. Run then produces each of those outputs once, and Pin holds them whole. Copy then copies the text of what is named (its items' text form, plain text only), and is disabled while it has none.",
        unstyled: "Leaves out the default look; what function needs stays.",
        load: LOAD_DOC,
      },
      { name: "ControlName" },
      { name: "ControlName" },
    ),
    properties: [
      viewPlayground(),
      m("messages", "MessageOverrides | undefined", MESSAGES_DOC),
      m("htmlFor", "string", "As the `for` attribute."),
      m("name", "string", "As the `name` attribute."),
      m("output", "string", "As the `output` attribute."),
      m("unstyled", "boolean", "As the `unstyled` attribute."),
      m("load", "string", "As the `load` attribute."),
    ],
    methods: [],
    events: [
      m(
        "playground-bind",
        "{ playground: PlaygroundModel | undefined }",
        "It found, or lost, its model.",
      ),
    ],
    states: [
      m("mounted", "", "The control is bound and drawn or wrapped."),
      m("disabled", "", "The control cannot be pressed now."),
      m("busy", "", "The control's action is in progress."),
      m("running", "", "A run is in progress."),
      m("problem", "", "The package, the engine or a run failed."),
      m(
        "unavailable",
        "",
        "The control does not apply now (an Edit while the code is editable, Examples with none).",
      ),
      m("pressed", "", "A toggle control is on (Keymap)."),
    ],
    parts: [
      m("root", "", "The outer container."),
      BUTTON_PART,
      m("run", "", 'The button, for `name="run"`; the part is the control\'s name.'),
      m("run-label", "", "The button's label; the part is the control's name and `-label`."),
      m("run-size", "", "What follows Run's label before the first press: the download's size."),
      m("stop", "", "The Stop button."),
      m("stop-label", "", "Stop's label."),
      m("reset", "", "The Reset button; while a Reset can be undone, the Undo reset button."),
      m("reset-label", "", "Reset's label."),
      m("undo-reset", "", "The Undo reset button."),
      m("undo-reset-label", "", "Undo reset's label."),
      m("undo", "", "The Undo button."),
      m("undo-label", "", "Undo's label."),
      m("redo", "", "The Redo button."),
      m("redo-label", "", "Redo's label."),
      m("edit", "", "The Edit button."),
      m("edit-label", "", "Edit's label."),
      m("format", "", "The Format button."),
      m("format-label", "", "Format's label."),
      m("rename", "", "The Rename button."),
      m("rename-label", "", "Rename's label."),
      m("code-actions", "", "The Code actions button."),
      m("code-actions-label", "", "Code actions' label."),
      m("pin", "", "The Pin button: holds an output's result to compare later ones with."),
      m("pin-label", "", "Pin's label."),
      m("examples", "", "The button that opens the menu of the examples."),
      m("examples-label", "", "The examples' label."),
      m("examples-menu", "", "The menu of the examples, a `popover`."),
      m("example", "", "An example in the menu."),
      m("keymap", "", "The Vim keys checkbox and its label."),
      m("wrap", "", "The Wrap lines button."),
      m("wrap-label", "", "Wrap lines' label."),
    ],
    slots: [
      m(
        "run-icon",
        "",
        'An icon or any content before the label of `name="run"`; the slot is the control\'s name and `-icon`.',
      ),
      m("run-label", "", "Replaces the label; the name stays the words."),
    ],
    commands: [],
  },
  {
    tag: "paidia-output",
    className: "PaidiaOutput",
    summary:
      "Shows an output of a `paidia-playground`, a part of one or several, anywhere on the page. It finds the playground by `for` (an id in the same tree) or by its `playground` property. Given `items` or a `snapshot`, it draws those instead, with no playground at all if there is none.",
    attributes: attributesOf(OUTPUT_ATTRIBUTES, {
      for: "The id of the `paidia-playground` to show.",
      output:
        "What to show, by the ids the package declares: an output (`run`), a part of one (`run.figures`), a group, or several of these separated by spaces. Parts of one output are one pane, in the order of the run; several outputs are a section each, with its title. The program runs once, however many panes show its parts. Without the attribute, what the playground's first tab shows by default, once its package has said which outputs it has.",
      compare:
        "Compares the output, or parts of one, with another instead of showing it: an output's id, a part, or `pinned`, the result a reader pinned from this output (the `pin` control). Several outputs are shown without comparing, with one console warning. A line diff of what the items say as text, `+` and `-` lines with the `ins` and `del` tokens.",
      layout: "How `compare` draws the diff: `unified` (default) or `split`, side by side.",
      controls: "A run button and the status.",
      chrome: "`full` or `none`.",
      language:
        "For `items` the page gives, which name no package: the language whose renderers draw them.",
      base: "For `items` or a `snapshot` with no playground: where the packages are served from.",
      unstyled: "Leaves out the default look; what function needs stays.",
      load: LOAD_DOC,
    }),
    properties: [
      viewPlayground(),
      m("messages", "MessageOverrides | undefined", MESSAGES_DOC),
      m(
        "snapshot",
        "OutputSnapshot",
        "What is shown: the output's snapshot, `idle` while unbound. Of a part it is the whole output's (`partItems` of `@paidia/core/items` gives the part's items), of several outputs the first one's. Set it (a `playground-items` detail, a stored snapshot) to show that instead, as foreign (`provenance`); its items' buttons work while it is what the playground shows now. `undefined` or `null` takes it back. One that does not fit is a `TypeError`.",
        "OutputSnapshot | ItemsDetail | null | undefined",
      ),
      m(
        "items",
        "Item[]",
        "The items of `snapshot`. Set it to show bare items instead, in place of a `snapshot` set before, as foreign (`provenance`); their buttons do nothing. `undefined` or `null` takes them back. An item that does not fit is a `TypeError`.",
        "Item[] | null | undefined",
      ),
      m(
        "provenance",
        '"site" | "foreign"',
        'Whose the `items` or the `snapshot` set last are: `foreign`, the default, or `site`, which lets the site\'s own item views (`defineItemView`) draw them, and nothing else. Set it after them, once the element is defined (before that it does not count, with one console warning); the next ones are foreign again. Say `site` only of items your site made itself, never of what a program printed or a reader sent; items that a playground made from foreign code stay foreign whatever it says. From a script only: no attribute, page setting or message has it. Any other word is a `TypeError`. https://github.com/paidia-dev/paidia/blob/main/docs/model.md, "Items of your own".',
        '"site" | "foreign" | null | undefined',
      ),
      m("htmlFor", "string", "As `for`."),
      m("output", "string", "As the attribute."),
      m("compare", "string", "As the attribute."),
      m("layout", "string", "As the attribute."),
      m("controls", "boolean", "As the attribute."),
      m("chrome", "string", "As the attribute."),
      m("language", "string", "As the attribute."),
      m("base", "string", "As the attribute."),
      m("unstyled", "boolean", "As the attribute."),
      m("load", "string", "As the attribute."),
    ],
    methods: [],
    events: [
      m(
        "playground-bind",
        "{ playground: PlaygroundModel | undefined }",
        "It found, or lost, its model.",
      ),
      m("playground-render", "{ width: number; height: number }", "Its content's size changed."),
    ],
    states: [
      m("mounted", "", "It has a model, and shows what it says."),
      ...OUTPUT_STATUSES.map((status) => m(status, "", OUTPUT_STATUS_DOC[status])),
      m("stale", "", "It shows an earlier version of the code."),
      m(
        "seeded",
        "",
        "What it shows is not what the last run of its playground gave on the code as it is, so its buttons do nothing: a result it was given, one of older code, or an earlier run's while the last has none.",
      ),
      m(
        "empty",
        "",
        "The run is over and gave this pane nothing to show: `paidia-output:state(empty) { display: none }` hides it.",
      ),
    ],
    parts: [
      m("root", "", "The outer container."),
      m("output", "", "The output."),
      ...sectionParts(),
      m("toolbar", "", "The toolbar, with `controls`."),
      m("title", "", "The title in the toolbar: the output's, the part's or the group's."),
      m("indicator", "", "The status indicator in the toolbar, with `controls`."),
      m("indicator-track", "", "The indicator's ring behind the arc."),
      m("indicator-arc", "", "The indicator's arc."),
      m("indicator-cross", "", "The indicator's mark for a failure."),
      BUTTON_PART,
      m(
        "run",
        "",
        "The Run button; it says Refresh for outputs that are computed on demand alone.",
      ),
      m("run-label", "", "Its label."),
      m("stop", "", "The Stop button, while a run is in progress."),
      m("stop-label", "", "Stop's label."),
      m("status", "", "A line of status: why a run failed or timed out."),
      m("placeholder", "", "The text in an output that has not run."),
      m(
        "degraded",
        "",
        "A note above an output: the build of the language that runs here lacks features the package declares.",
      ),
      m(
        "lacks",
        "",
        "A note above an output: what the build that runs here lacks, as a list in the package's own words.",
      ),
      m(
        "outdated",
        "",
        "A note above an output that may be out of date, as the code has changed since or its session has ended, or that is an earlier run's, as the last one has shown nothing yet or could not run.",
      ),
      m("running", "", "What a run that takes over 3 seconds does, in the place of `outdated`."),
      m(
        "run-time",
        "",
        "The line below an output that says how long its run took, where the site asks for it (`configure({ showRunTime: true })`).",
      ),
      m("remote", "", "The question whether the code may go to the site's remote, in an output."),
      m("remote-text", "", "Its words, with the host's name."),
      m("remote-send", "", "Its button that agrees and runs."),
      m("remote-cancel", "", "Its button that closes it."),
      ...itemParts(),
    ],
    slots: [
      m("run-icon", "", "An icon or any content before Run's label."),
      m("run-label", "", "Replaces Run's label, and Refresh's; its name stays the words."),
      m("stop-icon", "", "An icon before Stop's label."),
      m("stop-label", "", "Replaces Stop's label."),
    ],
    commands: [],
  },
  {
    tag: "paidia-tabs",
    className: "PaidiaTabs",
    summary:
      "A group of whole `paidia-playground`s of which one shows at a time, under a row of tabs: the same example in several languages, or in several versions. Each child element is a tab, named by its playground's `label`, else by its language. Each playground keeps its own code, engine and outputs; one that has not been shown loads nothing.",
    attributes: attributesOf(TABS_ATTRIBUTES, {
      label:
        "The name of the row of tabs, for screen readers: say what the reader chooses, such as `Language`.",
      sync: "A name: what the reader chooses in one group is chosen in every group of this name that has such a tab, on this page and, kept in the browser's `localStorage`, on the site's other pages. Two tabs are the same choice if their playgrounds' `label`s are equal, or without one their `language`s.",
      unstyled: "Leaves out the default look; what function needs stays.",
    }),
    properties: [
      m("label", "string", "As the `label` attribute."),
      m("sync", "string", "As the `sync` attribute."),
      m("unstyled", "boolean", "As the `unstyled` attribute."),
    ],
    methods: [
      m(
        "show",
        "(playground: Element) => Promise<void>",
        "Shows the tab of this playground, or of an element inside it. It is not the reader's choice: other groups stay as they are, and nothing is kept.",
      ),
    ],
    events: [],
    states: [m("mounted", "", "The tabs are drawn.")],
    parts: [
      m("root", "", "The container of the row of tabs."),
      m("tabs", "", "The row of tabs."),
      BUTTON_PART,
      m("tab", "", "One tab."),
      m("caption", "", "The name in the row of the tabs where there is one: no tab."),
    ],
    slots: [],
    commands: [],
  },
];

/** The names `specs.ts` implements for a tag, by kind. */
export function implemented(tag: string) {
  const spec = [paidiaPlayground, paidiaOutput, paidiaControl, paidiaTabs].find(
    (s) => s.tag === tag,
  );
  if (!spec) throw new Error(`no element ${tag}`);
  return {
    attributes: [...spec.attributes],
    properties: [
      ...new Set([
        ...spec.reflected.map((r) => r.name),
        ...Object.keys({ ...spec.held, ...spec.early }),
        ...(spec.lazy ?? []),
        ...(spec.form ? ["form", "labels"] : []),
      ]),
    ],
    methods: [...spec.methods, ...(spec.queued ?? [])],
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
        path: "dist/element/index.js",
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
            declaration: { name: e.className, module: "dist/element/index.js" },
          })),
          ...API.map((e) => ({
            kind: "custom-element-definition",
            name: e.tag,
            declaration: { name: e.className, module: "dist/element/index.js" },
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

<!-- Printed from packages/element/api.ts by packages/adapters/gen/write.ts --write. -->

The reference of the custom elements. \`@paidia/core/element/define\` defines
them under these names; \`@paidia/core/element\` exports the classes alone. How to use them is in
[sites.md](sites.md); the look, with every custom property and how to add a stylesheet, is in
[styling.md](styling.md); what the sandbox holds, and that the site's \`run()\` of a link's
program waits for the reader, is in [sandbox.md](sandbox.md). A member that is not listed here is not
part of the API.

The same description prints the wrappers (\`@paidia/react\`, \`@paidia/preact\`, \`@paidia/vue\`, \`@paidia/svelte\`, \`@paidia/solid\`, \`@paidia/angular\`), the JSX and
template types of the bare elements (\`@paidia/solid/types\`, \`@paidia/vue/types\`, \`@paidia/svelte/types\`) and the editors'
data (\`custom-elements.json\`, \`html-custom-data.json\`, \`web-types.json\`). Each wrapper spells a prop as its framework spells the attribute. In the React and Preact wrappers an
attribute is the camelCase DOM property (\`storageKey\`, \`readOnly\`, \`htmlFor\`, \`className\`, \`runTimeoutMs\`); in the Solid, Vue and Svelte
wrappers and in Angular's inputs it is the attribute's own name, camelCased (\`readonly\`, \`storageKey\`, \`for\`,
\`class\`, \`runTimeout\`). In the React, Preact and Solid wrappers the code is \`value\` and
\`defaultValue\`, \`setup\`, \`prelude\`, \`tests\`, \`stdin\`, \`hints\`, \`solution\`, \`afterCode\`, \`files\`, \`noteList\` and \`examples\` are props set as properties, a slot is a prop
(\`runIcon\`), and an event \`playground-x\` is the prop \`onX\` (\`playground-state\` is \`onState(state)\`).
A Vue event is \`@x\` and a Svelte one the prop \`onx\` (Svelte 5.7 or later). An edit, \`playground-change\`, is \`onChange(value, detail)\` in
React, \`onInput\` in Preact and Solid, \`@input\` beside \`v-model\` in Vue, and \`oninput\` beside \`bind:value\` in Svelte. The
handler of a cancelable event (\`playground-ask\`) is given the event beside the detail, in every wrapper.
Angular's components (Angular 22 or later) take signal inputs and outputs (\`[(value)]\`, \`[formField]\`,
\`(edited)\`; \`(ask)\` emits the event), and \`@paidia/angular\` reads the model as signals; \`@angular/forms\` 22 or later is for
\`[formField]\`. [frameworks.md](frameworks.md) has the rest.

\`upgrade(selector?, options?)\` (from \`@paidia/core/element\`; or \`data-upgrade="<selector>"\` on the
one script in \`<head>\` that loads \`define.js\`) wraps plain \`<pre><code class="language-x">\` blocks, the default
selector, in a \`<paidia-playground>\`. A block gives the element its text, its language (a class
\`language-x\`, \`lang-x\` or \`highlight-x\`, \`data-lang\` or \`data-language\`, or Pandoc's \`sourceCode x\`, on the
\`<code>\`, the \`<pre>\` or the one or two \`<div>\`s around it: the output of Hugo, MkDocs, Sphinx, Jekyll,
Zola, mdBook and Pandoc, https://github.com/paidia-dev/paidia/blob/main/docs/sites.md) and these \`data-pg-*\` attributes only: \`id\`, \`depends-on\`, \`markers\` (lines and plain text; a
\`/regex/\` is dropped), \`argv\`, \`title\`, \`label\`, \`tabs\`, \`editor\` (\`none\`, \`plain\`, \`basic\`, \`full\`), \`inputs\`, \`readonly\`, \`autorun\` and \`wrap\` (flags). It never gives
\`remote\`, \`base\`, \`scope\`, \`storage\`, \`storage-key\`, \`share\` or \`load\`, and only a language the
base's index lists is upgraded. What the site says for every playground (\`configure({ defaults })\`) holds for
these too, and a flag that says \`false\` (\`data-pg-wrap="false"\`) turns it off for one block. This wrap is the only change an element makes to the page's nodes.
With \`{ observe: true, signal }\` it also upgrades blocks that arrive later, one pass per frame, until
the signal aborts; \`data-upgrade\` observes.

An element loads its code when it comes within one viewport of the visible area, or when its
\`load\` attribute says (\`idle\`, \`click\`, \`eager\`); a page below the fold downloads only
\`define.js\` until the reader scrolls near. Every element answers before its code has loaded:
attributes and their properties work at once, and \`run()\`, \`activate()\`, \`reset()\` or \`ready\` loads
the code at once and returns a promise that waits for it; \`stop()\`, \`release()\` and \`focus()\`
return nothing and act once the code is in. A playground makes its model when it is in a document: on an element
that is not, these promises wait until it is inserted. A property set from script, or a method's
argument, of the wrong type is a \`TypeError\` that names the element and the member
(\`<paidia-playground>.examples: …\`): a setter, \`stop()\`, \`release()\` and \`focus()\` throw it, and \`run()\`,
\`activate()\` and \`reset()\` reject with it, as a WebIDL operation does. \`null\` and \`undefined\`
restore a property's default.

What a page sets as a property stays until it sets the property again, or changes the attribute of the same name
(\`live\`, \`storage\`, \`markers\`): a new model of the element has it too, and it reads back in one form before and
after the code has loaded. It wins over the \`<template>\` of the same part.

Markup never stops an element. An attribute with a value it does not take (\`editor="nome"\`) counts as absent, and
a list keeps the words it knows. The console says it once, with the element, the value and what fits; it
does so too for a name in \`tabs\` or \`live\` that the package does not have, a name in \`toolbar\` that is no
control, and a \`for\` that has named no playground a second after the page has loaded. An empty number or list of
words counts as absent, without a warning. The words of a list stand apart by white space. A flag
(\`wrap\`, \`readonly\`, a type \`boolean\` below) is on where it stands, unless its value is \`false\`; a build
(\`paidia pages\`) reads it so too.

## For a page that produces HTML

These hold for any page, however it is made (a static generator, a framework that re-renders, a
script):

1. An element never changes its light DOM, its attributes or its siblings, with these exceptions,
   which a framework that renders those nodes must leave to the element:
   - \`upgrade()\`'s one wrap;
   - a \`<paidia-control>\`'s own \`data-pg-act\` and \`data-pg-disabled\`, the \`disabled\`,
     \`aria-disabled\`, \`aria-busy\` and \`aria-pressed\` of the site's element it wraps (only those it set itself), and
     the \`<span data-pg-view>\` it appends for a site control's \`view\`;
   - the \`<div slot="…" data-pg-item>\` that a \`<paidia-playground>\` or a \`<paidia-output>\` appends for each item
     that a site's item view draws;
   - the \`aria-busy\` of the Run that a build wrote into a \`<paidia-playground>\`, while the element's code loads after a press on it;
   - the \`<p class="pg-not-loaded" slot="not-loaded">\` that a \`<paidia-playground>\` appends where its code did not come a second
     time, which tells the reader to load the page again. It goes once the code comes.

   Around it an element changes one thing: where a share link names a \`<paidia-playground>\`, each \`<details>\` it is in
   gets \`open\`, and each element it is in that the page hides until it is found loses its \`hidden\`.
2. Removing an element and putting it back in the same task (a framework moving a node, also
   across \`await\`s of promises) keeps its editor, its selection and its undo history; a removal
   that lasts past the task tears it down.
3. The page's text is live: a change to the code in the light DOM (the \`<pre><code>\`) after the start
   is the site's new text, as a write of \`value\`, and what Reset brings back, unless point 4 says otherwise. A
   change of any other \`<template>\` the element reads (its tests, hints, examples, computed outputs, …) counts
   too, whether the template is replaced or edited in place (its \`innerHTML\` or \`content\`). The same text keeps
   the reader's edits. Of a change of the code and a write of \`value\` the later one holds, also while the
   element is out of the page. Nothing runs by itself.
4. Every write of \`value\` counts: after \`element.value = text\` it reads \`text\`, whatever the reader has
   typed. Writing a text back at once, in the listener that hears of it, changes nothing. A page that
   writes it back later, once a slow store has it, would take away what the reader typed since: it
   compares the text with those it was told. The packages for React, Preact, Vue and Solid do that
   ([frameworks.md](frameworks.md)); in Svelte and Angular the binding takes each text at once.
   A text written into the light DOM is different. One that the element reported (a \`playground-change\`,
   \`input\` or \`change\`) since the site's last write is an echo there, and is ignored. The element
   remembers the last 32 texts it reported, also through a change that makes its playground anew (another
   \`language\`, a while out of the page). A text written back so is not the page's own: Reset, a form's reset
   and \`value = null\` bring back the last one that was. Nor is a share link's program that the page writes
   into any playground, as \`value\` or as its code, with other spaces and line breaks too: it waits there for
   the reader's Run ([sandbox.md](sandbox.md)).
5. \`<paidia-playground>\` is form-associated: \`name\`, \`value\`, \`form\` and \`labels\` as a
   \`<textarea>\` has them, and a read-only \`defaultValue\`, the page's own text. The form submits the code under
   \`name\` (before the element's code has loaded, the page's text); a form reset is \`reset()\`; a disabled
   \`<fieldset>\` makes it read-only with its controls unavailable; the browser's restored form state fills it in as the reader's
   edit, but only where the code is not read-only and \`storage\` keeps the reader's edits, and never
   a share link's text: a foreign text gives the form no state to restore. A \`<label>\`
   focuses the editor. \`input\` fires per change by the reader, \`change\` when the reader leaves the
   editor with the code changed, both after \`value\` holds the text.
6. The framework's event names are lowercase ASCII with dashes (a site feature's have a dot,
   \`acme.graded\`); each event bubbles and is composed; every detail is JSON but
   \`playground-bind\`'s, which holds the model.

## Extending

What a site adds to the framework. Each seam is the site's own page code,
registered by name from its own script; none can lower a sandbox switch, reach a frame or a
port, or be named by content. Foreign code (a share link) and foreign packages never reach a
site's view.

**An item view** draws one of your own kinds, \`application/vnd.<package>.<name>+json\`:

\`\`\`ts
import { defineItemView } from "@paidia/core/element";
import { schema } from "@paidia/core/items";

defineItemView({
  kind: "application/vnd.acme.chart+json",
  schema: schema.object({ points: schema.array(schema.number()) }),
  view(host, item, ctx) {
    const line = document.createElement("p");
    host.append(line);
    const draw = (data) => (line.textContent = data.points.join(", "));
    draw(item.data);
    return { update: (next) => draw(next.data), destroy: () => line.remove() };
  },
});
\`\`\`

- A \`schema\` is required: the framework checks the item's data with it, copies the item and freezes
  it before the view sees it. An item that fails is drawn the built-in way, with one console error
  per kind.
- Refused at the call, with a \`TypeError\` that names the member: \`text/html\` and the other
  kinds the framework draws, a name with no package, a kind that has a view already, a missing
  \`schema\`, a \`view\` that is no function.
- \`host\` is an element in the output's light DOM, slotted into its shadow tree: your stylesheet
  and your framework's contexts reach it. Make nodes with the DOM or with your framework, never
  from a string of markup. \`ctx\` is \`{ language, translator, linker, output, act, feature }\`: the
  words, the links to the document, the item's output and actions, and \`feature(name)\`, the frozen
  API of a feature the playground installed (\`ctx.feature("steps")?.inspect(ctx.output, item.id,
  tag)\`). A view that throws is replaced by the built-in one.
- An item of foreign code or a foreign package is never given to a view.

**In a framework**, write the view as a component of it: \`itemView(Component)\` and
\`controlView(Component)\` of \`@paidia/react\`, \`@paidia/preact\`, \`@paidia/vue\`, \`@paidia/svelte\`, \`@paidia/solid\` and
\`@paidia/angular\` return the \`view\` for \`defineItemView({ view })\` or \`defineControl({ view })\`. The
component gets the props \`item\` and \`ctx\` (a control: \`control\`, \`context\`, \`version\`) and is
drawn through the wrapper that owns the element (React and Preact \`createPortal\`, Vue
\`<Teleport>\`, Svelte \`mount\` with the owner's contexts, Solid \`<Portal>\`, Angular
\`createComponent\` with the owner's injector), so the site's contexts and providers reach it.
Props are updated in place; the component unmounts with the view. A host no wrapper owns (a bare
element) gets a root of its own, and no contexts; Angular has none to give and draws the
built-in view.

A control's view in React; the others differ only in how a component is written. The button follows
the page's tests and the page's language, since \`version\` changes with the playground:

\`\`\`jsx
import { defineControl } from "@paidia/core/controls";
import { registerMessages } from "@paidia/core/i18n";
import { controlView } from "@paidia/react";

const words = registerMessages("acme", { submit: "Submit" }, { tag: "de", texts: { submit: "Abgeben" } });

function Submit({ control, context }) {
  const { label, disabled } = control.state(context.translator());
  return (
    <button type="button" disabled={disabled} onClick={(event) => control.press(event.nativeEvent)}>
      {label}
    </button>
  );
}

defineControl({
  name: "acme.submit",
  state: ({ checks }, t) => ({ label: t(words.key("submit")), disabled: checks?.ok !== true }),
  press: async (pg) => {
    await fetch("/submit", { method: "POST", body: pg.code });
  },
  view: controlView(Submit),
});
\`\`\`

\`state\` gets the playground's whole snapshot, your features' keys among them
(\`snapshot.ext?.["acme.points"]\`), and over it what only the view knows, such as the \`output\` it
stands for. \`<paidia-control name="acme.submit">\` draws the view; in \`toolbar="run acme.submit"\` the control is a
button of the toolbar, with the same label, state and press.

**A feature** adds behaviour to the playgrounds that ask for it, by id (with a dot):

\`\`\`ts
import { configure } from "@paidia/core/element/define";

configure({
  features: {
    "acme.grader": {
      when: { option: ({ attributes }) => attributes.has("data-grade") },
      load: () => import("./grader.ts"),
    },
  },
});
\`\`\`

\`when\` holds a built-in feature's conditions, each asked with plain frozen data and the first that
holds loading it: \`option({ language, attributes, options })\` (the playground's declarations),
\`manifest(manifest, declarations)\` and \`placement(placement, declarations)\` once the engine's
connection is made. A playground made in script names more in its \`features\` option
(\`createPlayground({ features: ["acme.grader"] })\`). \`load\` is a lazy
import of a module whose default export, or \`feature\`, is a \`Feature\` of \`@paidia/core\` named the same.
\`load\` is the site's own import, like any script of the page: what it loads, and that file's
integrity, are the site's.
Features see the public model only (\`FeatureHost\`), whose interface is stable from 1.0.0 like the rest of the API. A feature's events
(\`host.emit\`) reach the page from \`<paidia-playground>\`, and its states (\`host.state\`,
\`acme--graded\`) are the element's \`:state()\`.

**CodeMirror extensions** (the \`basic\` and \`full\` editors): \`configure({ editorExtensions })\` takes an
array or a lazy import of a module whose default export or \`extensions\` are them, and the
\`editorExtensions\` property of a playground adds its own. They come after the editor's own, whose
keys and marks keep their precedence: a keymap that takes one of
[the editor's keys](playgrounds.md#the-editor) needs CodeMirror's \`Prec.high\`. An edit that an extension
makes by itself makes the code foreign unless it names a \`userEvent\`
([sandbox.md](sandbox.md#programs-from-elsewhere)). A bundler must give the
site and Paidia one copy of \`@codemirror/state\` and \`@codemirror/view\`; a failed load leaves the
editor without them. A completion source of yours needs CodeMirror's \`autocompletion()\` beside it: the
editor has a completion of its own only while a language server answers (\`full\`).

**Words:** \`registerMessages\` of \`@paidia/core/i18n\` takes the texts of your controls, features and views,
by language; their \`t\`, and \`ctx.translator()\` and \`context.translator()\` of a view, say them in the page's language
([styling.md](styling.md#strings-and-languages)).

**Defaults:** \`configure({ defaults })\` says an attribute for every playground of the page
([sites.md](sites.md#defaults-for-every-playground)); the Markdown plugins' \`defaults\` write it into the page, and
their \`allow\` says which fence options content may use ([fences.md](fences.md)). A property that reflects its
attribute reads what the attribute says, not the site's default: \`wrap\` is \`false\` and \`toolbar\` is \`""\` on
a playground that says neither. \`storage\` and \`live\` read what holds.

**Reports:** \`paidia site\` and \`paidia check\` with \`--modules\` (and \`--json\`) print the modules
a playground of each package loads and their sizes.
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
    for (const [title, rows, head] of sections) {
      if (rows.length > 0) parts.push(`\n### ${title}\n\n${table(rows, head)}`);
      if (title === "Events" && e.forwards) parts.push(`\n${e.forwards}\n`);
    }
  }
  return parts.join("");
}
