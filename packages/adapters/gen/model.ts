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
import { paidiaControl, paidiaItems, paidiaOutput, paidiaPlayground } from "../../element/specs.ts";

/** A name of the API's documented types, the type it is, and where it comes from (a package specifier, or a path from `packages/element/generated/`; none: printed in `elements.ts` itself). */
const TYPES: Record<string, { name: string; from?: string }> = {
  // The model's type; `Playground` is also the name of the wrappers' component.
  Playground: { name: "PlaygroundModel", from: "paidia/core" },
  PlaygroundState: { name: "PlaygroundState", from: "paidia/core" },
  Diagnostic: { name: "Diagnostic", from: "paidia/core" },
  Hover: { name: "Hover", from: "paidia/core" },
  InlayHint: { name: "InlayHint", from: "paidia/core" },
  Live: { name: "Live", from: "paidia/core" },
  StorageOption: { name: "StorageOption", from: "paidia/core" },
  RunOptions: { name: "RunOptions", from: "paidia/core" },
  PlaygroundEventMap: { name: "PlaygroundEventMap", from: "paidia/core" },
  Token: { name: "Token", from: "paidia/core" },
  MessageOverrides: { name: "MessageOverrides", from: "paidia/i18n" },
  RunInfo: { name: "RunInfo", from: "../../data/snapshot.ts" },
  Item: { name: "Item", from: "../../protocol/index.ts" },
  Range: { name: "CodeRange", from: "../../data/snapshot.ts" },
  RangeInput: { name: "RangeInput", from: "../../data/snapshot.ts" },
  CodeRange: { name: "CodeRange", from: "../../data/snapshot.ts" },
  RunSnapshot: { name: "OutputSnapshot", from: "../../data/snapshot.ts" },
  OutputInfo: { name: "OutputDecl", from: "../../protocol/index.ts" },
  Change: { name: "TextChange" },
  Marker: { name: "Marker", from: "../../data/fence.ts" },
  Example: { name: "ExampleItem" },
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
      const list = [...names]
        .sort()
        .map((n) => (n === "PlaygroundModel" ? `Playground as ${n}` : n));
      return `import type { ${list.join(", ")} } from "${prefix(from)}";`;
    })
    .join("\n");
}

const camel = (name: string) => name.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());
const pascal = (name: string) => camel(name).replace(/^[a-z]/, (c) => c.toUpperCase());

