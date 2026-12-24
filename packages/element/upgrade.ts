/**
 * `upgrade()` turns plain `<pre><code>` blocks into playgrounds (docs/plan.md
 * D80): a whole site of Markdown output with one call, or with `data-upgrade`
 * on the script that loads `define.js`.
 *
 *   upgrade("pre > code[class*='language-']");
 *
 * The text stays where it is, visible and indexable, in the `<pre>` that is
 * wrapped in a `<paidia-playground>`: this is the only place an element's code
 * changes the page's nodes. Markdown output can hold text from untrusted
 * authors, so it gives the element very little (docs/plan.md D80):
 *
 * - the code, the language the block's markup names (`blockLanguage`), and the
 *   `data-pg-*` of the attributes the attribute table lets it set (`content.upgrade` in
 *   `data/attributes.ts`, D139), each checked here: `markers` takes line and plain-text marks
 *   only, an `id` that names a property of `window` is refused;
 * - never `src`, `integrity`, `remote`, `base`, `scope`, `storage`,
 *   `storage-key`, `share`, `load`, or any other attribute: the element's
 *   attributes are made here, from this list, and nothing is copied across;
 * - only a language the page's playgrounds know (the index of the base). The console names each
 *   other one once: a misspelt name and a language with no package look the same on the page.
 */
import {
  ATTRIBUTES,
  type AttributeTable,
  contentNames,
  type GLOBAL_CONTENT,
  type PlaygroundAttribute,
} from "../data/attributes.ts";
import { packageIndex, defaultBase } from "../kernel/index.ts";

export const DEFAULT_SELECTOR = "pre > code[class*='language-']";

export interface UpgradeOptions {
  /** The language of a block with no `language-x` class: a name, or a function of the `<code>`. */
  language?: string | ((code: Element) => string | undefined);
  /** Where the packages are served from (default: the page's). */
  base?: string | URL;
  /** Which languages may be upgraded; default: the base's index. */
  known?: (language: string) => boolean | Promise<boolean>;
  /** Where to look (default: the document). */
  root?: ParentNode;
  /**
   * Also upgrade the blocks that arrive later (a page that swaps its content): a
   * `MutationObserver` on the root, one pass per frame, until `signal` aborts.
   */
  observe?: boolean;
  signal?: AbortSignal;
}

/** An element's attributes, as far as the language's detection reads them. */
export type Attributes = (name: string) => string | null | undefined;

