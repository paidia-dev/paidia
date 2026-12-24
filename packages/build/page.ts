/**
 * The playgrounds of a built page, read from its HTML as the element reads them in the browser
 * (`packages/element/early.ts`; docs/plan.md D176): what `paidia pages` runs.
 *
 * - **Code**: the element's own `<pre>`, exact but for one last line break; else `<template
 *   data-code>`; else its text without the children that fill a slot. The last two are dedented.
 *   With `diff`, the text after the change (D90).
 * - **Language**: the attribute `language`, else the class `language-x` of that `<pre>`.
 * - **Beside the code**: `data-setup`, `data-prelude`, `data-tests` and `data-stdin` templates,
 *   `argv`, and with the attribute `notes` the `data-after` and `data-file` ones (D96).
 * - **For the build alone** (D195): the attribute `data-build` and `<template data-expected>`, which
 *   `paidia pages` takes out of the page.
 *
 * What is no element of the page is not read: a comment, the text of a `<script>`, `<style>`,
 * `<noscript>` and the like. A `<template>` holds a page of its own, whose ids and sessions are its
 * own. A playground the build cannot run as the page would has `unread`, which says why: its code
 * or its language is not found, or what a run gets has a named character the parser does not know.
 *
 * The page is read by the small parser of ./html.ts.
 */
import { splitArgv } from "../core/argv.ts";
import { dedent } from "../core/dedent.ts";
import { type ChainPart, dependencyOrder } from "../data/chain.ts";
import { splitDiff } from "../data/diff-fence.ts";
import type { SiblingFile } from "../data/notes.ts";
import { type ElementNode, isElement, parse, type Span, type Text } from "./html.ts";

/** What an element's document is made of, the files beside its code and what a run gets as input. */
export interface ElementParts extends ChainPart {
  /** Its `<template data-file="<path>">` children, in order (D96). */
  files?: SiblingFile[];
  /** Its `<template data-tests>`: hidden tests that every run gets beside the document. */
  tests?: string;
  /** Its `<template data-stdin>`: the standard input of an output that takes one (D152). */
  stdin?: string;
  /** Its `argv`, split into arguments, for an output that takes them (D91). */
  argv?: string[];
}

/**
 * A playground another one builds on (`depends-on`, D92): its language as written, and its parts
 * without the text after its code, which the other does not have in its document (D152).
 */
export interface Used {
  language: string;
  parts: ElementParts;
}

/** A playground as one that builds on it has it. */
export const asUsed = (language: string, { after: _, ...parts }: ElementParts): Used => ({
  language,
  parts,
});

/** A `<paidia-playground>` of a page. */
export interface PagePlayground {
  /** What a message calls it: `playground "b"`, or `playground #2`, the second of its page. */
  name: string;
  id: string | undefined;
  /** Its language, as written; undefined only with `unread`. */
  language: string | undefined;
  /** The language of the page there: the nearest `lang` that says one, `en` without (D81). */
  lang: string;
  parts: ElementParts;
  /** Why it cannot be read. */
  unread?: string;
  /** Its attributes, by name. */
  attributes: ReadonlyMap<string, string>;
  /** The slots its children fill. */
  slots: ReadonlySet<string>;
  /** The page's number for the `<template>` it is in; 0 outside any. */
  tree: number;
  /** Its first `<template data-<role>>` child: the text as it is, and its place in the HTML. */
  template(role: string): { text: string; from: number; to: number } | undefined;
  /** Where its content starts and ends in the HTML. */
  from: number;
  to: number;
  /** What the page's author says of its run in the build. */
  build: BuildWords;
}

/** What a playground says to the build alone: a fence's words, or the attributes of a page written by hand. */
export interface BuildWords {
  /** `data-build="untested"`: it is not run. */
  untested: boolean;
  /** `data-build="fails"`: its code is meant to fail. */
  fails: boolean;
  /** `data-build="states"`: its proof states are written into the page (D199). */
  states: boolean;
  /** Another word of `data-build`, which is a mistake. */
  unknown?: string;
  /** `<template data-expected>`: the text its run shows. */
  expected?: string;
  /** `<template data-solution>`, which the reader may ask for (D172): it runs too. */
  solution?: string;
  /** Where the words are in the HTML, in order. */
  places: Span[];
}

/** The words of `data-build`, which are for the build alone (D195, D199): separated by white space. */
const BUILD = ["untested", "fails", "states"];

/**
 * An element's text, as `textContent` gives it: without comments and what templates hold. The
 * references in it that are not read go into `unknown`.
 */
