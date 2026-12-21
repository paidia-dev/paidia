/**
 * The playgrounds of a built page, read from its HTML as the element reads them in the browser
 * (`packages/element/early.ts`; docs/plan.md D176): what `precompute` and `annotate` run.
 *
 * - **Code**: the element's own `<pre>`, else with `attach` the `<pre>` just before it, exact but
 *   for one last line break; else `<template data-code>`; else its text without the children that
 *   fill a slot (with what a comment directly in it says: the element takes that as code too). The
 *   last two are dedented. With `diff`, the text after the change (D90).
 * - **Language**: the attribute `language`, else the class `language-x` of that `<pre>`.
 * - **Beside the code**: `data-setup`, `data-prelude` and `data-stdin` templates, `argv`, and with
 *   the attribute `notes` the `data-after` and `data-file` ones (D96).
 *
 * What is no element of the page is not read: a comment, the text of a `<script>`, `<style>`,
 * `<noscript>` and the like. A `<template>` holds a page of its own, whose ids and sessions are its
 * own. A playground whose code or language cannot be found has `unread`, which says why.
 *
 * The parser is a small one: tags, attributes with or without quotes, comments, elements that hold
 * only text. It repairs nothing, so an end tag HTML lets a page leave out (`</p>`, `</li>`) ends
 * its element only where the parent ends. It knows the character references by number, the five of
 * XML and `&nbsp;`; another name stays as it is written.
 */
import { splitArgv } from "../core/argv.ts";
import { dedent } from "../core/dedent.ts";
import { type ChainPart, dependencyOrder } from "../data/chain.ts";
import { splitDiff } from "../data/diff-fence.ts";
import type { SiblingFile } from "../data/notes.ts";

/** What an element's document is made of, the files beside its code and what a run gets as input. */
export interface ElementParts extends ChainPart {
  /** Its `<template data-file="<path>">` children, in order (D96). */
  files?: SiblingFile[];
  /** Its `<template data-stdin>`: the standard input of an output that takes one (D152). */
  stdin?: string;
  /** Its `argv`, split into arguments, for an output that takes them (D91). */
  argv?: string[];
}

/** A playground another one builds on (`depends-on`, D92): its language as written, and its parts. */
export interface Used {
  language: string;
  parts: ElementParts;
}

/** The parts of a playground that one building on it has in its document: not the text after its code. */
export const asUsed = ({ after: _, ...parts }: ElementParts): ElementParts => parts;

/** A `<paidia-playground>` of a page. */
export interface PagePlayground {
  /** What a message calls it: `playground "b"`, or `playground #2`, the second of its page. */
  name: string;
  id: string | undefined;
  /** Its language, as written; undefined only with `unread`. */
  language: string | undefined;
  parts: ElementParts;
  /** Why its code or its language cannot be read. */
  unread?: string;
  /** Its attributes, by name. */
  attributes: ReadonlyMap<string, string>;
  /** The slots its children fill. */
  slots: ReadonlySet<string>;
  /** The page's number for the `<template>` it is in; 0 outside any. */
  tree: number;
  /** The text of its first `<template data-<role>>` child, as it is. */
  template(role: string): string | undefined;
  /** Where its content starts and ends in the HTML. */
  from: number;
  to: number;
}

interface ElementNode {
  tag: string;
  attributes: ReadonlyMap<string, string>;
  /** Elements, text with its references read, and comments. */
  children: (ElementNode | string | { comment: string })[];
  from: number;
  to: number;
}

const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: "\u00a0",
};

const lines = (text: string) => text.replace(/\r\n?/g, "\n");

/** Text with its character references read. */
function decode(text: string): string {
  return lines(text).replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z]+);/gi, (whole, name: string) => {
    if (name[0] === "#") {
      const code =
        name[1] === "x" || name[1] === "X"
          ? Number.parseInt(name.slice(2), 16)
          : Number.parseInt(name.slice(1), 10);
      // Outside Unicode, as in an HTML parser: U+FFFD (String.fromCodePoint would throw).
      return code > 0 && code <= 0x10ffff && (code < 0xd800 || code > 0xdfff)
        ? String.fromCodePoint(code)
        : "\ufffd";
    }
    return Object.hasOwn(ENTITIES, name) ? (ENTITIES[name] as string) : whole;
  });
}

