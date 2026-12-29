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
 *   `data/attributes.ts`, D139), each checked as a fence's is (`contentValue`); beyond that, an `id`
 *   that is taken, or that names a property of `window` or `document`, is refused, and a flag that
 *   says `false` is written where the site says it for all (`configure({ defaults })`, D228), and
 *   where a language may say it (`wrap`, D259);
 * - never `src`, `integrity`, `remote`, `base`, `scope`, `storage`,
 *   `storage-key`, `share`, `load`, or any other attribute: the element's
 *   attributes are made here, from this list, and nothing is copied across;
 * - only a language the page's playgrounds know (the index of the base). The console names each
 *   other one once: a misspelt name and a language with no package look the same on the page.
 */
import { ATTRIBUTES, type AttributeTable, contentNames } from "../data/attributes.ts";
import { contentOff, contentValue } from "../data/fence.ts";
import { packageIndex, defaultBase } from "../kernel/index.ts";
import { flagOff } from "./read.ts";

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
 * the element (docs/generators.md).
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

/** The `data-pg-*` names a block may set: the table's rows with `content.upgrade` (D139). */
const ALLOWED = contentNames((c) => c.upgrade === true);

/** Whether an `id` is free: an id names a property of `window`, so never one that is taken or built in. */
const free = (id: string): boolean =>
  !(id in window) && !(id in document) && !document.getElementById(id);

/** The block's allowlisted `data-pg-*` values: the `<code>`'s win over the `<pre>`'s. */
export function allowedAttributes(pre: Element, code: Element | null): Record<string, string> {
  const found: Record<string, string> = {};
  for (const name of ALLOWED)
    for (const node of [pre, code]) {
      const raw = node?.getAttribute(`data-pg-${name}`);
      if (raw === null || raw === undefined) continue;
      const value = contentValue(name, raw);
      // `data-pg-inputs="false"`: written only where the site says the flag for all, which it turns off. A
      // flag that a language may say too is always written: which language wraps is not known here (D259).
      const row = (ATTRIBUTES as AttributeTable)[name];
      const off = contentOff(name, raw) && (row?.byLanguage ? "false" : flagOff(name, row));
      if (off) found[name] = off;
      else if (value === undefined || (name === "id" && !free(value))) delete found[name];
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
