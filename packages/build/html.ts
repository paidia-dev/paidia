/**
 * The parser of what the build reads of a page (`page.ts`), and of the HTML it writes itself
 * (`packages/markdown/mdx.ts`).
 *
 * It is a small one: tags, attributes with or without quotes, comments, elements that hold only
 * text. It repairs nothing, so an end tag HTML lets a page leave out (`</p>`, `</li>`) ends its
 * element only where the parent ends. It knows the character references by number, the five of XML
 * and `&nbsp;`.
 */

/** A place in the HTML. */
export interface Span {
  from: number;
  to: number;
}

/** Text with its character references read, and the first one of a name not in `ENTITIES`. */
export interface Text {
  text: string;
  unknown?: string;
}

export interface ElementNode extends Span {
  tag: string;
  attributes: ReadonlyMap<string, Attribute>;
  children: (ElementNode | Text)[];
  /** The whole element, with its tags; `from` and `to` are its content's. */
  outer: Span;
}

/** An attribute's value, and where it is written, with the space before it. */
export interface Attribute extends Text {
  place: Span;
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

function decode(written: string): Text {
  let unknown: string | undefined;
  const reference = /&(#x[0-9a-f]+|#[0-9]+|[a-z][a-z0-9]*);/gi;
  const text = lines(written).replace(reference, (whole, name: string) => {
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
    if (Object.hasOwn(ENTITIES, name)) return ENTITIES[name] as string;
    unknown ??= whole;
    return whole;
  });
  return unknown === undefined ? { text } : { text, unknown };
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

const COMMENT = /<!--(?:-?>|[\s\S]*?(?:--!?>|$))/y;
/** `<!doctype …>`, `<?…>`, `</ …>`: comments to a browser. */
const BOGUS = /<(?:[!?]|\/(?![a-z]))[^>]*>?/iy;
const END = /<\/([a-z][^\s/>]*)[^>]*>?/iy;
const START = /<([a-z][^\s/>]*)/iy;
const ATTRIBUTE = /[\s/]*([^\s/>][^\s/>=]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|((?!["'])[^\s>]+)))?/y;
const CLOSE = /[\s/]*>/y;

/** The page as a tree. */
export function parse(html: string): ElementNode {
  const root: ElementNode = {
    tag: "",
    attributes: new Map(),
    children: [],
    from: 0,
    to: html.length,
    outer: { from: 0, to: html.length },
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
    if (take(COMMENT) ?? take(BOGUS)) continue;
    const end = take(END);
    if (end) {
      const tag = (end[1] as string).toLowerCase();
      // The innermost open element of the name; what a `<template>` holds closes nothing outside it.
      let i = open.length - 1;
      while (i > 0 && open[i]?.tag !== tag && open[i]?.tag !== "template") i--;
      if (i > 0 && open[i]?.tag === tag)
        for (const [n, node] of open.splice(i).entries()) {
          node.to = next;
          node.outer.to = n === 0 ? at : next;
        }
      continue;
    }
    const start = take(START);
    if (!start) {
      top().children.push({ text: "<" });
      at++;
      continue;
    }
    const tag = (start[1] as string).toLowerCase();
    const attributes = new Map<string, Attribute>();
    for (let a = take(ATTRIBUTE); a; a = take(ATTRIBUTE)) {
      const name = (a[1] as string).toLowerCase();
      const place = { from: a.index, to: at };
      if (!attributes.has(name))
        attributes.set(name, { ...decode(a[2] ?? a[3] ?? a[4] ?? ""), place });
    }
    // A tag the page ends in the middle of is no tag.
    if (!take(CLOSE)) break;
    const closed = html[at - 2] === "/" && open.some((n) => n.tag === "svg" || n.tag === "math");
    if (SKIPS_BREAK.has(tag)) take(/\r?\n/y);
    const outer = { from: next, to: html.length };
    const node: ElementNode = { tag, attributes, children: [], from: at, to: html.length, outer };
    top().children.push(node);
    if (closed || VOID.has(tag)) node.to = outer.to = at;
    else if (RAW.has(tag)) {
      const close = new RegExp(`</${tag}(?=[\\s/>])`, "gi");
      close.lastIndex = at;
      node.to = close.exec(html)?.index ?? html.length;
      const held = html.slice(at, node.to);
      node.children.push(REFERENCES.has(tag) ? decode(held) : { text: lines(held) });
      at = node.to;
      take(END);
      outer.to = at;
    } else open.push(node);
  }
  return root;
}

type Child = ElementNode["children"][number];

export const isElement = (node: Child): node is ElementNode => "tag" in node;