const LANGUAGE = /^[A-Za-z0-9_+#.-]+$/;
/** The classes that name no language when a node has `sourceCode` (Pandoc's). */
const NOT_LANGUAGE = /^(?:sourceCode|number|lineAnchors|startFrom|$)/;

/**
 * The language a block's markup names. `chain` is the block's nodes, nearest first: its
 * `<code>`, its `<pre>`, and the one or two wrapping blocks above. On each node, the first of:
 * a class `language-x`, `lang-x` or `highlight-x` (Markdown renderers, Hugo, mdBook, MkDocs,
 * Jekyll, Sphinx), `data-lang` or `data-language` (Hugo, Zola, Jekyll), or the class beside
 * `sourceCode` (Pandoc). The text is read as it is: a generator's colouring spans are text to
 * the element (docs/sites.md).
 */
export function blockLanguage(chain: readonly Attributes[]): string | undefined {
  for (const attribute of chain) {
    const classes = (attribute("class") ?? "").split(/\s+/);
    const found =
      classes.map((name) => /^(?:language|lang|highlight)-(.+)$/.exec(name)?.[1]).find(Boolean) ??
      attribute("data-lang") ??
      attribute("data-language") ??
      (classes.includes("sourceCode") ? classes.find((name) => !NOT_LANGUAGE.test(name)) : "");
    if (found && LANGUAGE.test(found)) return found;
  }
  return undefined;
}

/** A name the attribute table lets `upgrade()` set. */
type Allowed =
  | keyof typeof GLOBAL_CONTENT
  | {
      [K in PlaygroundAttribute]: (typeof ATTRIBUTES)[K] extends {
        readonly content: { readonly upgrade: true };
      }
        ? K
        : never;
    }[PlaygroundAttribute];

/** A name of `Allowed` whose row is a flag (`type: "boolean"`). */
type Flag = {
  [K in Allowed]: K extends PlaygroundAttribute
    ? (typeof ATTRIBUTES)[K]["type"] extends "boolean"
      ? K
      : never
    : never;
}[Allowed];

/** The `data-pg-*` names a block may set: the table's rows with `content.upgrade` (D139). */
const ALLOWED = contentNames((c) => c.upgrade === true) as readonly Allowed[];

const rowOf = (name: string) => (ATTRIBUTES as AttributeTable)[name];
const isFlag = (name: Allowed): name is Flag => rowOf(name)?.type === "boolean";

const NAME = /^[A-Za-z][\w-]{0,63}$/;
const MAX_ATTRIBUTE = 1000;

/**
 * The marks of a `markers` string that are lines or plain text: `{3,5-7}`,
 * `ins={3}`, `del={2}`, `{"A":6-10}`, `"console"`. A `/regex/` (bare or after
 * `ins=`/`del=`) and anything not understood is dropped: a regular expression
 * runs on the page's main thread and cannot be time-limited (D80).
 */
export function plainMarkers(value: string): string {
  const out: string[] = [];
  let i = 0;
  const text = value.slice(0, MAX_ATTRIBUTE);
  /** The end of a quoted string or regex starting at `i`, escapes included; -1 when not closed. */
  const closing = (from: number, quote: string): number => {
    for (let j = from + 1; j < text.length; j++) {
      if (text[j] === "\\") j++;
      else if (text[j] === quote) return j + 1;
    }
    return -1;
  };
  /** The end of a `{…}` group, quotes respected; -1 when not closed. */
  const group = (from: number): number => {
    for (let j = from + 1; j < text.length; j++) {
      const c = text[j];
      if (c === '"' || c === "'") {
        const end = closing(j, c);
        if (end < 0) return -1;
        j = end - 1;
      } else if (c === "}") return j + 1;
    }
    return -1;
  };
  /** The end of the value at `from` and whether it is kept. */
  const value1 = (from: number): { end: number; keep: boolean } => {
    const c = text[from];
    if (c === "{") {
      const end = group(from);
      return { end, keep: end > 0 };
    }
    if (c === '"' || c === "'") {
      const end = closing(from, c);
      return { end, keep: end > 0 };
    }
    if (c === "/") {
      let end = closing(from, "/");
      if (end < 0) return { end: -1, keep: false };
      while (end < text.length && /[a-z]/i.test(text[end] as string)) end++;
      return { end, keep: false };
    }
    return { end: -1, keep: false };
  };
  while (i < text.length && out.length < 100) {
    if (/\s/.test(text[i] as string)) {
      i++;
      continue;
    }
    const start = i;
    // `ins=` and `del=` (and `mark=`) before the value.
    const word = /^(mark|ins|del)=/.exec(text.slice(i));
    if (word) i += word[0].length;
    const { end, keep } = value1(i);
    if (end < 0) {
      // Not understood: skip to the next space.
      while (i < text.length && !/\s/.test(text[i] as string)) i++;
      continue;
    }
    if (keep) out.push(text.slice(start, end));
    i = end;
  }
  return out.join(" ");
}

/**
 * What an attribute of the allowlist may hold; `undefined` drops it. A flag is there unless its
 * value is `false`. A row with `values` keeps only those words. A name not cased below is
 * refused: a row that gains `content.upgrade` sets nothing until its check is written here.
 */
function clean(name: Allowed, raw: string): string | undefined {
  if (isFlag(name)) return raw === "false" ? undefined : "";
  const value = checked(name, raw.slice(0, MAX_ATTRIBUTE));
  const row = rowOf(name);
  if (value === undefined || row?.values === undefined) return value;
  const words = row.type === "words" ? value.split(" ").filter(Boolean) : [value];
  return words.every((word) => row.values?.includes(word)) ? value : undefined;
}

/** The check of each name that is not a flag. */
function checked(name: Exclude<Allowed, Flag>, value: string): string | undefined {
  switch (name) {
    case "id":
      // An id names a property of `window`: never one that is taken or built in.
      return NAME.test(value) && !(value in window) && !(value in document) && !byId(value)
        ? value
        : undefined;
    case "depends-on": {
      const ids = value.trim().split(/\s+/);
      return ids.every((id) => NAME.test(id)) ? ids.join(" ") : undefined;
    }
    case "tabs": {
      const ids = value.trim().split(/\s+/);
      return ids.every((id) => /^[\w-]{1,64}$/.test(id)) ? ids.join(" ") : undefined;
    }
    case "markers":
      return plainMarkers(value) || undefined;
    case "editor":
      return value;
    case "inputs": {
      // Empty: every field the output declares; else the kinds it knows.
      if (value.trim() === "") return "";
      const known = rowOf(name)?.values ?? [];
      const kinds = value.split(/[\s,]+/).filter((k) => known.includes(k));
      return kinds.length > 0 ? [...new Set(kinds)].join(" ") : undefined;
    }
    case "argv":
    case "title":
    case "label":
      return value.replace(/\p{Cc}/gu, " ").trim() || undefined;
    default:
      name satisfies never;
      return undefined;
  }
}

const byId = (id: string) => document.getElementById(id);

/** The block's allowlisted `data-pg-*` values: the `<code>`'s win over the `<pre>`'s. */
export function allowedAttributes(pre: Element, code: Element | null): Record<string, string> {
  const found: Record<string, string> = {};
  for (const name of ALLOWED)
    for (const node of [pre, code]) {
      const raw = node?.getAttribute(`data-pg-${name}`);
      if (raw === null || raw === undefined) continue;
      const value = clean(name, raw);
      if (value === undefined) delete found[name];
      else found[name] = value;
    }
  return found;
}

/** A block's nodes for `blockLanguage`: the `<code>`, the `<pre>`, up to two `<div>` or `<figure>` above. */
function chainOf(pre: Element, code: Element | null): Attributes[] {
  const wrapper = (node: Element | null | undefined) =>
    node && /^(?:div|figure)$/.test(node.localName) ? node : null;
  const parent = wrapper(pre.parentElement);
  return [code, pre, parent, parent && wrapper(parent.parentElement)]
    .filter((node) => node !== null)
    .map((node) => (name) => node.getAttribute(name));
}

/**
 * Wraps each matching block in a `<paidia-playground>`: the block's `<pre>`
 * moves into it unchanged. Blocks already in a playground and languages the
 * base does not have are left alone, so it can run again. Resolves with the
 * elements it made.
 */
export async function upgrade(
  selector: string = DEFAULT_SELECTOR,
  options: UpgradeOptions = {},
): Promise<HTMLElement[]> {
  const first = await pass(selector, options);
  const { signal } = options;
  if (options.observe && !signal?.aborted) {
    let frame = 0;
    const observer = new MutationObserver(() => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        if (!signal?.aborted) pass(selector, options).catch(() => {});
      });
    });
    observer.observe((options.root ?? document) as Node, { childList: true, subtree: true });
    signal?.addEventListener("abort", () => observer.disconnect(), { once: true });
  }
  return first;
}

