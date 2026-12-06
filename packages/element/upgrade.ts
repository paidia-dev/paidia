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
 * - the code, the `language-x` class of the `<code>` (or `<pre>`), and these
 *   `data-pg-*` attributes: `id`, `depends-on`, `markers` (line and plain-text
 *   marks only), `argv`, `inputs`, `title`, `label`, `tabs`, `editor` (`none`, `plain`, `basic`, `full`),
 *   `readonly` and `autorun` (flags);
 * - never `src`, `integrity`, `remote`, `base`, `scope`, `storage`,
 *   `storage-key`, `share`, `load`, or any other attribute: the element's
 *   attributes are made here, from this list, and nothing is copied across;
 * - only a language the page's playgrounds know (the index of the base).
 */
import { catalog, defaultBase } from "../kernel/index.ts";
import { languageClass } from "./early.ts";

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
}

/** The `data-pg-*` names a block may set, and what each becomes. */
const ALLOWED = [
  "id",
  "depends-on",
  "markers",
  "argv",
  "inputs",
  "title",
  "label",
  "tabs",
  "editor",
  "readonly",
  "autorun",
] as const;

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

/** What an attribute of the allowlist may hold; `undefined` drops it. */
function clean(name: (typeof ALLOWED)[number], raw: string): string | undefined {
  const value = raw.slice(0, MAX_ATTRIBUTE);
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
      return value === "none" || value === "plain" || value === "basic" || value === "full"
        ? value
        : undefined;
    case "inputs": {
      // Empty: every field the output declares; else the kinds it knows.
      if (value.trim() === "") return "";
      const kinds = value.split(/[\s,]+/).filter((k) => /^(stdin|argv|options)$/.test(k));
      return kinds.length > 0 ? [...new Set(kinds)].join(" ") : undefined;
    }
    case "readonly":
    case "autorun":
      return value === "false" ? undefined : "";
    default:
      return value.replace(/\p{Cc}/gu, " ").trim() || undefined;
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
  const root = options.root ?? document;
  const blocks: { pre: HTMLPreElement; code: Element | null; language: string }[] = [];
  for (const match of root.querySelectorAll(selector)) {
    const pre = match instanceof HTMLPreElement ? match : match.parentElement;
    if (!(pre instanceof HTMLPreElement)) continue;
    if (pre.closest("paidia-playground, paidia-output, paidia-items, template")) continue;
    if (blocks.some((b) => b.pre === pre)) continue;
    const code = pre.querySelector(":scope > code");
    const given =
      typeof options.language === "function" ? code && options.language(code) : options.language;
    const language = (languageClass(pre) ?? given ?? "").toLowerCase();
    if (/^[a-z0-9_+#.-]+$/.test(language)) blocks.push({ pre, code, language });
  }
  const checks = new Map<string, Promise<boolean>>();
  const known =
    options.known ??
    (async (language: string) => {
      try {
        return (await catalog(options.base ?? defaultBase()).find(language)) !== undefined;
      } catch {
        return false;
      }
    });
  const made: HTMLElement[] = [];
  for (const { pre, code, language } of blocks) {
    if (!checks.has(language)) checks.set(language, Promise.resolve(known(language)));
    if (!(await checks.get(language))) continue;
    // The page may have changed while the index loaded.
    if (!pre.isConnected || pre.closest("paidia-playground")) continue;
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
