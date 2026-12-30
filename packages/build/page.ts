/**
 * The playgrounds of a built page, read from its HTML as the element reads them in the browser
 * (`packages/element/early.ts`; docs/plan.md D176): what `paidia pages` runs.
 *
 * - **Code**: the element's own `<pre>`, exact but for one last line break; else `<template
 *   data-code>`; else its text without the children that fill a slot. The last two are dedented.
 *   With `diff`, the text after the change (D90).
 * - **Language**: the attribute `language`, else the class `language-x` of that `<pre>`.
 * - **Beside the code**: `data-setup`, `data-prelude`, `data-tests`, `data-stdin` and `data-args` templates,
 *   `argv` and `variant`, and with the attribute `notes` the `data-after` and `data-file` ones (D96).
 * - **For the build alone** (D195): the attribute `data-build` and `<template data-expected>`, which
 *   `paidia pages` takes out of the page.
 *
 * What is no element of the page is not read: a comment, the text of a `<script>`, `<style>`,
 * `<noscript>` and the like. A `<template>` holds a page of its own, whose ids and sessions are its
 * own. A playground that names no language cannot be run (`chainsOf` says so).
 *
 * ./html.ts reads the page, as a browser does: what a browser closes early (a `<p>` before a `<pre>`,
 * with the playground in it) ends there for the build too.
 */
import { splitArgv } from "../core/argv.ts";
import { dedent } from "../core/dedent.ts";
import { ATTRIBUTES, readAttribute } from "../data/attributes.ts";
import { type ChainPart, dependencyOrder } from "../data/chain.ts";
import { splitDiff } from "../data/diff-fence.ts";
import type { SiblingFile } from "../data/notes.ts";
import { readArgs } from "../data/page-args.ts";
import type { MadeFile } from "../data/prefix.ts";
import { printable } from "../data/printable.ts";
import { parseVariant, type VariantOption } from "../data/variant.ts";
import { namesIn } from "../protocol/parts.ts";
import { childOf, type ElementNode, isElement, parse, type Span } from "./html.ts";