/** An attribute a wrapper renders. */
export interface AttributeProp {
  /** The prop's name: the element's property (`storageKey`, `readOnly`, `htmlFor`). */
  prop: string;
  attribute: string;
  type: "string" | "boolean" | "number";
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
  /** The prop: `onChange`. */
  prop: string;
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
  /** Every member of the element's interface, as TypeScript. */
  members: {
    name: string;
    type: string;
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
  "paidia-items": paidiaItems,
  "paidia-control": paidiaControl,
} as const;

const COMPONENT: Record<string, string> = {
  "paidia-playground": "Playground",
  "paidia-output": "PlaygroundOutput",
  "paidia-items": "PlaygroundItems",
  "paidia-control": "PlaygroundControl",
};

/** `detail` of each event, over the model's `PlaygroundEventMap` (the element's change carries `value`, D118). */
const DETAIL: Record<string, string> = {
  "playground-change": '{ changes: Change[]; value: string; by: "reader" | "host" }',
  "playground-state": 'PlaygroundEventMap["playground-state"]["detail"]',
  "playground-items": 'PlaygroundEventMap["playground-items"]["detail"]',
  "playground-diagnostics": 'PlaygroundEventMap["playground-diagnostics"]["detail"]',
  "playground-link": 'PlaygroundEventMap["playground-link"]["detail"]',
  "playground-bind": "{ playground: Playground | Element | null }",
  "playground-render": "{ width: number; height: number }",
};

/** An event whose prop is not `on` plus its name: the change of the code is `onChange(value, detail)`. */
const HANDLER: Record<string, string> = { "playground-change": "onChange" };

/** An event's detail as TypeScript; an event with no entry in `DETAIL` throws. */
function detailOf(event: string, imports: Imports): string {
  const detail = Object.hasOwn(DETAIL, event) ? DETAIL[event] : undefined;
  if (detail === undefined)
    throw new Error(`the generators know no detail of ${event}: add it to DETAIL`);
  return tsType(detail, imports);
}

function build(api: ElementApi): ElementModel {
  const spec = SPECS[api.tag as keyof typeof SPECS];
  const imports = newImports();
  // The prop is the element's property (`readOnly`, `htmlFor`); the type is the row's.
  const attributes: AttributeProp[] = api.attributes.map((a: AttributeMember) => ({
    prop: propertyOf(a.name, a.row),
    attribute: a.name,
    type: a.type,
    description: a.description,
  }));
  const attributeNames = new Set(attributes.map((a) => a.prop));
  const writable = new Set(spec.writable);
  const properties: PropertyProp[] = [];
  for (const p of api.properties) {
    if (!writable.has(p.name) || attributeNames.has(p.name)) continue;
    if (p.name === "value") continue;
    properties.push({ prop: p.name, type: tsType(p.type, imports), description: p.description });
  }
  const events: EventProp[] = api.events
    .filter((e) => e.name.startsWith("playground-"))
    .map((e) => ({
      event: e.name,
      prop: HANDLER[e.name] ?? `on${pascal(e.name.replace(/^playground-/, ""))}`,
      detail: detailOf(e.name, imports),
      description: e.description,
    }));
  const members = [
    ...api.properties.map((p) => ({
      name: p.name,
      type: tsType(p.type, imports),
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
    members: unique,
    parts: api.parts,
    states: api.states,
    imports,
  };
}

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
  imports.map.set("paidia/core", new Set(["PlaygroundSnapshot"]));
  for (const e of all)
    for (const [from, names] of e.imports.map) {
      const have = imports.map.get(from) ?? new Set<string>();
      for (const n of names) have.add(n);
      imports.map.set(from, have);
    }
  // `ExampleItem` and `TextChange` are printed in `elements.ts` itself.
  const names = [...imports.map.values()]
    .flatMap((s) => [...s])
    .concat(["ExampleItem", "TextChange"]);
  return { imports, names: [...new Set(names)].sort() };
}

/** The few attributes whose prop is not their camelCase: `readonly` is `readOnly`, `for` is `htmlFor`. */
const ATTRIBUTE_PROPS: Record<string, string> = { readOnly: "readonly", htmlFor: "for" };
const kebab = (name: string): string => name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

/**
 * An element's wiring as short strings, which `expand` (`COMPACT_RUNTIME`) turns into the spec at
 * load: the names a prop implies (its attribute, its slot, its event) are not written out, which
 * keeps a wrapper's module small. Throws where a name is not what the runtime derives.
 */
export function compactSpec(e: ElementModel): string {
  for (const a of e.attributes)
    if ((ATTRIBUTE_PROPS[a.prop] ?? kebab(a.prop)) !== a.attribute)
      throw new Error(`${e.tag}: attribute ${a.attribute} is not derived from prop ${a.prop}`);
  for (const s of e.slots)
    if (kebab(s.prop.replace(/Slot$/, "")) !== s.name)
      throw new Error(`${e.tag}: slot ${s.name} is not derived from prop ${s.prop}`);
  for (const v of e.events)
    if (`playground${kebab(v.prop.slice(2))}` !== v.event)
      throw new Error(`${e.tag}: event ${v.event} is not derived from prop ${v.prop}`);
  const words = (list: string[]) => JSON.stringify(list.join(" "));
  return `{
  tag: ${JSON.stringify(e.tag)},
  attributes: ${words(e.attributes.map((a) => a.prop))},
  booleans: ${words(e.attributes.filter((a) => a.type === "boolean").map((a) => a.prop))},
  properties: ${words(e.properties.map((p) => p.prop))},
  slots: ${words(e.slots.map((s) => s.prop))},
  events: ${words(e.events.map((v) => v.prop))},
  value: ${hasCode(e)},
}`;
}

/** The runtime half of `compactSpec`, for a file that declares `Spec` (the one the wrapper reads). */
export const COMPACT_RUNTIME = `
/** An element's wiring as short strings (the names a prop implies are derived). */
interface Compact {
  tag: string;
  attributes: string;
  booleans: string;
  properties: string;
  slots: string;
  events: string;
  value: boolean;
}

const kebab = (name: string): string => name.replace(/[A-Z]/g, (c) => \`-\${c.toLowerCase()}\`);
const words = (list: string): string[] => (list ? list.split(" ") : []);

/** What an event would have told, for a state reached before the listener was there. */
const REPLAY: Record<string, (el: any) => unknown> = {
  onState: (el) => el.state,
  onDiagnostics: (el) => ({ diagnostics: el.diagnostics }),
};

function expand(c: Compact): Spec {
  const events = words(c.events);
  return {
    tag: c.tag,
    attributes: Object.fromEntries(
      words(c.attributes).map((p) => [p, p === "readOnly" ? "readonly" : p === "htmlFor" ? "for" : kebab(p)]),
    ),
    booleans: words(c.booleans),
    properties: words(c.properties),
    slots: Object.fromEntries(words(c.slots).map((p) => [p, kebab(p.replace(/Slot$/, ""))])),
    events: Object.fromEntries(
      events.map((p) => [p, { type: \`playground\${kebab(p.slice(2))}\`, value: p === "onChange" }]),
    ),
    replay: Object.fromEntries(events.filter((p) => p in REPLAY).map((p) => [p, REPLAY[p]])),
    value: c.value,
  } as Spec;
}
`;
