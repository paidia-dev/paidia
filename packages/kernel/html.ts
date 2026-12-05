/**
 * The page's one HTML sink (docs/plan.md D66, D111). Markup from a server or a package
 * becomes nodes here, sanitised in place: `toNodes` returns the cleaned fragment itself, and
 * nothing parses a cleaned string again. A frame's inline document goes through
 * `setFrameDocument`. A lint rule refuses every other HTML sink outside this file and the
 * frame's own files (`biome-plugins/no-html-sink.grit`).
 *
 * The result is stable: its serialisation, parsed again, gives the same tree. Unknown
 * elements are renamed, not unwrapped, so no nesting appears that the parser would undo.
 */

const HTML = "http://www.w3.org/1999/xhtml";

const words = (text: string) => new Set(text.split(" "));

/** The elements Markdown makes, and a few more of plain formatting. */
export const ALLOWED: ReadonlySet<string> = words(
  "a abbr b blockquote br caption code col colgroup dd del details div dl dt em h1 h2 h3 h4 h5 " +
    "h6 hr i ins kbd li mark ol p pre q s samp small span strong sub summary sup table tbody td " +
    "tfoot th thead tr u ul var",
);

/** Elements removed with what they hold. */
const DROPPED = words(
  "script style iframe frame frameset object embed applet link meta base form input button " +
    "textarea select option optgroup datalist svg math template noscript noembed noframes xmp " +
    "plaintext title head audio video source track picture canvas img image portal dialog " +
    "marquee area basefont bgsound keygen param wbr",
);

/** Block elements the parser treats as `div` (except that a list item does not close past them): renamed `div`. */
const BLOCKS = words(
  "address article aside center dir fieldset figcaption figure footer header hgroup main menu " +
    "nav search section listing",
);

/** The parser's special elements among those kept, apart from `div` and `p`: a list item does not close past one. */
const STOPS = words(
  "blockquote br caption col colgroup dd details dl dt h1 h2 h3 h4 h5 h6 hr li ol pre summary " +
    "table tbody td tfoot th thead tr ul",
);

/** The attributes each element keeps; every other attribute is removed. */
export const ATTRIBUTES: Readonly<Record<string, readonly string[]>> = {
  "*": ["title", "lang", "dir"],
  td: ["colspan", "rowspan", "align"],
  th: ["colspan", "rowspan", "align"],
  ol: ["start"],
  a: ["href"],
};

let inert: Document | undefined;

/** A document with no browsing context: nothing parsed into it runs or loads. */
const inertDocument = () => {
  inert ??= document.implementation.createHTMLDocument("");
  return inert;
};

const kept = (name: string) => [...(ATTRIBUTES["*"] ?? []), ...(ATTRIBUTES[name] ?? [])];

/** The element as another, with what it holds and the attributes the new name keeps. */
function rename(el: Element, name: string): Element {
  const renamed = el.ownerDocument.createElement(name);
  for (const attr of el.attributes)
    if (kept(name).includes(attr.name)) renamed.setAttribute(attr.name, attr.value);
  renamed.append(...el.childNodes);
  el.replaceWith(renamed);
  return renamed;
}