/** What an element's document is made of, the files beside its code and what a run gets as input. */
export interface ElementParts extends ChainPart {
  /** Its `<template data-file="<path>">` children, in order (D96); `made`: the text is another playground's (D262). */
  files?: (SiblingFile & Pick<MadeFile, "made">)[];
  /** Its `<template data-tests>`: hidden tests that every run gets beside the document. */
  tests?: string;
  /** Its `<template data-stdin>`: the standard input of an output that takes one (D152). */
  stdin?: string;
  /** Its `argv`, split into arguments, for an output that takes them (D91). */
  argv?: string[];
  /** Its `<template data-args>`: by an output's id, what a run of it is told (D264). */
  args?: Readonly<Record<string, unknown>>;
  /** Its `variant`: which variants of the package may run it (D160); without it, every one. */
  variant?: VariantOption;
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

/** A playground's parts as a reader has them who solved it, if it is an exercise with a solution. */
export const solvedParts = ({ parts, build }: PagePlayground): ElementParts =>
  build.solution === undefined ? parts : { ...parts, code: build.solution };

/** What a playground builds on, each exercise solved. */
export const solvedOf = ({ cells, uses }: Exclude<Chain, { failure: string }>): Used[] =>
  uses.map((used, i) => {
    const code = cells[i]?.build.solution;
    return code === undefined ? used : { ...used, parts: { ...used.parts, code } };
  });

/** A `<paidia-playground>` of a page. */
export interface PagePlayground {
  /** What a message calls it: `playground "b"`, or `playground #2`, the second of its page. */
  name: string;
  id: string | undefined;
  /** Its language, as written; undefined where it names none. */
  language: string | undefined;
  /** The language of the page there: the nearest `lang` that says one, `en` without (D81). */
  lang: string;
  parts: ElementParts;
  /** Its attributes, by name. */
  attributes: ReadonlyMap<string, string>;
  /** Whether a flag is on, as the element reads it: there, and not `false` (D228). */
  flag(name: "notes" | "diff" | "precompute"): boolean;
  /** The slots its children fill. */
  slots: ReadonlySet<string>;
  /** The page's number for the `<template>` it is in; 0 outside any. */
  tree: number;
  /** What the page's `<paidia-output for>` of its id show, by the names they have there. */
  shownApart: readonly string[];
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

/** What a page wrote, in quotes for a message, with what a terminal obeys written out: the page may be a stranger's (D243). */
export const quoted = (text: string): string => printable(JSON.stringify(text));

/** The words of `data-build`, which are for the build alone (D195, D199): separated by white space. */
const BUILD = ["untested", "fails", "states"];

/** An element's text, as `textContent` gives it: without what templates hold. */
function textOf(node: ElementNode): string {
  if (node.tag === "template") return "";
  return node.children.map((c) => (isElement(c) ? textOf(c) : c.text)).join("");
}

/** What a template holds. */
const heldBy = (template: ElementNode) => textOf({ ...template, tag: "" });

/**
 * The order in which two elements are written. It is not always the tree's: a browser puts what a
 * `<table>` cannot hold before the table.
 */
const inSource = (a: ElementNode, b: ElementNode) => a.outer.from - b.outer.from;

/** The language a `language-x` class of the `<code>` or the `<pre>` names. */
function languageClass(pre: ElementNode): string | undefined {
  for (const node of [childOf(pre, "code"), pre])
    for (const name of node?.attributes.get("class")?.text.split(/\s+/) ?? []) {
      const found = /^(?:language|lang)-([A-Za-z0-9_+#.-]+)$/.exec(name);
      if (found) return found[1];
    }
  return undefined;
}

/** One element. */
function playground(
  host: ElementNode,
  { number, tree, lang }: { number: number; tree: number; lang: string },
): Omit<PagePlayground, "shownApart"> {
  const attributes = new Map([...host.attributes].map(([name, { text }]) => [name, text]));
  const flag = (name: "notes" | "diff" | "precompute") => {
    const raw = attributes.get(name);
    return raw !== undefined && readAttribute(ATTRIBUTES[name], raw).value === true;
  };
  const template = (role: string) => {
    const found = childOf(host, "template", `data-${role}`);
    return found && { text: heldBy(found), from: found.from, to: found.to };
  };
  const dedented = (role: string) => dedent(template(role)?.text ?? "") || undefined;
  // Not a part the page shows beside the code (D197), as `preOf` of the element.
  const pre = host.children.find(
    (child): child is ElementNode =>
      isElement(child) &&
      child.tag === "pre" &&
      !(child.attributes.get("class")?.text ?? "").split(/\s+/).includes("pg-fixed"),
  );
  const slots = new Set<string>();
  const own: ElementNode["children"] = [];
  for (const child of host.children) {
    const slot = isElement(child) ? child.attributes.get("slot") : undefined;
    if (slot === undefined) own.push(child);
    else slots.add(slot.text);
  }
  const text = pre
    ? textOf(childOf(pre, "code") ?? pre).replace(/\n$/, "")
    : (dedented("code") ?? dedent(textOf({ ...host, children: own })));
  const language = attributes.get("language") ?? (pre && languageClass(pre));
  const id = attributes.get("id") || undefined;
  const setup = dedented("setup");
  const prelude = dedented("prelude");
  const notes = flag("notes");
  // The text after the code is read with `notes`, or where the page shows it (D197).
  const shownAfter =
    (attributes.get("shown") ?? "").split(/\s+/).includes("after") ||
    childOf(host, "template", "data-after")?.attributes.has("data-shown") === true;
  const after = notes || shownAfter ? template("after")?.text : undefined;
  const files = notes
    ? host.children.flatMap((c) => {
        if (!isElement(c) || c.tag !== "template") return [];
        const [name, from, output] = ["data-file", "data-from", "data-output"].map(
          (attribute) => c.attributes.get(attribute)?.text,
        );
        if (name === undefined) return [];
        const made = { ...(from ? { from } : {}), ...(output ? { output } : {}) };
        return [{ name, text: heldBy(c), ...made }];
      })
    : [];
  const tests = dedented("tests");
  const stdin = dedented("stdin");
  const argv = attributes.get("argv");
  const args = readArgs(dedented("args") ?? "");
  // A text that is no choice is as absent, as on the page.
  const variant = parseVariant(attributes.get("variant") ?? "");
  const word = host.attributes.get("data-build");
  const words = word ? word.text.split(/\s+/).filter(Boolean) : [];
  const strange = words.find((w) => !BUILD.includes(w));
  const held = childOf(host, "template", "data-expected");
  const expected = held && heldBy(held);
  const solution = dedented("solution");
  return {
    name: `playground ${id === undefined ? `#${number}` : quoted(id)}`,
    id,
    language: language || undefined,
    lang,
    parts: {
      ...(setup ? { setup } : {}),
      ...(prelude ? { prelude } : {}),
      code: flag("diff") ? splitDiff(text).code : text,
      ...(after ? { after } : {}),
      ...(files.length > 0 ? { files } : {}),
      ...(tests ? { tests } : {}),
      ...(stdin ? { stdin } : {}),
      // With either, a run sends the arguments, if only that there are none.
      ...(argv || stdin ? { argv: splitArgv(argv ?? "") } : {}),
      ...(args ? { args } : {}),
      ...(variant && variant !== "auto" ? { variant } : {}),
    },
    attributes,
    flag,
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
  const found: { host: ElementNode; tree: number; lang: string }[] = [];
  /** What `<paidia-output>` shows, by the tree and the id that it names: `for` finds an id in its own tree. */
  const apart = new Map<string, string[]>();
  let trees = 0;
  const visit = (node: ElementNode, tree: number, around: string) => {
    for (const child of node.children) {
      if (!isElement(child)) continue;
      const lang = child.attributes.get("lang")?.text.trim() || around;
      if (child.tag === "paidia-playground") found.push({ host: child, tree, lang });
      else visit(child, child.tag === "template" ? ++trees : tree, lang);
      if (child.tag !== "paidia-output") continue;
      const key = `${tree} ${child.attributes.get("for")?.text}`;
      const names = namesIn(child.attributes.get("output")?.text ?? "");
      apart.set(key, [...(apart.get(key) ?? []), ...names]);
    }
  };
  visit(parse(html), 0, "en");
  return found
    .sort((a, b) => inSource(a.host, b.host))
    .map(({ host, tree, lang }, i) => {
      const one = playground(host, { number: i + 1, tree, lang });
      return { ...one, shownApart: apart.get(`${tree} ${one.id}`) ?? [] };
    });
}

/** A code block of a page, `<pre><code class="language-x">`, outside any playground. */
export interface CodeBlock extends Span {
  language: string;
  /** What the generator kept of the fence's words: `data-meta`, or the `<code>`'s class after the language. */
  meta: string;
  text: string;
  /** An attribute of the `<code>`, else of its `<pre>`. */
  attribute(name: string): string | undefined;
}

/** The code blocks of a page that name a language, in order; `from` and `to` are the whole `<pre>`. */
export function codeBlocksOf(html: string): CodeBlock[] {
  const found: { pre: ElementNode; code: ElementNode }[] = [];
  const visit = (node: ElementNode) => {
    for (const child of node.children) {
      if (!isElement(child) || child.tag === "paidia-playground") continue;
      const code = child.tag === "pre" ? childOf(child, "code") : undefined;
      if (code) found.push({ pre: child, code });
      else visit(child);
    }
  };
  visit(parse(html));
  return found
    .sort((a, b) => inSource(a.pre, b.pre))
    .flatMap(({ pre, code }) => {
      const attribute = (name: string) =>
        (code.attributes.get(name) ?? pre.attributes.get(name))?.text;
      // mdBook writes all of the info string into the class, quoted values and marks too.
      const [, named, words = ""] =
        /(?:^|\s)(?:language|lang)-(\S+)([\s\S]*)$/.exec(
          code.attributes.get("class")?.text ?? "",
        ) ?? [];
      const language = named ?? languageClass(pre);
      if (language === undefined) return [];
      const meta = attribute("data-meta") ?? words.trim();
      const text = textOf(code).replace(/\n$/, "");
      return [{ ...pre.outer, language, meta, text, attribute }];
    });
}

/**
 * A playground's language, what it builds on, dependencies first (`uses` is what a run needs of
 * `cells`), and by its name each file that another playground makes, with that one (D262); or why it cannot run.
 */
export type Chain =
  | {
      language: string;
      cells: PagePlayground[];
      uses: Used[];
      makers: ReadonlyMap<string, PagePlayground>;
    }
  | { failure: string };

const NO_LANGUAGE = "it names no language";

/**
 * What each playground of a page builds on by its `depends-on` (D92), and what makes its files. One that names no
 * language, that builds on one that names none, or whose dependencies cannot be ordered (a cycle, an
 * id no playground has) has the reason instead. Of two with one id the last counts, as on the page.
 */
export function chainsOf(page: readonly PagePlayground[]): (playground: PagePlayground) => Chain {
  const key = (tree: number, id: string) => `${tree}\0${id}`;
  const byId = new Map<string, PagePlayground>();
  for (const p of page) if (p.id !== undefined) byId.set(key(p.tree, p.id), p);
  const usesOf = (p: PagePlayground) =>
    (p.attributes.get("depends-on") ?? "")
      .split(/\s+/)
      .filter(Boolean)
      .map((id) => byId.get(key(p.tree, id)) ?? id);
  /** The playgrounds that `p` has an output of as a file. */
  const firstOf = (p: PagePlayground) =>
    (p.parts.files ?? []).flatMap(
      ({ from, output }) => (from && output && byId.get(key(p.tree, from))) || [],
    );
  const order = (
    root: PagePlayground,
    dependsOn: (p: PagePlayground) => (PagePlayground | string)[],
  ) =>
    dependencyOrder<PagePlayground>(root, dependsOn, {
      name: (p) => (p.id === undefined ? "this playground" : quoted(p.id)),
      quote: quoted,
    });
  return (playground) => {
    const { language } = playground;
    if (language === undefined) return { failure: NO_LANGUAGE };
    const chain = order(playground, usesOf);
    if ("failure" in chain) return { failure: chain.failure.message };
    const makers = new Map<string, PagePlayground>();
    for (const { name, from } of playground.parts.files ?? []) {
      const source = from && byId.get(key(playground.tree, from));
      if (source) makers.set(name, source);
      else if (from)
        return {
          failure: `the file ${quoted(name)} is made by ${quoted(from)}, and no playground of the page has this id`,
        };
    }
    // An output is there once its playground ran, so two cannot wait for each other's.
    const runs = order(playground, (p) => [...usesOf(p), ...firstOf(p)]);
    if ("failure" in runs) return { failure: runs.failure.message };
    const cells = chain.order.slice(0, -1);
    const uses: Used[] = [];
    for (const cell of cells) {
      if (cell.language === undefined)
        return { failure: `it builds on ${cell.name}, which cannot be read: ${NO_LANGUAGE}` };
      uses.push(asUsed(cell.language, cell.parts));
    }
    return { language, cells, uses, makers };
  };
}