function textOf(node: ElementNode, unknown: string[] = []): string {
  if (node.tag === "template") return "";
  return node.children.map((c) => (isElement(c) ? textOf(c, unknown) : said(c, unknown))).join("");
}

function said({ text, unknown }: Text, unread: string[]): string {
  if (unknown !== undefined) unread.push(unknown);
  return text;
}

/** What a template holds. */
const heldBy = (template: ElementNode, unknown?: string[]) =>
  textOf({ ...template, tag: "" }, unknown);

const childOf = (node: ElementNode, tag: string, attribute?: string) =>
  node.children.find(
    (c): c is ElementNode =>
      isElement(c) && c.tag === tag && (attribute === undefined || c.attributes.has(attribute)),
  );

/** The language a `language-x` class of the `<code>` or the `<pre>` names. */
function languageClass(pre: ElementNode): string | undefined {
  for (const node of [childOf(pre, "code"), pre])
    for (const name of node?.attributes.get("class")?.text.split(/\s+/) ?? []) {
      const found = /^(?:language|lang)-([A-Za-z0-9_+#.-]+)$/.exec(name);
      if (found) return found[1];
    }
  return undefined;
}

/** The attributes whose values the build uses. */
const USED = ["argv", "depends-on", "id", "language", "scope", "session"];

/** One element. */
function playground(host: ElementNode, number: number, tree: number, lang: string): PagePlayground {
  const attributes = new Map([...host.attributes].map(([name, { text }]) => [name, text]));
  const unknown = USED.flatMap((name) => host.attributes.get(name)?.unknown ?? []);
  const template = (role: string) => {
    const found = childOf(host, "template", `data-${role}`);
    return found && { text: heldBy(found, unknown), from: found.from, to: found.to };
  };
  const dedented = (role: string) => dedent(template(role)?.text ?? "") || undefined;
  const pre = childOf(host, "pre");
  const slots = new Set<string>();
  const own: ElementNode["children"] = [];
  for (const child of host.children) {
    const slot = isElement(child) ? child.attributes.get("slot") : undefined;
    if (slot === undefined) own.push(child);
    else slots.add(slot.text);
  }
  const text = pre
    ? textOf(childOf(pre, "code") ?? pre, unknown).replace(/\n$/, "")
    : (dedented("code") ?? dedent(textOf({ ...host, children: own }, unknown)));
  const language = attributes.get("language") ?? (pre && languageClass(pre));
  const id = attributes.get("id") || undefined;
  const setup = dedented("setup");
  const prelude = dedented("prelude");
  const notes = attributes.has("notes");
  // The text after the code is read with `notes`, or where the page shows it (D197).
  const shownAfter =
    (attributes.get("shown") ?? "").split(/\s+/).includes("after") ||
    childOf(host, "template", "data-after")?.attributes.has("data-shown") === true;
  const after = notes || shownAfter ? template("after")?.text : undefined;
  const files = notes
    ? host.children.flatMap((c) => {
        if (!isElement(c) || c.tag !== "template") return [];
        const name = c.attributes.get("data-file");
        return name ? [{ name: said(name, unknown), text: heldBy(c, unknown) }] : [];
      })
    : [];
  const tests = dedented("tests");
  const stdin = dedented("stdin");
  const argv = attributes.get("argv");
  const word = host.attributes.get("data-build");
  const words = word ? word.text.split(/\s+/).filter(Boolean) : [];
  const strange = words.find((w) => !BUILD.includes(w));
  const held = childOf(host, "template", "data-expected");
  const expected = held && heldBy(held, unknown);
  const solution = dedented("solution");
  const unread = !language
    ? "it names no language"
    : unknown.length > 0
      ? `it has ${unknown[0]}, a character reference the build does not read: write the character itself or its number, like &#233;, and a plain & as &amp;`
      : undefined;
  return {
    name: `playground ${id === undefined ? `#${number}` : `"${id}"`}`,
    id,
    language: language || undefined,
    lang,
    parts: {
      ...(setup ? { setup } : {}),
      ...(prelude ? { prelude } : {}),
      code: attributes.has("diff") ? splitDiff(text).code : text,
      ...(after ? { after } : {}),
      ...(files.length > 0 ? { files } : {}),
      ...(tests ? { tests } : {}),
      ...(stdin ? { stdin } : {}),
      // With either, a run sends the arguments, if only that there are none.
      ...(argv || stdin ? { argv: splitArgv(argv ?? "") } : {}),
    },
    ...(unread === undefined ? {} : { unread }),
    attributes,
    slots,
    tree,
    template,
    from: host.from,
    to: host.to,
    build: {
      untested: words.includes("untested"),
      fails: words.includes("fails"),
      states: words.includes("states"),
      ...(strange === undefined ? {} : { unknown: strange }),
      ...(expected === undefined ? {} : { expected }),
      ...(solution ? { solution } : {}),
      places: [...(word ? [word.place] : []), ...(held ? [held.outer] : [])],
    },
  };
}

/** The playgrounds of a page, in the order of their start tags; one inside another is its text. */
export function playgroundsOf(html: string): PagePlayground[] {
  const found: PagePlayground[] = [];
  let trees = 0;
  const visit = (node: ElementNode, tree: number, around: string) => {
    for (const child of node.children) {
      if (!isElement(child)) continue;
      const lang = child.attributes.get("lang")?.text.trim() || around;
      if (child.tag === "paidia-playground")
        found.push(playground(child, found.length + 1, tree, lang));
      else visit(child, child.tag === "template" ? ++trees : tree, lang);
    }
  };
  visit(parse(html), 0, "en");
  return found;
}

/** A code block of a page, `<pre><code class="language-x">`, outside any playground. */
export interface CodeBlock extends Span {
  language: string;
  /** What the generator kept of the fence's words: `data-meta`, or the `<code>`'s class after the language. */
  meta: string;
  text: string;
  /** An attribute of the `<code>`, else of its `<pre>`. */
  attribute(name: string): string | undefined;
  /** The first character reference in it that is not read. */
  unknown?: string;
}

/** The code blocks of a page that name a language, in order; `from` and `to` are the whole `<pre>`. */
export function codeBlocksOf(html: string): CodeBlock[] {
  const found: CodeBlock[] = [];
  const visit = (node: ElementNode) => {
    for (const child of node.children) {
      if (!isElement(child) || child.tag === "paidia-playground") continue;
      const code = child.tag === "pre" ? childOf(child, "code") : undefined;
      if (!code) {
        visit(child);
        continue;
      }
      const attribute = (name: string) =>
        (code.attributes.get(name) ?? child.attributes.get(name))?.text;
      // mdBook writes all of the info string into the class, quoted values and marks too.
      const [, named, words = ""] =
        /(?:^|\s)(?:language|lang)-(\S+)([\s\S]*)$/.exec(
          code.attributes.get("class")?.text ?? "",
        ) ?? [];
      const language = named ?? languageClass(child);
      if (language === undefined) continue;
      const unknown: string[] = [];
      const text = textOf(code, unknown).replace(/\n$/, "");
      found.push({
        ...child.outer,
        language,
        meta: attribute("data-meta") ?? words.trim(),
        text,
        attribute,
        ...(unknown[0] === undefined ? {} : { unknown: unknown[0] }),
      });
    }
  };
  visit(parse(html));
  return found;
}

/** What a playground builds on, dependencies first (`uses` is what a run needs of `cells`), or why it cannot run. */
export type Chain = { cells: PagePlayground[]; uses: Used[] } | { failure: string };

/**
 * What each playground of a page builds on by its `depends-on` (D92). One that cannot be read, that
 * builds on one that cannot be, or whose dependencies cannot be ordered (a cycle, an id no
 * playground has) has the reason instead. Of two with one id the last counts, as on the page.
 */
export function chainsOf(page: readonly PagePlayground[]): (playground: PagePlayground) => Chain {
  const key = (tree: number, id: string) => `${tree}\0${id}`;
  const byId = new Map<string, PagePlayground>();
  for (const p of page) if (p.id !== undefined) byId.set(key(p.tree, p.id), p);
  return (playground) => {
    if (playground.unread !== undefined) return { failure: playground.unread };
    const chain = dependencyOrder<PagePlayground>(
      playground,
      (p) =>
        (p.attributes.get("depends-on") ?? "")
          .split(/\s+/)
          .filter(Boolean)
          .map((id) => byId.get(key(p.tree, id)) ?? id),
      { name: (p) => p.id ?? "this playground" },
    );
    if ("failure" in chain) return { failure: chain.failure.message };
    const cells = chain.order.slice(0, -1);
    const uses: Used[] = [];
    for (const { name, language, parts, unread } of cells) {
      if (unread !== undefined || language === undefined)
        return { failure: `it builds on ${name}, which cannot be read: ${unread}` };
      uses.push(asUsed(language, parts));
    }
    return { cells, uses };
  };
}