/** The languages the console was told of: a page that is watched is looked at again and again. */
const told = new Set<string>();

/** Whether the directory at `base` has a package for `language`; said once in the console where it has none. */
async function listed(language: string, base: string | URL): Promise<boolean> {
  const packages = packageIndex(base);
  const say = (why: string) => {
    if (told.has(language)) return;
    told.add(language);
    console.info(`paidia: upgrade() leaves the "${language}" blocks as they are: ${why}`);
  };
  try {
    if ((await packages.find(language)) !== undefined) return true;
    const all = (await packages.index()).map((entry) => entry.id).join(", ");
    say(`there are packages for ${all || "none"} (${packages.base.href}index.json)`);
  } catch (error) {
    say(error instanceof Error ? error.message : String(error));
  }
  return false;
}

/** One look at the root: wraps what is new. */
async function pass(selector: string, options: UpgradeOptions): Promise<HTMLElement[]> {
  const root = options.root ?? document;
  const blocks: { pre: HTMLPreElement; code: Element | null; language: string }[] = [];
  for (const match of root.querySelectorAll(selector)) {
    const pre = match instanceof HTMLPreElement ? match : match.parentElement;
    if (!(pre instanceof HTMLPreElement)) continue;
    if (blocks.some((b) => b.pre === pre)) continue;
    const code = pre.querySelector(":scope > code");
    const given =
      typeof options.language === "function" ? code && options.language(code) : options.language;
    const language = (blockLanguage(chainOf(pre, code)) ?? given ?? "").toLowerCase();
    if (LANGUAGE.test(language)) blocks.push({ pre, code, language });
  }
  const checks = new Map<string, Promise<boolean>>();
  const known =
    options.known ?? ((language: string) => listed(language, options.base ?? defaultBase()));
  const made: HTMLElement[] = [];
  for (const { pre, code, language } of blocks) {
    if (!checks.has(language)) checks.set(language, Promise.resolve(known(language)));
    if (!(await checks.get(language))) continue;
    // The page may have changed while the index loaded.
    if (!pre.isConnected || pre.closest("paidia-playground, paidia-output")) continue;
    const element = document.createElement("paidia-playground");
    element.setAttribute("language", language);
    for (const [name, value] of Object.entries(allowedAttributes(pre, code)))
      element.setAttribute(name, value);
    // Whole before it is in the page, so that the element reads its code when it connects.
    const parent = pre.parentNode as Node;
    const next = pre.nextSibling;
    element.append(pre);
    parent.insertBefore(element, next);
    made.push(element);
  }
  return made;
}
