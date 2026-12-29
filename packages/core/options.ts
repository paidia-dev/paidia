/**
 * The options of a playground (docs/plan.md D220), one row each: what a value may be, the features that
 * read it, and, for an option that counts once, what to do in place of `update()`. The one list:
 * - `createPlayground()`, `createModel()` and `update()` throw a `TypeError` for an option that is not in
 *   it and for a value that does not fit (`checkOptions`);
 * - the model keeps a copy of its own of each value that is data, and a change is another content
 *   (`keep`, `same`);
 * - the features' table loads a feature by the options that ask for it (`asksFor`);
 * - a model with no table (`createModel()`) throws for an option whose feature nobody installed
 *   (`checkFeatures`).
 */
import { ATTRIBUTES, SESSION_NAME } from "../data/attributes.ts";
import { variantOption } from "../data/variant.ts";
import {
  array,
  boolean,
  formatIssues,
  type Issue,
  number,
  oneOf,
  record,
  refine,
  type Schema,
  string,
  union,
  unknown,
} from "../protocol/schema.ts";
import { CELL } from "./cells.ts";
import type { FeatureApis } from "./model/feature.ts";
import type { PlaygroundOptions, PlaygroundUpdate } from "./model/types.ts";

type OptionName = keyof PlaygroundOptions;
/** Some of the options; one set to `undefined` is absent. */
type Given = { readonly [K in OptionName]?: PlaygroundOptions[K] | undefined };

interface Row {
  /** What fits. The rest of a value, such as a note's place, is checked where it is read. */
  readonly takes: Schema<unknown>;
  /** The features that read it, any of which will do; none where the model reads it itself. */
  readonly features?: readonly (keyof FeatureApis)[];
  /** The model does what it says without the feature too, which adds to it. */
  readonly alone?: true;
  /** The word that asks for nothing. */
  readonly off?: string;
  /**
   * The page's own object (a store, an element, the cells), which the model keeps as it is: another
   * object is another value. Any other value is data, and the model keeps a copy (`keep`).
   */
  readonly object?: true;
}

/** An option that counts once says what to do for another value; one of `update()` cannot. */
type Rows = {
  readonly [K in OptionName]-?: Row &
    (K extends keyof PlaygroundUpdate
      ? { readonly instead?: never }
      : { readonly instead: string });
};

const isObject = (value: unknown): value is Record<PropertyKey, unknown> =>
  typeof value === "object" && value !== null;
/** An object whose members `names` are functions: one of the page's or the site's own. */
const having = (what: string, ...names: string[]) =>
  refine(unknown(), (value) =>
    isObject(value) && names.every((name) => typeof value[name] === "function")
      ? undefined
      : `expected ${what}`,
  );
const list = array(unknown());
const NEW = "it counts once, when the playground is made: make a new playground";
/** What the caller wrote. */
type Call = "createPlayground" | "createModel" | "update";
const { editor, inputs, keymap, disable, load, preload, shown, start, storage } = ATTRIBUTES;