/** Elements with no content and no end tag. */
const VOID = new Set(
  "area base br col embed hr img input link meta param source track wbr".split(" "),
);
/** Elements that hold text, not markup, where scripts run; the last two with references in it. */
const RAW = new Set("script style iframe noscript noembed noframes xmp textarea title".split(" "));
const REFERENCES = new Set(["textarea", "title"]);
/** Where one line break after the start tag is not text. */
const SKIPS_BREAK = new Set(["pre", "listing", "textarea"]);

const COMMENT = /<!--(?:-?>|([\s\S]*?)(?:--!?>|$))/y;
/** `<!doctype …>`, `<?…>`, `</ …>`: comments to a browser. */
const BOGUS = /<(?:!|(?=\?)|\/(?![a-z]))([^>]*)>?/iy;
const END = /<\/([a-z][^\s/>]*)[^>]*>?/iy;
const START = /<([a-z][^\s/>]*)/iy;
const ATTRIBUTE = /[\s/]*([^\s/>][^\s/>=]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|((?!["'])[^\s>]+)))?/y;
const CLOSE = /[\s/]*>/y;

/** The page as a tree. */
function parse(html: string): ElementNode {
  const root: ElementNode = {
    tag: "",
    attributes: new Map(),
    children: [],
    from: 0,
    to: html.length,
  };
  const open = [root];
  const top = () => open[open.length - 1] as ElementNode;
  let at = 0;
  const take = (pattern: RegExp): RegExpExecArray | undefined => {
    pattern.lastIndex = at;
    const found = pattern.exec(html);
    if (!found) return undefined;
    at = pattern.lastIndex;
    return found;
  };
  while (at < html.length) {
    const next = html.indexOf("<", at);
    const text = html.slice(at, next < 0 ? html.length : next);
    if (text) top().children.push(decode(text));
    if (next < 0) break;
    at = next;
    const comment = take(COMMENT) ?? take(BOGUS);
    if (comment) {
      top().children.push({ comment: lines(comment[1] ?? "") });
      continue;
    }
    const end = take(END);
    if (end) {
      const tag = (end[1] as string).toLowerCase();
      // The innermost open element of the name; what a `<template>` holds closes nothing outside it.
      let i = open.length - 1;
      while (i > 0 && open[i]?.tag !== tag && open[i]?.tag !== "template") i--;
      if (i > 0 && open[i]?.tag === tag) for (const node of open.splice(i)) node.to = next;
      continue;
    }
    const start = take(START);
    if (!start) {
      top().children.push("<");
      at++;
      continue;
    }
    const tag = (start[1] as string).toLowerCase();
    const attributes = new Map<string, string>();
    for (let a = take(ATTRIBUTE); a; a = take(ATTRIBUTE)) {
      const name = (a[1] as string).toLowerCase();
      if (!attributes.has(name)) attributes.set(name, decode(a[2] ?? a[3] ?? a[4] ?? ""));
    }
    // A tag the page ends in the middle of is no tag.
    if (!take(CLOSE)) break;
    const closed = html[at - 2] === "/" && open.some((n) => n.tag === "svg" || n.tag === "math");
    if (SKIPS_BREAK.has(tag)) take(/\r?\n/y);
    const node: ElementNode = { tag, attributes, children: [], from: at, to: html.length };
    top().children.push(node);
    if (closed || VOID.has(tag)) node.to = at;
    else if (RAW.has(tag)) {
      const close = new RegExp(`</${tag}(?=[\\s/>])`, "gi");
      close.lastIndex = at;
      node.to = close.exec(html)?.index ?? html.length;
      const held = html.slice(at, node.to);
      node.children.push(REFERENCES.has(tag) ? decode(held) : lines(held));
      at = node.to;
      take(END);
    } else open.push(node);
  }
  return root;
}

type Child = ElementNode["children"][number];

const isElement = (node: Child | undefined): node is ElementNode =>
  typeof node === "object" && "tag" in node;

/** An element's text, as `textContent` gives it: without comments and what templates hold. */
function textOf(node: ElementNode): string {
  if (node.tag === "template") return "";
  return node.children
    .map((c) => (typeof c === "string" ? c : isElement(c) ? textOf(c) : ""))
    .join("");
}

/** What a template holds. */
const heldBy = (template: ElementNode) => textOf({ ...template, tag: "" });

const childOf = (node: ElementNode, tag: string, attribute?: string) =>
  node.children.find(
    (c): c is ElementNode =>
      isElement(c) && c.tag === tag && (attribute === undefined || c.attributes.has(attribute)),
  );

/** The language a `language-x` class of the `<code>` or the `<pre>` names. */
function languageClass(pre: ElementNode): string | undefined {
  for (const node of [childOf(pre, "code"), pre])
    for (const name of node?.attributes.get("class")?.split(/\s+/) ?? []) {
      const found = /^(?:language|lang)-([A-Za-z0-9_+#.-]+)$/.exec(name);
      if (found) return found[1];
    }
  return undefined;
}

/** One element, `before` the element that comes just before it. */
function playground(
  host: ElementNode,
  before: ElementNode | undefined,
  number: number,
  tree: number,
): PagePlayground {
  const { attributes } = host;
  const template = (role: string) => {
    const found = childOf(host, "template", `data-${role}`);
    return found && heldBy(found);
  };
  const dedented = (role: string) => dedent(template(role) ?? "") || undefined;
  const attach = attributes.has("attach");
  const pre = childOf(host, "pre") ?? (attach && before?.tag === "pre" ? before : undefined);
  const slots = new Set<string>();
  let own = "";
  for (const child of host.children) {
    if (typeof child === "string") own += child;
    else if (!isElement(child)) own += child.comment;
    else {
      const slot = child.attributes.get("slot");
      if (slot === undefined) own += textOf(child);
      else slots.add(slot);
    }
  }
  const text = pre
    ? textOf(childOf(pre, "code") ?? pre).replace(/\n$/, "")
    : (dedented("code") ?? dedent(own));
  const language = attributes.get("language") ?? (pre && languageClass(pre));
  const id = attributes.get("id") || undefined;
  const unread = !language
    ? "it names no language"
    : attach && !pre && text === ""
      ? "it has the attribute attach, and no <pre> comes just before it"
      : undefined;
  const setup = dedented("setup");
  const prelude = dedented("prelude");
  const notes = attributes.has("notes");
  const after = notes ? template("after") : undefined;
  const files = notes
    ? host.children.flatMap((c) => {
        const name = isElement(c) && c.tag === "template" && c.attributes.get("data-file");
        return typeof name === "string" ? [{ name, text: heldBy(c as ElementNode) }] : [];
      })
    : [];
  const stdin = dedented("stdin");
  const argv = attributes.get("argv");
  return {
    name: `playground ${id === undefined ? `#${number}` : `"${id}"`}`,
    id,
    language: language || undefined,
    parts: {
      ...(setup ? { setup } : {}),
      ...(prelude ? { prelude } : {}),
      code: attributes.has("diff") ? splitDiff(text).code : text,
      ...(after ? { after } : {}),
      ...(files.length > 0 ? { files } : {}),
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
  };
}

/** The playgrounds of a page, in the order of their start tags; one inside another is its text. */
export function playgroundsOf(html: string): PagePlayground[] {
  const found: PagePlayground[] = [];
  let trees = 0;
  const visit = (node: ElementNode, tree: number) => {
    let before: ElementNode | undefined;
    for (const child of node.children) {
      if (!isElement(child)) continue;
      if (child.tag === "paidia-playground")
        found.push(playground(child, before, found.length + 1, tree));
      else visit(child, child.tag === "template" ? ++trees : tree);
      before = child;
    }
  };
  visit(parse(html), 0);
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
      uses.push({ language, parts });
    }
    return { cells, uses };
  };
}
