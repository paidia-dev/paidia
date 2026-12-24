/**
 * How an element reads its attributes (docs/plan.md D228): each against its row, in one place. What a row
 * does not take is told to the console once, with the element, the value and what the row takes, and
 * the attribute then counts as absent. Markup never stops an element: nothing here throws.
 */
import {
  type AttributeRow,
  type AttributeTable,
  type AttributeValue,
  readAttribute,
} from "../data/attributes.ts";

/** What each element was told of. */
const told = new WeakMap<Element, Set<string>>();

/** Tells the console what is wrong with an attribute's value, once: in English, for the page's developer. */
export function tell(host: Element, attribute: string, value: string, wrong: string): void {
  const named = host.id === "" ? "" : ` id=${JSON.stringify(host.id)}`;
  const text = `<${host.localName}${named}> ${attribute}=${JSON.stringify(value.slice(0, 200))}: ${wrong}`;
  const said = told.get(host) ?? new Set();
  told.set(host, said);
  if (said.has(text)) return;
  said.add(text);
  console.warn(text);
}

/** The value of the attribute `name` of `host` by its row in `table`. */
export function attributeValue<T extends AttributeTable, K extends keyof T & string>(
  host: Element,
  table: T,
  name: K,
): AttributeValue<T[K]> {
  const row = table[name] as AttributeRow;
  const raw = host.getAttribute(name);
  const read = raw === null ? undefined : readAttribute(row, raw);
  if (raw !== null && read?.wrong !== undefined) tell(host, name, raw, read.wrong);
  return (read?.value ?? (row.type === "boolean" ? false : undefined)) as AttributeValue<T[K]>;
}
