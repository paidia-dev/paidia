/**
 * What each element is, as data: its attributes (its table in `data/attributes.ts`, D139), its
 * properties and methods and how each behaves before the implementation chunk is there
 * (docs/plan.md D69), and the elements its implementation needs (D110). Each spec is checked
 * against the members its chunk implements and against its table: a name the chunk does not
 * implement does not compile. `shell.ts` makes the classes from these; `api.ts` documents them.
 */
import { lineFeeds } from "../core/dedent.ts";
import type { EditorFactory } from "../core/editor.ts";
import type { MessageOverrides } from "../core/i18n.ts";
import type {
  Live,
  PlaygroundModel,
  PlaygroundOptions,
  RunResult,
  StorageOption,
} from "../core/facade.ts";
import { sharedPart } from "../core/share-address.ts";
import {
  ATTRIBUTES,
  type AttributeTable,
  CONTROL_ATTRIBUTES,
  OUTPUT_ATTRIBUTES,
  propertyOf,
  SESSION_NAME,
  TABS_ATTRIBUTES,
} from "../data/attributes.ts";
import { preloads } from "../data/preload.ts";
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
  examplesOf,
  givenItems,
  givenSnapshot,
  idleSnapshot,
  isModel,
  liveOf,
  noteParsed,
  TEMPLATES,
  textsOf,
} from "./early.ts";
import { type HeldTable, plainCopy } from "./held.ts";
import { attributeValue, siteDefault } from "./read.ts";
import type { Check, ShellSpec, TypedSpec } from "./shell.ts";

/** A method of the model the element forwards with nothing to return: it runs once the model is there. */
type Queued<K extends keyof PlaygroundModel> = PlaygroundModel[K] extends (
  ...args: infer A
) => unknown
  ? (...args: A) => void
  : never;

/** The member every view element's chunk has: the playground it shows. */
export interface BoundMembers {
  /** The model shown; set: a model, a `<paidia-playground>`, or nothing (`for` decides). */
  get playground(): PlaygroundModel | undefined;
  set playground(value: unknown);
}

/**
 * What `<paidia-playground>`'s chunk implements of the element's members (`api.ts` documents them):
 * a form control's, the model (`playground`, `ready`) and the reader's five actions. The properties
 * of its content are the shell's (`playgroundHeld`), and everything else is the model's:
 * `(await element.ready).feature("marks")` (D137).
 */
export interface PlaygroundMembers {
  get value(): string;
  set value(value: unknown);
  readonly defaultValue: string;
  readonly playground: PlaygroundModel | undefined;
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
  /** Whose the items or the snapshot given last are (D225): foreign, unless the page says the site's. */
  get provenance(): "site" | "foreign";
  set provenance(value: unknown);
}

/** What `<paidia-control>`'s chunk implements. */
export type ControlMembers = BoundMembers;

/** What `<paidia-tabs>`'s chunk implements. */
export interface TabsMembers {
  show: (playground: Element) => Promise<void>;
}

// What a page may set a property to, or give a method (D69): anything else is a `TypeError` at the
// call that names it. `null` and `undefined` unset a property; as an argument `null` is no value, as for the
// model (D229).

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
  editorFactory: fn("a function that makes an editor"),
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
  provenance: oneOf(["site", "foreign"]),
  /** `run()`'s outputs: an id or ids. */
  outputs: union([string(), array(string())]),
  args: record(unknown()),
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
 * those the page or the implementation owns (`own`).
 */
function observe<T extends AttributeTable>(
  table: T,
  own: object,
): Pick<TypedSpec<unknown, T, HeldTable>, "table" | "attributes" | "reflected"> {
  const names = Object.keys(table) as (keyof T & string)[];
  return {
    table,
    attributes: names,
    reflected: names.flatMap((attribute) => {
      const row = table[attribute] as T[keyof T];
      const name = propertyOf(attribute, row);
      if (name in own) return [];
      return [{ name, attribute, type: row.type, flag: row.flag === true }];
    }),
  };
}

/** `messages`: the texts among what was given. The chunk names a key that is no message's. */
const messages = {
  page: none as () => MessageOverrides | undefined,
  check: CHECKS.messages,
  keep: textsOf,
};

/** What `<paidia-output>` and `<paidia-control>` hold of the page's. */
const viewHeld = { messages } satisfies HeldTable;
export type ViewHeld = typeof viewHeld;

/** The properties of `<paidia-playground>` that the page owns (D225). */
const playgroundHeld = {
  setup: { page: TEMPLATES.setup, check: CHECKS.text },
  prelude: { page: TEMPLATES.prelude, check: CHECKS.text },
  tests: { page: TEMPLATES.tests, check: CHECKS.text },
  stdin: { page: TEMPLATES.stdin, check: CHECKS.text },
  args: {
    page: none as () => PlaygroundOptions["args"],
    check: CHECKS.args,
    keep: plainCopy<Readonly<Record<string, unknown>>>,
  },
  hints: { page: TEMPLATES.hints, check: CHECKS.hints, keep: plainCopy<readonly string[]> },
  solution: { page: TEMPLATES.solution, check: CHECKS.text },
  afterCode: { page: TEMPLATES.afterCode, check: CHECKS.text },
  files: { page: TEMPLATES.files, check: CHECKS.files, keep: plainCopy<readonly SiblingFile[]> },
  noteList: {
    page: none as () => readonly Note[] | undefined,
    check: CHECKS.notes,
    keep: plainCopy<readonly Note[]>,
  },
  examples: { page: TEMPLATES.examples, check: CHECKS.examples, keep: examplesOf },
  live: {
    page: (host: HTMLElement): Live => liveOf(attributeValue(host, ATTRIBUTES, "live")),
    check: CHECKS.live,
    keep: (value: string | readonly string[]): Live =>
      liveOf(typeof value === "string" ? value.split(/\s+/).filter(Boolean) : value),
    attribute: "live",
  },
  storage: {
    page: (host: HTMLElement): StorageOption =>
      attributeValue(host, ATTRIBUTES, "storage") ?? "none",
    check: CHECKS.storage,
    attribute: "storage",
  },
  messages,
  markers: {
    page: (host: HTMLElement): string | readonly Marker[] =>
      attributeValue(host, ATTRIBUTES, "markers") ?? "",
    check: CHECKS.markers,
    attribute: "markers",
  },
  editorExtensions: {
    page: none as () => PlaygroundOptions["editorExtensions"],
    check: CHECKS.editorExtensions,
  },
  editorFactory: {
    page: none as () => EditorFactory | undefined,
    check: CHECKS.editorFactory,
  },
} satisfies HeldTable;
export type PlaygroundHeld = typeof playgroundHeld;

