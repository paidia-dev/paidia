/**
 * What each element is, as data: its attributes (its table in `data/attributes.ts`, D139), its
 * properties and methods and how each behaves before the implementation chunk is there
 * (docs/plan.md D69), and the elements its implementation needs (D110). Each spec is checked
 * against the members its chunk implements and against its table: a name the chunk does not
 * implement does not compile. `shell.ts` makes the classes from these; `api.ts` documents them.
 */
import type { MessageOverrides } from "../core/i18n.ts";
import type {
  Live,
  PlaygroundModel,
  PlaygroundOptions,
  RunResult,
  StorageOption,
} from "../core/facade.ts";
import {
  ATTRIBUTES,
  type AttributeTable,
  CONTROL_ATTRIBUTES,
  OUTPUT_ATTRIBUTES,
  parseAttribute,
  propertyOf,
  SESSION_NAME,
  TABS_ATTRIBUTES,
} from "../data/attributes.ts";
import { parsePreload, preloads } from "../data/preload.ts";
import { saveData } from "../data/save-data.ts";
import { parseVariant, variantOption } from "../data/variant.ts";
import type { Marker } from "../data/fence.ts";
import type { Note, SiblingFile } from "../data/notes.ts";
import type { OutputSnapshot } from "../data/snapshot.ts";
import { settings } from "../kernel/index.ts";
import type { Item } from "../protocol/outputs.ts";
import {
  array,
  formatIssues,
  type Issue,
  instance,
  is,
  number,
  object,
  oneOf,
  optional,
  record,
  refine,
  type Schema,
  string,
  tuple,
  union,
  unknown,
} from "../protocol/schema.ts";
import {
  codeOf,
  type ExampleItem,
  exampleTemplates,
  hintsOf,
  idleSnapshot,
  isModel,
  liveOf,
  noteParsed,
  notePartsOf,
  storageOf,
  templateText,
} from "./early.ts";
import type { Check, ShellSpec, TypedSpec } from "./shell.ts";

/** A method of the model the element forwards with nothing to return: it runs once the model is there. */
type Queued<K extends keyof PlaygroundModel> = PlaygroundModel[K] extends (
  ...args: infer A
) => unknown
  ? (...args: A) => void
  : never;

/** The members every view element has: the playground it shows, and its own words. */
export interface BoundMembers {
  /** The model shown; set: a model, a `<paidia-playground>`, or nothing (`for` decides). */
  get playground(): PlaygroundModel | undefined;
  set playground(value: unknown);
  get messages(): MessageOverrides | undefined;
  set messages(value: unknown);
}

/**
 * What `<paidia-playground>`'s chunk implements of the element's members (`api.ts` documents them):
 * a form control's, its content's, the model (`playground`, `ready`) and the reader's five actions.
 * Everything else is the model's: `(await element.ready).feature("marks")` (D137).
 */
export interface PlaygroundMembers {
  get value(): string;
  set value(value: unknown);
  readonly defaultValue: string;
  get setup(): string | undefined;
  set setup(value: unknown);
  get prelude(): string | undefined;
  set prelude(value: unknown);
  get tests(): string | undefined;
  set tests(value: unknown);
  get stdin(): string | undefined;
  set stdin(value: unknown);
  get hints(): readonly string[] | undefined;
  set hints(value: unknown);
  get solution(): string | undefined;
  set solution(value: unknown);
  get afterCode(): string | undefined;
  set afterCode(value: unknown);
  get files(): readonly SiblingFile[] | undefined;
  set files(value: unknown);
  get noteList(): readonly Note[] | undefined;
  set noteList(value: unknown);
  get examples(): readonly ExampleItem[];
  set examples(value: unknown);
  get live(): Live;
  set live(value: unknown);
  get storage(): StorageOption;
  set storage(value: unknown);
  readonly playground: PlaygroundModel | undefined;
  get messages(): MessageOverrides | undefined;
  set messages(value: unknown);
  get editorExtensions(): PlaygroundOptions["editorExtensions"];
  set editorExtensions(value: unknown);
  get markers(): string | readonly Marker[];
  set markers(value: unknown);
  readonly ready: Promise<PlaygroundModel>;
  run: (...args: Parameters<PlaygroundModel["run"]>) => Promise<RunResult>;
  activate: (...args: Parameters<PlaygroundModel["activate"]>) => Promise<void>;
  reset: () => Promise<void>;
  stop: Queued<"stop">;
  release: Queued<"release">;
  focus: Queued<"focus">;
}

/** What `<paidia-output>`'s chunk implements. */
export interface OutputMembers extends BoundMembers {
  /** What is shown; set: what to show instead of the playground's output. */
  get snapshot(): OutputSnapshot;
  set snapshot(value: unknown);
  get items(): Item[];
  set items(value: unknown);
}

/** What `<paidia-control>`'s chunk implements. */
export type ControlMembers = BoundMembers;

/** What `<paidia-tabs>`'s chunk implements. */
export interface TabsMembers {
  show: (playground: Element) => Promise<void>;
}

// What a page may set a property to, or give a method (D69): anything else is a `TypeError` at the
// call that names it. `null` and `undefined` are always allowed: they unset.

