/**
 * Prints the table of `docs/playgrounds.md` of what a playground can go without, between its markers
 * (`switches`, docs/plan.md D228): each thing, whether it is there by itself, the word that changes that for one
 * playground and for a site, and the modules it brings. The words are read against `ATTRIBUTES` and the
 * modules are `MODULES`' (`gen.test.ts`).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  ATTRIBUTES,
  type AttributeRow,
  type EditorAid,
  type PlaygroundAttribute,
  propertyOf,
} from "../../data/attributes.ts";
import { MODULES, type ModuleName } from "../../element/modules.ts";

const file = join(import.meta.dirname, "..", "..", "..", "docs", "playgrounds.md");

export interface Switch {
  readonly what: string;
  /** Whether it is there by itself. */
  readonly on: boolean;
  /** What the attribute says for the other: a flag's is empty. */
  readonly value: string;
  readonly modules?: readonly ModuleName[];
  /** What comes that is no module: a server, an engine. */
  readonly also?: string;
}

/** The attributes a site may say for all: one that gains a default has no line here until it is written. */
type Attribute = {
  [K in PlaygroundAttribute]: (typeof ATTRIBUTES)[K]["site"] extends "all" | "page" ? K : never;
}[PlaygroundAttribute];

const on = (value: string, what: string, ...modules: ModuleName[]): Switch => ({
  what,
  on: true,
  value,
  modules,
});
const off = (value: string, what: string, ...modules: ModuleName[]): Switch => ({
  ...on(value, what, ...modules),
  on: false,
});

/** Each part of the editor that `disable` names. */
const AIDS: Readonly<Record<EditorAid, readonly [what: string, ...modules: ModuleName[]]>> = {
  "syntax-highlighting": ["The code's colours, with every `editor`", "highlighter"],
  "line-numbers": ["The line numbers"],
  "active-line": ["The ground of the cursor's line"],
  "closing-brackets": ["The bracket or quote that closes the one typed"],
  search: ["The search in the code; without it Ctrl/⌘+F is the browser's", "editor-search"],
  problems: ["The problems: underlines, texts, F8 and the list", "editor-problems", "code-link"],
  completion: ["Completion"],
  hover: ["The type or text under the pointer"],
  "signature-help": ["The signature of the call being typed"],
  "inlay-hints": ["Types and names written between the code"],
  "semantic-tokens": ["The server's colours over the grammar's"],
  highlight: ["The other places of the name at the cursor", "editor-capable"],
  folding: ["Folding", "editor-capable"],
  definition: ["Going to a definition", "editor-pointer", "editor-library"],
  references: ["The list of references", "editor-refactor"],
  rename: ["Rename", "editor-refactor"],
  "code-actions": ["Fixes and other actions", "editor-refactor"],
  format: ["Format"],
};

export const SWITCHES: Readonly<Record<Attribute, readonly Switch[]>> = {
  chrome: [on("none", "Everything but the editor: toolbar, tabs and outputs")],
  toolbar: [
    on("none", "Every button; the bar with the language's name stays"),
    on("default -reset", "One button of the stock toolbar, here Reset"),
    off("default copy", "One more button, here Copy", "control-copy"),
  ],
  tabs: [on("none", "The outputs and their tabs")],
  editor: [
    on("none", "The editor: the code stays as text, read-only", "editor-basic"),
    on("plain", "CodeMirror: the browser's own text field instead", "editor-basic"),
    {
      ...on("basic", "The language server's help", "lsp", "lsp-editor", "editor-lsp"),
      also: "the package's language server",
    },
  ],
  readonly: [on("", "Typing in the code")],
  disable: Object.entries(AIDS).map(([word, [what, ...modules]]) => on(word, what, ...modules)),
  inputs: [
    off(
      "",
      "Fields for standard input, arguments, options and parameters",
      "input",
      "input-fields",
    ),
  ],
  wrap: [off("", "Long lines broken, not scrolled")],
  keymap: [off("vim", "Vim's keys", "editor-vim")],
  live: [off("run", "A run after each pause in typing, once the reader pressed Run")],
  autorun: [{ ...off("", "A run without a press", "autorun"), also: "the engine" }],
  start: [
    { ...off("focus", "The language started before Run, here on focus"), also: "the engine" },
  ],
  preload: [
    {
      ...off("files", "The language downloaded behind the page", "preload", "ahead"),
      also: "the engine",
    },
  ],
  load: [on("click", "The playground's own scripts before the reader clicks it", "playground")],
  storage: [off("local", "The reader's edits kept in this browser", "stored", "storage-codec")],
  share: [off("", "A link that carries the code", "share", "storage-codec")],
  // Bounds, which are always there.
  "run-timeout": [],
  "follow-delay": [],
};

/** The site's word: a property of its defaults, as `configure()` and the plugins take it. */
function siteWord(name: string, value: string): string {
  const row: AttributeRow = ATTRIBUTES[name as Attribute];
  const said = value === "" ? "true" : JSON.stringify(value);
  return `\`${propertyOf(name, row)}: ${said}\`${row.site === "page" ? " (not in a build)" : ""}`;
}

/** What it brings; of what is there by itself, also which part comes only once the reader uses it. */
function brings({ on, modules = [], also }: Switch): string {
  const name = (module: ModuleName) =>
    `\`${module}\`${on && MODULES[module].loads === "use" ? " once used" : ""}`;
  return [...modules.map(name), ...(also ? [also] : [])].join(", ") || "–";
}

/** The table: what is there by itself first. */
export function switchesTable(): string {
  const all = Object.entries(SWITCHES).flatMap(([name, rows]) =>
    rows.map((row) => ({ name, row })),
  );
  const line = ({ name, row }: (typeof all)[number]) =>
    `| ${row.what} | ${row.on ? "yes" : "no"} | \`${name}${row.value && `="${row.value}"`}\` | ${siteWord(name, row.value)} | ${brings(row)} |`;
  return [
    "| What | By itself | One playground | Every playground | Its modules |",
    "|---|---|---|---|---|",
    ...[...all.filter(({ row }) => row.on), ...all.filter(({ row }) => !row.on)].map(line),
  ].join("\n");
}

/** `docs/playgrounds.md` with the table between its markers. */
export function playgroundsMarkdown(md = readFileSync(file, "utf8")): string {
  const [begin, end] = ["<!-- switches:begin -->", "<!-- switches:end -->"];
  const from = md.indexOf(begin);
  const to = md.indexOf(end);
  if (from < 0 || to < from) throw new Error("docs/playgrounds.md: no switches markers");
  return `${md.slice(0, from)}${begin}\n${switchesTable()}\n${md.slice(to)}`;
}
