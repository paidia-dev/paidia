/**
 * What every generator reads (docs/plan.md D87): `packages/element/api.ts`
 * (the documented names, types and texts; an attribute's row of `data/attributes.ts`, D139)
 * and `specs.ts` (which properties a page may set), arranged for a framework wrapper: the
 * attributes, the properties that need a script, the ones that are children, the events. A
 * name it does not know (a documented type, an event's detail) throws: nothing is printed as
 * `unknown` by default.
 */
import { propertyOf } from "../../data/attributes.ts";
import { API, type AttributeMember, type ElementApi, type Member } from "../../element/api.ts";
import { settable } from "../../element/shell.ts";
import { paidiaControl, paidiaOutput, paidiaPlayground, paidiaTabs } from "../../element/specs.ts";

/** A name of the API's documented types, the type it is, and where it comes from (a path from `packages/element/generated/`; none: printed in `elements.ts` itself). */
const TYPES: Record<string, { name: string; from?: string }> = {
  PlaygroundModel: { name: "PlaygroundModel", from: "../../core/index.ts" },
  PlaygroundState: { name: "PlaygroundState", from: "../../core/index.ts" },
  Diagnostic: { name: "Diagnostic", from: "../../core/index.ts" },
  Hover: { name: "Hover", from: "../../core/index.ts" },
  InlayHint: { name: "InlayHint", from: "../../core/index.ts" },
  Live: { name: "Live", from: "../../core/index.ts" },
  StorageOption: { name: "StorageOption", from: "../../core/index.ts" },
  EditorFactory: { name: "EditorFactory", from: "../../core/index.ts" },
  RunOptions: { name: "RunOptions", from: "../../core/index.ts" },
  PlaygroundEventMap: { name: "PlaygroundEventMap", from: "../../core/index.ts" },
  Token: { name: "Token", from: "../../core/index.ts" },
  MessageOverrides: { name: "MessageOverrides", from: "../../core/i18n.ts" },
  RunInfo: { name: "RunInfo", from: "../../data/snapshot.ts" },
  RunResult: { name: "RunResult", from: "../../data/snapshot.ts" },
  OutputSnapshot: { name: "OutputSnapshot", from: "../../data/snapshot.ts" },
  ItemsDetail: { name: "ItemsDetail", from: "../../data/snapshot.ts" },
  AskDetail: { name: "AskDetail", from: "../../core/index.ts" },
  Item: { name: "Item", from: "../../protocol/index.ts" },
  Range: { name: "CodeRange", from: "../../data/snapshot.ts" },
  RangeInput: { name: "RangeInput", from: "../../data/snapshot.ts" },
  CodeRange: { name: "CodeRange", from: "../../data/snapshot.ts" },
  RunSnapshot: { name: "OutputSnapshot", from: "../../data/snapshot.ts" },
  OutputInfo: { name: "OutputDecl", from: "../../protocol/index.ts" },
  Change: { name: "TextChange", from: "../../core/index.ts" },
  Marker: { name: "Marker", from: "../../data/fence.ts" },
  Note: { name: "Note", from: "../../data/notes.ts" },
  SiblingFile: { name: "SiblingFile", from: "../../data/notes.ts" },
  Example: { name: "ExampleItem" },
  ControlName: { name: "ControlName" },
  Progress: { name: "{ step?: string; since?: number }" },
};

/** Names of the platform's own types, which need no import. */
const BUILTIN = new Set([
  "Promise",
  "Element",
  "FocusOptions",
  "HTMLFormElement",
  "NodeList",
  "Array",
  "Record",
  "Readonly",
  "Partial",
]);

export interface Imports {
  /** module to type names */
  readonly map: Map<string, Set<string>>;
}

export const newImports = (): Imports => ({ map: new Map() });

/** A documented type as TypeScript, with the imports it needs; a name this does not know throws. */
export function tsType(doc: string, imports: Imports): string {
  if (doc === "") throw new Error("the generators print no type for an empty one");
  return doc.replace(/\b[A-Z][A-Za-z]*\b/g, (word) => {
    if (BUILTIN.has(word)) return word;
    const known = Object.hasOwn(TYPES, word) ? TYPES[word] : undefined;
    if (!known)
      throw new Error(`the generators know no type ${word} (in \`${doc}\`): add it to TYPES`);
    if (known.from) {
      const names = imports.map.get(known.from) ?? new Set<string>();
      names.add(known.name);
      imports.map.set(known.from, names);
    }
    return known.name;
  });
}

/** `import type { … } from "…"` lines in a fixed order; `prefix` turns a path from `packages/element/` into the file's own. */
export function importLines(imports: Imports, prefix: (path: string) => string): string {
  return [...imports.map]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([from, names]) => {
      const list = [...names].sort();
      return `import type { ${list.join(", ")} } from "${prefix(from)}";`;
    })
    .join("\n");
}