const OPTIONS: Rows = {
  language: { takes: string(), instead: NEW },
  locale: { takes: string() },
  code: { takes: string() },
  setup: { takes: string() },
  prelude: { takes: string() },
  tests: { takes: string() },
  shown: { takes: array(oneOf(shown.values)) },
  id: { takes: string(), instead: NEW },
  dependsOn: {
    takes: array(
      refine(unknown(), (value) =>
        typeof value === "string" || (isObject(value) && CELL in value)
          ? undefined
          : "expected a playground, or the id of one",
      ),
    ),
    features: ["cells"],
  },
  cells: {
    takes: having("the cells of a root (`cellsOf()`)", "get", "register"),
    object: true,
    instead: NEW,
  },
  session: {
    takes: refine(string(), (name) =>
      SESSION_NAME.test(name)
        ? undefined
        : `expected a name of letters, digits, ".", "_" and "-", at most 64 characters, starting with a letter or digit, not ${JSON.stringify(name)}`,
    ),
    features: ["session"],
    alone: true,
  },
  base: { takes: string(), instead: NEW },
  scope: { takes: string(), instead: NEW },
  remote: { takes: string(), features: ["remote"], off: "off", instead: NEW },
  variant: { takes: variantOption, instead: NEW },
  autorun: {
    takes: refine(unknown(), (value) =>
      isObject(value) && isObject(value["near"]) && typeof value["code"] === "string"
        ? undefined
        : "expected { near, code }",
    ),
    features: ["autorun"],
    instead: NEW,
  },
  preload: { takes: oneOf(preload.values), features: ["preload"], off: "none" },
  live: { takes: union([oneOf(["shown", "all", "none"]), array(string())]) },
  share: { takes: boolean(), features: ["share"] },
  storage: {
    takes: union([
      oneOf(storage.values),
      having("a ProgramStorage (list, load, save, delete)", "list", "load", "save", "delete"),
    ]),
    features: ["storage"],
    off: "none",
    object: true,
  },
  storageKey: { takes: string() },
  start: { takes: oneOf(start.values) },
  args: { takes: record(unknown()) },
  argv: { takes: string(), features: ["argv", "input"] },
  stdin: { takes: string(), features: ["argv", "input"] },
  inputs: { takes: union([boolean(), array(oneOf(inputs.values))]), features: ["input"] },
  readOnly: { takes: boolean() },
  editor: { takes: oneOf(editor.values) },
  keymap: { takes: oneOf(keymap.values) },
  wrap: { takes: boolean() },
  label: { takes: string() },
  disable: { takes: array(oneOf(disable.values)) },
  editorExtensions: {
    takes: refine(unknown(), (value) =>
      Array.isArray(value) || typeof value === "function"
        ? undefined
        : "expected an array of extensions, or a function that imports them",
    ),
    object: true,
    instead: NEW,
  },
  element: {
    takes: having("an element", "getAttributeNames", "getAttribute"),
    object: true,
    instead: NEW,
  },
  // The names of the site's features: `checkFeatures` asks for each by its own.
  features: { takes: array(string()), instead: NEW },
  notes: { takes: list, features: ["notes"] },
  afterCode: { takes: string(), features: ["notes"] },
  files: { takes: list, features: ["notes"] },
  hints: { takes: array(string()), features: ["hints"] },
  solution: { takes: string(), features: ["hints"] },
  followDelayMs: { takes: number({ minimum: 0 }), features: ["follow"] },
  runTimeoutMs: { takes: number({ minimum: 0 }) },
  markers: { takes: union([string(), list]), features: ["marks"] },
  bands: { takes: boolean(), features: ["marks"] },
  removed: { takes: list, features: ["marks"] },
  load: { takes: oneOf(load.values), instead: NEW },
};

const NAMES = Object.keys(OPTIONS) as OptionName[];

/** A list, or an object of no class: what a value that is data is made of. */
const isData = (value: unknown): value is Record<string, unknown> => {
  if (!isObject(value)) return false;
  const proto: unknown = Object.getPrototypeOf(value);
  return Array.isArray(value) || proto === Object.prototype || proto === null;
};

/**
 * A copy of `value`, frozen: of each list and each object of no class in it, member by member, read
 * once. Anything else is itself: a text, a playground, an element, a pattern, a function.
 */
function copy(value: unknown, at: string, holders: readonly unknown[] = []): unknown {
  if (!isData(value)) return value;
  if (holders.includes(value))
    throw new TypeError(`${at}: expected data that does not hold itself`);
  const within = [...holders, value];
  const inner = (member: unknown) => copy(member, at, within);
  return Object.freeze(
    Array.isArray(value)
      ? Array.from(value, inner)
      : Object.fromEntries(Object.entries(value).map(([key, member]) => [key, inner(member)])),
  );
}

/**
 * Makes each value of `given`, the caller's own keys, the model's own: a copy of what is data, so
 * nothing the page does to its list or to an object in it afterwards changes the model.
 */
