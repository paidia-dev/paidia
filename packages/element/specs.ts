/**
 * What each element is, as data: its attributes (its table in `data/attributes.ts`, D139), its
 * properties and methods and how each behaves before the implementation chunk is there
 * (docs/plan.md D69), and the elements its implementation needs (D110). Each spec is checked
 * against the members its chunk implements and against its table: a name the chunk does not
 * implement does not compile. `shell.ts` makes the classes from these; `api.ts` documents them.
 */
import type { MessageOverrides } from "../core/i18n.ts";
import type { Live, Playground as Model, PlaygroundOptions, RunResult } from "../core/facade.ts";
import type { Storage as PgStorage } from "../core/storage.ts";
import {
  ATTRIBUTES,
  type AttributeTable,
  CONTROL_ATTRIBUTES,
  ITEMS_ATTRIBUTES,
  OUTPUT_ATTRIBUTES,
  propertyOf,
} from "../data/attributes.ts";
import type { Marker } from "../data/fence.ts";
import type { ItemsDetail, OutputSnapshot } from "../data/snapshot.ts";
import {
  codeOf,
  type ExampleItem,
  exampleTemplates,
  idleSnapshot,
  initialState,
  noteParsed,
  templateText,
} from "./early.ts";
import type { ShellSpec, TypedSpec } from "./shell.ts";

/** A method of the model the element forwards once its model is there: it waits for it. */
type Later<K extends keyof Model> = Model[K] extends (...args: infer A) => infer R
  ? (...args: A) => Promise<Awaited<R>>
  : never;
/** A method of the model the element forwards as it is. */
type Now<K extends keyof Model> = Model[K] extends (...args: infer A) => infer R
  ? (...args: A) => R
  : never;

/** The members every view element has: the playground it shows, and its own words. */
export interface BoundMembers {
  get playground(): Model | undefined;
  set playground(value: unknown);
  get messages(): MessageOverrides | undefined;
  set messages(value: unknown);
}

/** What `<paidia-playground>`'s chunk implements of the element's members (`api.ts` documents them). */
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
  get examples(): readonly ExampleItem[];
  set examples(value: unknown);
  /** Before the chunk is there, the attribute's text. */
  get live(): Live | string;
  set live(value: unknown);
  get storage(): PgStorage | string;
  set storage(value: unknown);
  readonly playground: Model | undefined;
  get messages(): MessageOverrides | undefined;
  set messages(value: unknown);
  get editorExtensions(): PlaygroundOptions["editorExtensions"];
  set editorExtensions(value: unknown);
  readonly state: Model["state"] | ReturnType<typeof initialState>;
  readonly outputs: Model["outputs"];
  readonly diagnostics: Model["diagnostics"];
  readonly selection: Model["selection"] | undefined;
  readonly marked: Model["marked"];
  readonly linked: Model["linked"];
  get markers(): string | readonly Marker[];
  set markers(value: unknown);
  readonly ready: Promise<Model>;
  run: (...args: Parameters<Model["run"]>) => Promise<RunResult>;
  act: Later<"act">;
  activate: Later<"activate">;
  insertText: Later<"insertText">;
  hover: Later<"hover">;
  inlayHints: Later<"inlayHints">;
  reset: Later<"reset">;
  shareLink: Later<"shareLink">;
  flush: Later<"flush">;
  clearStored: Later<"clearStored">;
  openKey: Later<"openKey">;
  packageExamples: Later<"examples">;
  mark: Now<"mark">;
  link: Now<"link">;
  seed: Now<"seed">;
  stop: Now<"stop">;
  cancel: Now<"cancel">;
  applyChanges: Now<"applyChanges">;
  focus: Now<"focus">;
  output: Now<"output">;
  isLive: Now<"isLive">;
  isStale: Now<"isStale">;
  tokens: Now<"tokens">;
  progressOf: Now<"progressOf">;
}

/** What `<paidia-output>`'s chunk implements. */
export interface OutputMembers extends BoundMembers {
  readonly snapshot: OutputSnapshot;
}

/** What `<paidia-items>`'s chunk implements. */
export interface ItemsMembers extends BoundMembers {
  get snapshot(): OutputSnapshot | ItemsDetail | undefined;
  set snapshot(value: unknown);
  get items(): unknown[];
  set items(value: unknown);
}