const camel = (name: string) => name.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());
const pascal = (name: string) => camel(name).replace(/^[a-z]/, (c) => c.toUpperCase());

/** An attribute a wrapper renders, and the prop's two spellings: a wrapper takes its package's one (D127). */
export interface AttributeProp {
  /** The element's property (`storageKey`, `readOnly`, `htmlFor`, `runTimeoutMs`): the prop of React and Preact. */
  prop: string;
  /** The attribute's name in camel case (`storageKey`, `readonly`, `for`, `runTimeout`): the prop of Solid, Vue and Svelte, and Angular's input. */
  camel: string;
  attribute: string;
  /** The prop's type; `boolean | string` for a flag with words. */
  type: AttributeMember["type"];
  /**
   * Of a flag with words: its words, the text a wrapper gives the element for `true`. A framework
   * gives a prop to the element's property or to its attribute, as it finds the element, and the
   * two read `""` differently (`element/shell.ts`); the words say to both what the attribute alone says.
   */
  alone?: string;
  /** Of a flag that a language may say too (D259): `false` is written, and is another thing than none. */
  byLanguage?: true;
  /** What its text may be, as TypeScript: the words where they are fixed. */
  text: string;
  /** What the prop takes: also a list where it is several words, and data. */
  accepts: string;
  /** The property of the same name takes an object too (a list of `markers`, a `storage` of the site's). */
  object: boolean;
  description: string;
}

/** A property a wrapper sets in a layout effect: a value that is not text. */
export interface PropertyProp {
  prop: string;
  /** TypeScript type; its imports are in the model's `imports`. */
  type: string;
  description: string;
}

export interface EventProp {
  /** The DOM event: `playground-change`. */
  event: string;
  /** The event's `detail` as TypeScript. */
  detail: string;
  description: string;
}

/** A named slot of the element, as a prop, a snippet or a content slot (D127). */
export interface SlotProp {
  /** The slot's name: `run-icon`. */
  name: string;
  /** The prop or snippet: `runIcon`; `toolbarSlot` where the name is an attribute's too. */
  prop: string;
  description: string;
}

export interface ElementModel {
  tag: string;
  className: string;
  /** The component: `Playground`. */
  component: string;
  /** The element's interface: `PaidiaPlaygroundElement`. */
  element: string;
  summary: string;
  attributes: AttributeProp[];
  properties: PropertyProp[];
  slots: SlotProp[];
  events: EventProp[];
  /** The element dispatches every event of its model too: its event map is the model's (D137). */
  forwards: boolean;
  /** Every member of the element's interface, as TypeScript. */
  members: {
    name: string;
    type: string;
    /** What it takes, where a setter takes another type than the getter reads. */
    set?: string;
    readonly: boolean;
    method: boolean;
    description: string;
  }[];
  parts: Member[];
  states: Member[];
  imports: Imports;
}

const SPECS = {
  "paidia-playground": paidiaPlayground,
  "paidia-output": paidiaOutput,
  "paidia-control": paidiaControl,
  "paidia-tabs": paidiaTabs,
} as const;

const COMPONENT: Record<string, string> = {
  "paidia-playground": "Playground",
  "paidia-output": "PlaygroundOutput",
  "paidia-control": "PlaygroundControl",
  "paidia-tabs": "PlaygroundTabs",
};

/** Every word of a flag with words; a flag with none throws, as nothing would say what it says alone. */
function wordsOf(a: AttributeMember): string {
  if (!a.row.values?.length)
    throw new Error(`the flag ${a.name} has no words for a wrapper to give`);
  return a.row.values.join(" ");
}