function clean(parent: ParentNode): void {
  for (const node of [...parent.childNodes]) {
    if (node.nodeType === Node.TEXT_NODE) continue;
    if (node.nodeType !== Node.ELEMENT_NODE) {
      node.parentNode?.removeChild(node);
      continue;
    }
    let el = node as Element;
    const name = el.namespaceURI === HTML ? el.localName : "";
    if (name === "" || DROPPED.has(name)) {
      el.remove();
      continue;
    }
    // An `is` attribute gave the element a custom-element name the serialiser writes back.
    if (!ALLOWED.has(name)) el = rename(el, BLOCKS.has(name) ? "div" : "span");
    else if (el.hasAttribute("is")) el = rename(el, name);
    const keep = kept(el.localName);
    for (const attr of [...el.attributes]) {
      const unsafeUrl = attr.name === "href" && !/^(https?:|#)/i.test(attr.value.trim());
      if (!keep.includes(attr.name) || unsafeUrl) el.removeAttribute(attr.name);
    }
    if (el.localName === "a") {
      el.setAttribute("rel", "noopener noreferrer");
      el.setAttribute("target", "_blank");
    }
    clean(el);
  }
}

/** A list item (or `dd`, `dt`) under another with only `div`, `p` or inline elements between: parsed again, it would close the outer one. */
function closesOuter(el: Element, box: Element): boolean {
  const same = el.localName === "li" ? ["li"] : ["dd", "dt"];
  for (let at = el.parentElement; at && at !== box; at = at.parentElement) {
    if (same.includes(at.localName)) return true;
    if (STOPS.has(at.localName)) return false;
  }
  return false;
}

/** A link inside another with no table cell or caption between (a table's foster parenting makes one). */
function nestedLink(a: Element, box: Element): boolean {
  for (let at = a.parentElement; at && at !== box; at = at.parentElement) {
    if (at.localName === "a") return true;
    if (["td", "th", "caption"].includes(at.localName)) return false;
  }
  return false;
}

const HEADING = /^h[1-6]$/;

/**
 * Undoes in advance what a second parse would: a heading right inside a heading or a link
 * inside a link it would close (a table's foster parenting makes both), list items it would
 * close, a `pre`'s leading newlines and a carriage return it would drop.
 */
function settle(box: Element): void {
  box.normalize();
  for (const h of box.querySelectorAll("h1, h2, h3, h4, h5, h6"))
    if (HEADING.test(h.parentElement?.localName ?? "")) rename(h, "div");
  for (const a of box.querySelectorAll("a")) if (nestedLink(a, box)) rename(a, "span");
  for (const el of box.querySelectorAll("li, dd, dt")) if (closesOuter(el, box)) rename(el, "div");
  const walker = box.ownerDocument.createTreeWalker(box, NodeFilter.SHOW_TEXT);
  for (let text = walker.nextNode(); text; text = walker.nextNode())
    if (text.nodeValue?.includes("\r")) text.nodeValue = text.nodeValue.replace(/\r\n?/g, "\n");
  for (const el of box.querySelectorAll("*"))
    for (const attr of el.attributes)
      if (attr.value.includes("\r")) attr.value = attr.value.replace(/\r\n?/g, "\n");
  for (const pre of box.querySelectorAll("pre")) {
    const first = pre.firstChild;
    if (first?.nodeType !== Node.TEXT_NODE) continue;
    const text = (first.nodeValue ?? "").replace(/^\n+/, "");
    if (text === "") pre.removeChild(first);
    else first.nodeValue = text;
  }
}

/**
 * Markup from a server's Markdown or a package, as nodes safe for the page and its policy:
 * only the elements and attributes above, links only to http(s) and fragments, opened in a
 * new browsing context without a referrer. Parsed in a document with no browsing context,
 * cleaned there, then adopted. A package's server is untrusted: a reader's program can make
 * it say anything.
 */
export function toNodes(markup: string): DocumentFragment {
  const box = inertDocument().createElement("div");
  box.innerHTML = markup;
  clean(box);
  settle(box);
  const fragment = document.createDocumentFragment();
  fragment.append(...box.childNodes);
  return fragment;
}

/** The nodes as HTML: for an API that hands out a string (`Hover.html`) and the library client (until D114). */
export function htmlOf(nodes: DocumentFragment): string {
  const box = inertDocument().createElement("div");
  box.append(nodes.cloneNode(true));
  return box.innerHTML;
}

/** Gives a sandboxed frame its inline document (D88): the framework's own frame document, never markup from a package. */
export function setFrameDocument(iframe: HTMLIFrameElement, html: string): void {
  iframe.srcdoc = html;
}