/** A shell's check of a value by `schema`. */
const fits =
  (schema: Schema<unknown>): Check =>
  (value, path) => {
    const issues: Issue[] = [];
    if (schema.check(value, path, issues)) return undefined;
    return formatIssues(issues);
  };

const object_ = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;
const fn = (what: string) =>
  refine(unknown(), (v) => (typeof v === "function" ? undefined : `expected ${what}`));
const MARK = optional(oneOf(["ins", "del"]));
const CHECK = {
  text: string(),
  session: refine(string(), (name) =>
    SESSION_NAME.test(name)
      ? undefined
      : 'a name of letters, digits, ".", "_" and "-", at most 64, starting with a letter or digit',
  ),
  /** `variant`: the attribute's text, or the list itself. */
  variant: refine(unknown(), (value) =>
    (typeof value === "string" ? parseVariant(value) !== undefined : is(variantOption, value))
      ? undefined
      : '"auto", "single", "threads", or indices of variants in the manifest\'s order',
  ),
  /** `live`: the attribute's words as one text, or the outputs' ids. */
  live: union([string(), array(string())]),
  storage: union([
    oneOf(ATTRIBUTES.storage.values),
    refine(unknown(), (v) =>
      object_(v) && ["list", "load", "save", "delete"].every((k) => typeof v[k] === "function")
        ? undefined
        : `expected one of ${ATTRIBUTES.storage.values.join(", ")}, or a ProgramStorage (list, load, save, delete)`,
    ),
  ]),
  // The shape of the files and the notes: the `notes` feature checks each in full and drops what
  // does not fit, as it does with `createPlayground()`'s.
  files: array(object({ name: string(), text: string() })),
  notes: array(object({ kind: string(), range: object({}) })),
  /** An exercise's hints (D172). */
  hints: array(string()),
  examples: array(
    object({
      id: optional(union([string(), number()])),
      label: optional(string()),
      name: optional(string()),
      code: string(),
    }),
  ),
  // An entry that is no text is dropped where the texts are read (docs/styling.md, strings).
  messages: record(unknown()),
  editorExtensions: union([array(unknown()), fn("an array of extensions or a function")]),
  markers: union([
    string(),
    array(
      union([
        object({ lines: tuple([number(), number()]), type: MARK, label: optional(string()) }),
        object({ text: union([string(), instance(RegExp, "RegExp")]), type: MARK }),
      ]),
    ),
  ]),
  playground: refine(unknown(), (v) =>
    isModel(v) || (typeof Element !== "undefined" && v instanceof Element)
      ? undefined
      : "expected a playground (a model or a <paidia-playground> element)",
  ),
  // A snapshot's and an item's shape: the view checks each item in full when it draws it, and
  // drops one that does not fit (`validateSnapshot`, `validateItems`).
  snapshot: object({ output: string(), items: array(object({ kind: string() })) }),
  items: array(object({ kind: string() })),
  /** `run()`'s outputs: an id or ids. */
  outputs: union([string(), array(string())]),
  options: record(unknown()),
  element: refine(unknown(), (v) =>
    typeof Element !== "undefined" && v instanceof Element ? undefined : "expected an element",
  ),
} satisfies Record<string, Schema<unknown>>;
const CHECKS = Object.fromEntries(
  Object.entries(CHECK).map(([name, schema]) => [name, fits(schema)]),
) as { readonly [K in keyof typeof CHECK]: Check };

const none = () => undefined;
const empty = () => [];

/** The elements of the host's root that an attribute names, one id per word. */
const named =
  (attribute: string) =>
  (host: HTMLElement): Element[] => {
    const root = host.getRootNode();
    if (!(root instanceof Document || root instanceof ShadowRoot)) return [];
    return (host.getAttribute(attribute) ?? "")
      .split(/\s+/)
      .filter(Boolean)
      .flatMap((id) => root.getElementById(id) ?? []);
  };

/**
 * A table's observed names, and the properties that are an attribute's value: every row's but
 * those the implementation owns (`early`) and those `bare` names, which have no property.
 */
function observe<T extends AttributeTable>(
  table: T,
  early: object,
  bare: readonly (keyof T & string)[] = [],
): Pick<TypedSpec<unknown, T>, "table" | "attributes" | "reflected"> {
  const names = Object.keys(table) as (keyof T & string)[];
  return {
    table,
    attributes: names,
    reflected: names.flatMap((attribute) => {
      const row = table[attribute] as T[keyof T];
      const name = propertyOf(attribute, row);
      if (name in early || bare.includes(attribute)) return [];
      return [{ name, attribute, type: row.type }];
    }),
  };
}

/** The attribute `notes`: the templates of notes, the text after the code and the files count (D96). */
const notesOn = (host: HTMLElement): boolean =>
  parseAttribute(ATTRIBUTES.notes.type, host.getAttribute("notes"));