/** `<paidia-playground>`'s own members before its chunk is there. */
const playgroundEarly = {
  value: codeOf,
  defaultValue: codeOf,
  playground: none,
} satisfies TypedSpec<PlaygroundMembers, typeof ATTRIBUTES, PlaygroundHeld>["early"];

export const paidiaPlayground: ShellSpec = {
  tag: "paidia-playground",
  ...observe(ATTRIBUTES, { ...playgroundHeld, ...playgroundEarly }),
  held: playgroundHeld,
  early: playgroundEarly,
  writable: ["value"],
  forms: { value: lineFeeds },
  checks: {
    value: CHECKS.text,
    // The attribute's word turns the notes on; a list of them would say no more than `true`.
    notes: (value, path) => {
      if (Array.isArray(value))
        console.warn(
          `<paidia-playground>.${path}: takes true or false; a list of notes goes in \`noteList\``,
        );
      return undefined;
    },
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
  keepsPress: "command",
  stillRun: true,
  // What the site says of links for all counts here whoever else has the `id`, which is known once the page's
  // playgrounds are there: the element asks for that before it opens the link (D228).
  called: (host) =>
    sharedPart(host.id) !== undefined &&
    (host.hasAttribute("share")
      ? attributeValue(host, ATTRIBUTES, "share")
      : siteDefault("share", ATTRIBUTES.share) === true),
  named: "label",
  load: () => import("./playground.ts").then((m) => m.create),
  // A cell's document holds the cells it builds on (D92).
  needs: named("depends-on"),
  ahead: (host) =>
    !saveData() &&
    preloads(attributeValue(host, ATTRIBUTES, "preload"), settings().defaults.preload) !==
      undefined,
} satisfies TypedSpec<PlaygroundMembers, typeof ATTRIBUTES, PlaygroundHeld>;

const outputEarly = {
  playground: none,
  snapshot: (host) => idleSnapshot(host.getAttribute("output") ?? ""),
  items: empty,
  provenance: () => "foreign",
} satisfies TypedSpec<OutputMembers, typeof OUTPUT_ATTRIBUTES, ViewHeld>["early"];

export const paidiaOutput: ShellSpec = {
  tag: "paidia-output",
  ...observe(OUTPUT_ATTRIBUTES, outputEarly),
  held: viewHeld,
  early: outputEarly,
  // `provenance` is said of the items or the snapshot set before it, so it is last, and `resets` names it.
  writable: ["playground", "snapshot", "items", "provenance"],
  resets: { items: "provenance", snapshot: "provenance" },
  forms: { items: givenItems, snapshot: givenSnapshot },
  checks: {
    playground: CHECKS.playground,
    snapshot: CHECKS.snapshot,
    items: CHECKS.items,
    provenance: CHECKS.provenance,
  },
  methods: [],
  args: {},
  load: () => import("./output.ts").then((m) => m.create),
  needs: named("for"),
} satisfies TypedSpec<OutputMembers, typeof OUTPUT_ATTRIBUTES, ViewHeld>;

const controlEarly = {
  playground: none,
} satisfies TypedSpec<ControlMembers, typeof CONTROL_ATTRIBUTES, ViewHeld>["early"];

export const paidiaControl: ShellSpec = {
  tag: "paidia-control",
  ...observe(CONTROL_ATTRIBUTES, controlEarly),
  held: viewHeld,
  early: controlEarly,
  writable: ["playground"],
  checks: { playground: CHECKS.playground },
  methods: [],
  args: {},
  keepsPress: "click",
  load: () => import("./control.ts").then((m) => m.create),
  needs: named("for"),
} satisfies TypedSpec<ControlMembers, typeof CONTROL_ATTRIBUTES, ViewHeld>;

const tabsHeld = {} satisfies HeldTable;
export type TabsHeld = typeof tabsHeld;

export const paidiaTabs: ShellSpec = {
  tag: "paidia-tabs",
  ...observe(TABS_ATTRIBUTES, {}),
  held: tabsHeld,
  early: {},
  writable: [],
  checks: {},
  methods: ["show"],
  args: { show: [CHECKS.element] },
  load: () => import("./tabs.ts").then((m) => m.create),
  // Also far below the reader, once the page is idle: until then the browser finds no word of a
  // playground that is not shown, and a choice kept from another page would move what they see.
  ahead: () => true,
} satisfies TypedSpec<TabsMembers, typeof TABS_ATTRIBUTES, TabsHeld>;