function build(api: ElementApi): ElementModel {
  const spec = SPECS[api.tag as keyof typeof SPECS];
  const imports = newImports();
  const writable = new Set(settable(spec));
  // The type is the row's. A property of the element's own beside an attribute of one text takes an
  // object; beside one of words (`live`) it takes the words as a list.
  const attributes: AttributeProp[] = api.attributes.map((a: AttributeMember) => ({
    prop: propertyOf(a.name, a.row),
    camel: camel(a.name),
    attribute: a.name,
    type: a.type,
    ...(a.row.flag ? { alone: wordsOf(a) } : {}),
    ...(a.row.byLanguage ? { byLanguage: true } : {}),
    text: tsType(a.text, imports),
    accepts: tsType(a.accepts, imports),
    object: a.row.type === "string" && writable.has(a.name),
    description: a.description,
  }));
  const attributeNames = new Set(attributes.map((a) => a.prop));
  const properties: PropertyProp[] = [];
  for (const p of api.properties) {
    if (!writable.has(p.name) || attributeNames.has(p.name)) continue;
    if (p.name === "value") continue;
    properties.push({
      prop: p.name,
      type: tsType(p.set ?? p.type, imports),
      description: p.description,
    });
  }
  // An element that dispatches its model's events extends the model's map.
  if (api.forwards !== undefined) tsType("PlaygroundEventMap", imports);
  const events: EventProp[] = api.events
    .filter((e) => e.name.startsWith("playground-"))
    .map((e) => ({
      event: e.name,
      // The documented type is the detail's: `api.test.ts` holds it equal to the model's.
      detail: tsType(e.type, imports),
      description: e.description,
    }));
  // A property that reflects an attribute reads text, and takes what the attribute's row says.
  const setType = (p: Member): { set?: string } => {
    if (p.set !== undefined) return { set: tsType(p.set, imports) };
    const row = attributes.find((a) => a.prop === p.name);
    const same = row === undefined || row.object || row.accepts === row.type;
    return same ? {} : { set: `${row.accepts} | null | undefined` };
  };
  const members = [
    ...api.properties.map((p) => ({
      name: p.name,
      type: tsType(p.type, imports),
      ...setType(p),
      readonly: !writable.has(p.name) && !spec.reflected.some((r) => r.name === p.name),
      method: false,
      description: p.description,
    })),
    ...api.methods.map((p) => ({
      name: p.name,
      type: tsType(p.type, imports),
      readonly: true,
      method: true,
      description: p.description,
    })),
  ];
  // A member listed twice (the API lists a few properties of the attributes' names): the first stays.
  const seen = new Set<string>();
  const unique = members.filter((m) => !seen.has(m.name) && seen.add(m.name));
  return {
    tag: api.tag,
    className: api.className,
    component: COMPONENT[api.tag] ?? pascal(api.tag),
    element: `${api.className}Element`,
    summary: api.summary,
    attributes,
    properties,
    slots: api.slots.map((s) => ({
      name: s.name,
      // A slot named like an attribute (`toolbar`) would be one prop for two things.
      prop: attributeNames.has(camel(s.name)) ? `${camel(s.name)}Slot` : camel(s.name),
      description: s.description,
    })),
    events,
    forwards: api.forwards !== undefined,
    members: unique,
    parts: api.parts,
    states: api.states,
    imports,
  };
}

/** The types that `elements.ts` declares itself, beside the elements'. */
export const OWN_TYPES: readonly string[] = ["ControlName", "ExampleItem"];

/** The elements, arranged for the generators. */
export const elements = (): ElementModel[] => API.map(build);

/** Whether the element has the program as `value`. */
export const hasCode = (e: ElementModel): boolean => e.members.some((m) => m.name === "value");

/** A doc text on one line, safe inside a block comment. */
export const oneLine = (text: string): string =>
  text.replaceAll("*/", "*\\/").replace(/\s+/g, " ").trim();

/** The imports of every element together, and the names they bring. */
export function allImports(all: ElementModel[]): { imports: Imports; names: string[] } {
  const imports = newImports();
  // The hooks read the model's snapshot.
  imports.map.set("../../core/index.ts", new Set(["PlaygroundSnapshot"]));
  for (const e of all)
    for (const [from, names] of e.imports.map) {
      const have = imports.map.get(from) ?? new Set<string>();
      for (const n of names) have.add(n);
      imports.map.set(from, have);
    }
  // Those that are printed in `elements.ts` itself.
  const names = [...imports.map.values()].flatMap((s) => [...s]).concat(OWN_TYPES);
  return { imports, names: [...new Set(names)].sort() };
}

const IDENTIFIER = /^[A-Za-z_$][A-Za-z0-9_$]*$/;

/**
 * A value as a TypeScript literal, an object's members one a line: how a wrapper writes its
 * element's wiring, which the bundler and the type checker read as it is.
 */
export function literal(value: unknown, indent = ""): string {
  if (Array.isArray(value)) return `[${value.map((v) => literal(v, indent)).join(", ")}]`;
  if (typeof value === "object" && value !== null) {
    const inner = `${indent}  `;
    const members = Object.entries(value).map(
      ([key, v]) =>
        `${inner}${IDENTIFIER.test(key) ? key : JSON.stringify(key)}: ${literal(v, inner)},`,
    );
    return members.length === 0 ? "{}" : `{\n${members.join("\n")}\n${indent}}`;
  }
  return JSON.stringify(value);
}

/**
 * What a wrapper imports from `@paidia/core/element`: every type comes through the generated
 * interfaces, as an adapter imports nothing else of the package.
 */
export const importNames = (all: ElementModel[]): string =>
  [...all.flatMap((e) => [e.element, `${e.className}EventMap`]), ...allImports(all).names].join(
    ", ",
  );
