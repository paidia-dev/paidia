/**
 * How an element reads its attributes (docs/plan.md D228): each against its row, in one place. What a row
 * does not take is told to the console once, with the element, the value and what the row takes, and
 * the attribute then counts as absent. Where it is absent, what the site says for every playground
 * holds (`configure({ defaults })`); of `share` and `storage`, for a playground with an `id` of its
 * own. Markup never stops an element: nothing here throws.
 */
import {
  type AttributeRow,
  type AttributeTable,
  type AttributeValue,
  propertyOf,
  readAttribute,
} from "../data/attributes.ts";
import { defaultText } from "../data/defaults.ts";
import { settings } from "../kernel/index.ts";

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

/** The elements in a document now, in every shadow root too: the shell says when one comes and goes. */
const present = new Set<Element>();

/** `host` is in a document, or no longer. */
export function inDocument(host: Element, there: boolean): void {
  if (there) present.add(host);
  else present.delete(host);
}

/** The defaults that the console was told pass over a playground with no `id`: once a page each. */
const passedOver = new Set<string>();

/** What was said of each element's name, by the default and the `id`. */
const answers = new WeakMap<Element, Map<string, boolean>>();

/**
 * Whether what the site says for all of `share` or `storage` holds for `host` (D228): only for a
 * playground with a name of its own. That is an `id` that no other playground in the page has, or
 * for `storage` its own `storage-key`: the edits are kept under it, and a link is read by it. Without
 * one every such playground of a page would keep its edits in one place and read one link, a block
 * of a stranger's text among them; with another's `id`, such a block would get that one's.
 *
 * The answer is given once for an element in the page and its `id`, when the element first asks, and
 * holds while it has that `id`: what it keeps and what its properties read stay one. So of those that
 * are in the page together none has the name; one that comes later with an `id` that is in use takes
 * nothing by it, and nothing from the one that has it.
 */
function hasOwnName(host: Element, name: string): boolean {
  if (name === "storage" && host.getAttribute("storage-key")) return true;
  const { id, localName } = host;
  const all = `configure({ defaults: { ${name} } })`;
  if (id === "") {
    if (!passedOver.has(name)) {
      passedOver.add(name);
      console.warn(
        `<${localName}>: ${all} holds for a playground with an id of its own, and passes over one without`,
      );
    }
    return false;
  }
  const key = `${name} ${id}`;
  const before = answers.get(host)?.get(key);
  if (before !== undefined) return before;
  const others = [...present].filter(
    (other) => other !== host && other.localName === localName && other.id === id,
  );
  // One that is in no document yet asks again there.
  if (present.has(host))
    answers.set(host, (answers.get(host) ?? new Map()).set(key, others.length === 0));
  if (others.length === 0) return true;
  const taken = others.some((other) => answers.get(other)?.get(key));
  tell(
    host,
    "id",
    id,
    taken
      ? `is the id of a playground that was here before, so ${all} passes over this one`
      : `is the id of ${others.length + 1} playgrounds, so ${all} passes over them`,
  );
  return false;
}

/** What the site says for every playground of the attribute `name`, or undefined: for `host`, if given. */
export function siteDefault(name: string, row: AttributeRow, host?: Element): unknown {
  if (row.site !== "all" && row.site !== "page") return undefined;
  const all = settings().defaults as Readonly<Record<string, unknown>>;
  const value = all[propertyOf(name, row)];
  if (value === undefined || value === false || row.site === "all" || !host) return value;
  return hasOwnName(host, name) ? value : undefined;
}

/** The elements whose property refused a flag that a package may say: no attribute tells of it. */
const refused = new WeakSet<Element>();

/** The property of such a flag was set: `false` holds against the package, and nothing (`undefined`) lets it speak. */
export const flagRefused = (host: Element, off: boolean): void =>
  void refused[off ? "add" : "delete"](host);

/**
 * What unsets a flag on an element: undefined to take the attribute away, or `false` where the site says
 * it for every playground, which would hold then.
 */
export function flagOff(name: string, row: AttributeRow | undefined): "false" | undefined {
  const all = row && siteDefault(name, row);
  return all === undefined || all === false ? undefined : "false";
}

/**
 * The value of the attribute `name` of `host` by its row in `table`, else the site's default. A flag that nobody
 * says is `false`, or undefined where the package may say it.
 */
export function attributeValue<T extends AttributeTable, K extends keyof T & string>(
  host: Element,
  table: T,
  name: K,
): AttributeValue<T[K]> {
  const row = table[name] as AttributeRow;
  const raw = host.getAttribute(name);
  const read = raw === null ? undefined : readAttribute(row, raw);
  if (raw !== null && read?.wrong !== undefined) tell(host, name, raw, read.wrong);
  const said = read?.value;
  const all = said === undefined && !read?.off ? siteDefault(name, row, host) : undefined;
  if (all !== undefined)
    return readAttribute(row, defaultText(row, all)).value as AttributeValue<T[K]>;
  const off = row.type === "boolean" && (!row.byLanguage || refused.has(host));
  return (said ?? (off ? false : undefined)) as AttributeValue<T[K]>;
}