export function keep(call: Call, given: Record<string, unknown>): void {
  for (const [name, value] of Object.entries(given))
    if (Object.hasOwn(OPTIONS, name) && !OPTIONS[name as OptionName].object)
      given[name] = copy(value, `${call}({ ${name} })`);
}

/** Whether two values, as the model keeps them, hold the same. */
export const alike = (a: unknown, b: unknown): boolean => {
  if (Object.is(a, b)) return true;
  if (!isData(a) || !isData(b) || Array.isArray(a) !== Array.isArray(b)) return false;
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length &&
    keys.every((key) => Object.hasOwn(b, key) && alike(a[key], b[key]))
  );
};

/** Whether `a` and `b`, as the model keeps them (`keep`), are one value of the option `name`. */
export function same(name: keyof PlaygroundUpdate, a: unknown, b: unknown): boolean {
  return Object.is(a, b) || (!OPTIONS[name].object && alike(a, b));
}

/**
 * Throws a `TypeError` that names what `given`, the caller's own keys, has wrong: an option there is
 * none of, a value that does not fit, one that `update()` does not change.
 */
export function checkOptions(call: Call, given: object): void {
  const issues: Issue[] = [];
  for (const [name, value] of Object.entries(given)) {
    const row = Object.hasOwn(OPTIONS, name) ? OPTIONS[name as OptionName] : undefined;
    const quoted = JSON.stringify(name);
    if (!row) {
      const known = NAMES.filter((n) => call !== "update" || !OPTIONS[n].instead);
      throw new TypeError(
        `${call}(): unknown option ${quoted}: the options are ${known.join(", ")}`,
      );
    }
    if (call === "update" && row.instead)
      throw new TypeError(`update() does not change ${quoted}: ${row.instead}`);
    if (value !== undefined) row.takes.check(value, `${call}({ ${name} })`, issues);
  }
  if (call !== "update" && (given as { language?: unknown }).language === undefined)
    issues.push({
      path: `${call}({ language })`,
      message: "missing: the package's id or an alias",
    });
  if (issues.length > 0) throw new TypeError(formatIssues(issues));
}

/** Whether the option `name` asks for something: not absent, `false`, empty, or the row's word for nothing. */
export function asks(options: Given, name: OptionName): boolean {
  const value: unknown = options[name];
  return (
    value !== undefined &&
    value !== false &&
    value !== "" &&
    value !== OPTIONS[name].off &&
    !(Array.isArray(value) && value.length === 0)
  );
}

/** Whether an option asks for the feature `feature`, for its row of the features' table. */
export function asksFor(feature: keyof FeatureApis, options: Given): boolean {
  return NAMES.some((name) => OPTIONS[name].features?.includes(feature) && asks(options, name));
}

/** Whether another playground makes one of the files beside the code (D262). */
export const linksFiles = ({ files }: Given): boolean =>
  Array.isArray(files) &&
  files.some((file: unknown) => isObject(file) && file["from"] !== undefined);

/** The name `@paidia/core` exports a built-in feature by. */
const exported = (feature: string): string =>
  `${feature.replace(/-(.)/g, (_, letter: string) => letter.toUpperCase())}Feature`;

/**
 * Throws a `TypeError` for the first option that asks for a feature this model does not have, for a
 * model whose features are those that `use()` installs.
 */
export function checkFeatures(options: Given, has: (feature: string) => boolean): void {
  const needs = (name: string, features: readonly string[]): void => {
    if (features.some(has)) return;
    throw new TypeError(
      `the option ${JSON.stringify(name)} needs the feature ${features.map((f) => JSON.stringify(f)).join(" or ")}, which this model does not have: import ${features.map(exported).join(" or ")} from @paidia/core and install it with use()`,
    );
  };
  for (const name of NAMES) {
    const { features, alone } = OPTIONS[name];
    if (features && !alone && asks(options, name)) needs(name, features);
  }
  if (linksFiles(options)) needs("files", ["linked-files"]);
  const missing = options.features?.find((name) => !has(name));
  if (missing !== undefined)
    throw new TypeError(
      `the option "features" names ${JSON.stringify(missing)}, which this model does not have: install it with use()`,
    );
}