/** What `<paidia-control>`'s chunk implements. */
export type ControlMembers = BoundMembers;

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
      return [{ name, attribute, ...(row.type === "boolean" ? { boolean: true } : {}) }];
    }),
  };
}

/** `<paidia-playground>`'s members before its chunk is there. */
const playgroundEarly = {
  value: codeOf,
  defaultValue: codeOf,
  setup: (host) => templateText(host, "setup"),
  prelude: (host) => templateText(host, "prelude"),
  tests: (host) => templateText(host, "tests"),
  examples: exampleTemplates,
  live: (host) => host.getAttribute("live") ?? "shown",
  storage: (host) => host.getAttribute("storage") ?? "none",
  playground: none,
  messages: none,
  editorExtensions: none,
  state: initialState,
  outputs: empty,
  diagnostics: empty,
  selection: none,
  marked: empty,
  linked: empty,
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
    "examples",
    "live",
    "storage",
    "messages",
    "markers",
    "editorExtensions",
  ],
  lazy: ["ready"],
  waits: [
    "run",
    "act",
    "activate",
    "insertText",
    "hover",
    "inlayHints",
    "reset",
    "shareLink",
    "flush",
    "clearStored",
    "openKey",
    "packageExamples",
  ],
  queued: ["mark", "link", "seed", "stop", "cancel", "applyChanges", "focus"],
  answers: {
    output: (_host, [id]) => idleSnapshot(String(id)),
    isLive: () => false,
    isStale: () => false,
    tokens: empty,
    progressOf: () => ({}),
  },
  form: { value: codeOf },
  seen: noteParsed,
  load: () => import("./playground.ts").then((m) => m.create),
  // A cell's document holds the cells it builds on (D92).
  needs: named("depends-on"),
  // With `attach`, the element is hidden and the `<pre>` before it shows (D80).
  placeOf: (host) => (host.hasAttribute("attach") ? host.previousElementSibling : null) ?? host,
} satisfies TypedSpec<PlaygroundMembers, typeof ATTRIBUTES>;

const outputEarly = {
  playground: none,
  messages: none,
  snapshot: (host) => idleSnapshot(host.getAttribute("output") ?? ""),
} satisfies TypedSpec<OutputMembers, typeof OUTPUT_ATTRIBUTES>["early"];

export const paidiaOutput: ShellSpec = {
  tag: "paidia-output",
  ...observe(OUTPUT_ATTRIBUTES, outputEarly),
  early: outputEarly,
  writable: ["playground", "messages"],
  waits: [],
  queued: [],
  answers: {},
  load: () => import("./output.ts").then((m) => m.create),
  needs: named("for"),
} satisfies TypedSpec<OutputMembers, typeof OUTPUT_ATTRIBUTES>;

const itemsEarly = {
  playground: none,
  messages: none,
  snapshot: none,
  items: empty,
} satisfies TypedSpec<ItemsMembers, typeof ITEMS_ATTRIBUTES>["early"];

export const paidiaItems: ShellSpec = {
  tag: "paidia-items",
  ...observe(ITEMS_ATTRIBUTES, itemsEarly),
  early: itemsEarly,
  writable: ["playground", "snapshot", "items", "messages"],
  waits: [],
  queued: [],
  answers: {},
  load: () => import("./items.ts").then((m) => m.create),
  needs: named("for"),
} satisfies TypedSpec<ItemsMembers, typeof ITEMS_ATTRIBUTES>;

const controlEarly = {
  playground: none,
  messages: none,
} satisfies TypedSpec<ControlMembers, typeof CONTROL_ATTRIBUTES>["early"];

export const paidiaControl: ShellSpec = {
  tag: "paidia-control",
  ...observe(CONTROL_ATTRIBUTES, controlEarly),
  early: controlEarly,
  writable: ["playground", "messages"],
  waits: [],
  queued: [],
  answers: {},
  keepsPress: true,
  load: () => import("./control.ts").then((m) => m.create),
  needs: named("for"),
} satisfies TypedSpec<ControlMembers, typeof CONTROL_ATTRIBUTES>;
