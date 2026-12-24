/**
 * The one reader of a page's HTML, for all that the build reads in it and judges of it (docs/plan.md
 * D176, D214): parse5, which builds the tree a browser with scripts on builds, here as a small tree
 * that says where in the HTML each element stands. Who changes a page cuts and inserts at those places,
 * so the rest of it stays as it was written.
 *
 * No other file imports parse5, and none reads a tag by an expression of its own to learn what a
 * browser would make of it. The npm package holds parse5 inside its build (`npm-dist.ts`): a site
 * installs no parser.
 *
 * A page of more elements than `MAX_ELEMENTS` is not read (`Unreadable`): up to there, reading takes
 * time and memory that grow with the page's length, whatever is in it (D68).
 */
import {
  type DefaultTreeAdapterTypes,
  defaultTreeAdapter,
  parse as parseDocument,
  parseFragment,
} from "parse5";

/** A place in the HTML. */
export interface Span {
  from: number;
  to: number;
}

export interface Text {
  text: string;
}

/**
 * An element; `from` and `to` are its content's place. One that the page has no tag for, such as a
 * `<head>` it leaves out, stands at an empty place at the start. One whose text the page's end cuts
 * off (`<title>`, `<script>`) runs to that end. No place ends before it starts.
 */
export interface ElementNode extends Span {
  /** Its name, in lower case but for some of SVG's (`foreignObject`). */
  tag: string;
  /** By name in lower case but for some of SVG's; of two with a name the first. */
  attributes: ReadonlyMap<string, Attribute>;
  /** Without comments. A `<template>` has what it holds, which is no part of the document. */
  children: (ElementNode | Text)[];
  /** The whole element, with its tags. */
  outer: Span;
}

/** An attribute's value, and where it is written, with the space before it. */
export interface Attribute extends Text {
  place: Span;
}

type Source = DefaultTreeAdapterTypes.Element;
type Parent = DefaultTreeAdapterTypes.ParentNode;

/** Why a page is not read: the message goes on after the page's name, which the caller knows. */
export class Unreadable extends Error {
  override name = "Unreadable";
}

/**
 * The most elements that a page is read with: reading takes a kilobyte or two for each. Without it a
 * page of the largest size that a host takes (25 MiB) and that is all tags ends the process, and so
 * does one of 60 kB: HTML opens `<a>`, `<b>`, `<code>` and the like again in each paragraph after the
 * one that left them open, so three thousand of them over three thousand paragraphs are nine million
 * elements. A page of 10 MB with every word of its code in a `<span>` has half as many as this.
 */
export const MAX_ELEMENTS = 500_000;

/** What a browser with scripts on reads (a `<noscript>` holds text), and where; it counts the elements. */
function asABrowser() {
  let made = 0;
  const treeAdapter: typeof defaultTreeAdapter = {
    ...defaultTreeAdapter,
    createElement(...element) {
      if (++made > MAX_ELEMENTS)
        throw new Unreadable(
          `holds more than ${MAX_ELEMENTS} elements, too many to read. A page that writes fewer tags leaves <a>, <b>, <code> or the like open: HTML opens them again in every paragraph that follows`,
        );
      return defaultTreeAdapter.createElement(...element);
    },
  };
  return { sourceCodeLocationInfo: true, scriptingEnabled: true, treeAdapter };
}

/**
 * A whole page: the root holds its `<html>`, and that a `<head>`, written in the page or not. It
 * throws `Unreadable`.
 */
export const parse = (html: string): ElementNode =>
  // A browser takes the byte order mark off; for a parser it is text, which would end the head.
  treeOf(parseDocument(html.replace(/^\ufeff/, " "), asABrowser()), html);

/** A piece of a page, such as one element of its body. It throws `Unreadable`. */
export const parsePiece = (html: string): ElementNode =>
  treeOf(parseFragment(html, asABrowser()), html);

export const isElement = (node: ElementNode | Text): node is ElementNode => "tag" in node;

/** The first child with this tag, and with this attribute if one is named. */
export const childOf = (
  node: ElementNode,
  tag: string,
  attribute?: string,
): ElementNode | undefined =>
  node.children.find(
    (c): c is ElementNode =>
      isElement(c) && c.tag === tag && (attribute === undefined || c.attributes.has(attribute)),
  );

/** The elements below `node`, each before what it holds, a `<template>`'s too. */
export function* elementsIn(node: ElementNode): Generator<ElementNode> {
  // No recursion, here and in `treeOf`: a page may nest its elements as deep as it is long.
  const next = node.children.filter(isElement).reverse();
  for (let element = next.pop(); element; element = next.pop()) {
    yield element;
    for (let i = element.children.length - 1; i >= 0; i--) {
      const child = element.children[i];
      if (child && isElement(child)) next.push(child);
    }
  }
}

function treeOf(root: Parent, html: string): ElementNode {
  const nowhere = { from: 0, to: 0 };
  const top: ElementNode = {
    tag: "",
    attributes: new Map(),
    children: [],
    from: 0,
    to: html.length,
    outer: { from: 0, to: html.length },
  };
  // Each tag's attributes are read once. HTML opens an unclosed `<b>` again in every later paragraph, from
  // the one tag: read for each of them, a page of 60 kB with many attributes in it would fill the memory.
  const known = new WeakMap<object, ReadonlyMap<string, Attribute>>();
  const attributesOf = ({ attrs, sourceCodeLocation: at }: Source) => {
    const tag = at?.attrs ?? attrs;
    const before = known.get(tag);
    if (before) return before;
    const attributes = new Map<string, Attribute>();
    for (const { name, value } of attrs) {
      const written = at?.attrs?.[name];
      let from = written?.startOffset ?? 0;
      while (/[\t\n\f\r ]/.test(html[from - 1] ?? "")) from--;
      attributes.set(name, { text: value, place: { from, to: written?.endOffset ?? 0 } });
    }
    known.set(tag, attributes);
    return attributes;
  };
  const elementOf = (source: Source): ElementNode => {
    const { tagName: tag, sourceCodeLocation: at } = source;
    const attributes = attributesOf(source);
    if (!at) return { tag, attributes, children: [], ...nowhere, outer: nowhere };
    const from = at.startTag?.endOffset ?? at.endOffset;
    // An element that the page's end cuts off in its text gets the place of its start tag as its end.
    const end = at.endOffset < from ? html.length : at.endOffset;
    return {
      tag,
      attributes,
      children: [],
      from,
      to: at.endTag?.startOffset ?? end,
      outer: { from: at.startOffset, to: end },
    };
  };
  const open: [Parent, ElementNode][] = [[root, top]];
  for (let pair = open.pop(); pair; pair = open.pop()) {
    const [source, node] = pair;
    for (const child of ("content" in source ? source.content : source).childNodes)
      if ("value" in child) node.children.push({ text: child.value });
      else if ("tagName" in child) {
        const element = elementOf(child);
        node.children.push(element);
        open.push([child, element]);
      }
  }
  return top;
}