/** `<paidia-playground>`'s members before its chunk is there. */
const playgroundEarly = {
  value: codeOf,
  defaultValue: codeOf,
  setup: (host) => templateText(host, "setup"),
  prelude: (host) => templateText(host, "prelude"),
  tests: (host) => templateText(host, "tests"),
  stdin: (host) => templateText(host, "stdin"),
  hints: hintsOf,
  solution: (host) => templateText(host, "solution"),
  afterCode: (host) => notePartsOf(host, notesOn(host)).after,
  files: (host) => notePartsOf(host, notesOn(host)).files,
  noteList: none,
  examples: exampleTemplates,
  live: (host) => liveOf(parseAttribute("words", host.getAttribute("live"))),
  storage: (host) => storageOf(host.getAttribute("storage")),
  playground: none,
  messages: none,
  editorExtensions: none,
  markers: (host) => host.getAttribute("markers") ?? "",
} satisfies TypedSpec<PlaygroundMembers, typeof ATTRIBUTES>["early"];

export const paidiaPlayground: ShellSpec = {
  tag: "paidia-playground",
  // `argv` and `inputs` have no property of their own (D91).
  ...observe(ATTRIBUTES, playgroundEarly, ["argv", "inputs"]),
  early: playgroundEarly,
  writable: [
    "value",
    "setup",
    "prelude",
    "tests",
    "stdin",
    "hints",
    "solution",
    "afterCode",
    "files",
    "noteList",
    "examples",
    "live",
    "storage",
    "messages",
    "markers",
    "editorExtensions",
  ],
  checks: {
    setup: CHECKS.text,
    prelude: CHECKS.text,
    tests: CHECKS.text,
    stdin: CHECKS.text,
    hints: CHECKS.hints,
    solution: CHECKS.text,
    afterCode: CHECKS.text,
    files: CHECKS.files,
    noteList: CHECKS.notes,
    // The attribute's word turns the notes on; a list of them would say no more than `true`.
    notes: (value, path) => {
      if (Array.isArray(value))
        console.warn(
          `<paidia-playground>.${path}: takes true or false; a list of notes goes in \`noteList\``,
        );
      return undefined;
    },
    examples: CHECKS.examples,
    live: CHECKS.live,
    storage: CHECKS.storage,
    messages: CHECKS.messages,
    markers: CHECKS.markers,
    editorExtensions: CHECKS.editorExtensions,
    session: CHECKS.session,
    variant: CHECKS.variant,
  },
  lazy: ["ready"],
  methods: ["run", "activate", "reset"],
  queued: ["stop", "release", "focus"],
  args: {
    run: [CHECKS.outputs, CHECKS.options],
    activate: [CHECKS.options],
    reset: [],
    stop: [CHECKS.text],
    release: [],
    focus: [CHECKS.options],
  },
  form: { value: codeOf },
  seen: noteParsed,
  load: () => import("./playground.ts").then((m) => m.create),
  // A cell's document holds the cells it builds on (D92).
  needs: named("depends-on"),
  ahead: (host) =>
    !saveData() &&
    preloads(parsePreload(host.getAttribute("preload")), settings().defaults.preload) !== undefined,
} satisfies TypedSpec<PlaygroundMembers, typeof ATTRIBUTES>;

const outputEarly = {
  playground: none,
  messages: none,
  snapshot: (host) => idleSnapshot(host.getAttribute("output") ?? ""),
  items: empty,
} satisfies TypedSpec<OutputMembers, typeof OUTPUT_ATTRIBUTES>["early"];

export const paidiaOutput: ShellSpec = {
  tag: "paidia-output",
  ...observe(OUTPUT_ATTRIBUTES, outputEarly),
  early: outputEarly,
  writable: ["playground", "snapshot", "items", "messages"],
  checks: {
    playground: CHECKS.playground,
    snapshot: CHECKS.snapshot,
    items: CHECKS.items,
    messages: CHECKS.messages,
  },
  methods: [],
  args: {},
  load: () => import("./output.ts").then((m) => m.create),
  needs: named("for"),
} satisfies TypedSpec<OutputMembers, typeof OUTPUT_ATTRIBUTES>;

const controlEarly = {
  playground: none,
  messages: none,
} satisfies TypedSpec<ControlMembers, typeof CONTROL_ATTRIBUTES>["early"];

export const paidiaControl: ShellSpec = {
  tag: "paidia-control",
  ...observe(CONTROL_ATTRIBUTES, controlEarly),
  early: controlEarly,
  writable: ["playground", "messages"],
  checks: { playground: CHECKS.playground, messages: CHECKS.messages },
  methods: [],
  args: {},
  keepsPress: true,
  load: () => import("./control.ts").then((m) => m.create),
  needs: named("for"),
} satisfies TypedSpec<ControlMembers, typeof CONTROL_ATTRIBUTES>;

export const paidiaTabs: ShellSpec = {
  tag: "paidia-tabs",
  ...observe(TABS_ATTRIBUTES, {}),
  early: {},
  writable: [],
  checks: {},
  methods: ["show"],
  args: { show: [CHECKS.element] },
  load: () => import("./tabs.ts").then((m) => m.create),
  // Also far below the reader, once the page is idle: until then the browser finds no word of a
  // playground that is not shown, and a choice kept from another page would move what they see.
  ahead: () => true,
} satisfies TypedSpec<TabsMembers, typeof TABS_ATTRIBUTES>;
