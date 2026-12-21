/**
 * The page's one HTML sink (docs/plan.md D66, D111). Markup from a server or a package
 * becomes nodes here, sanitised in place: `toNodes` returns the cleaned fragment itself, and
 * nothing parses a cleaned string again. A frame's inline document goes through
 * `setFrameDocument`. A lint rule refuses every other HTML sink outside this file and the
 * frame's own files (`biome-plugins/no-html-sink.grit`).
 *
 * The result is stable: its serialisation, parsed again, gives the same tree. Unknown
 * elements are renamed, not unwrapped, so no nesting appears that the parser would undo.
 *
 * Trusted Types (D122): where the browser has them, this file makes one policy, `paidia`, and
 * it is never handed out, and only `toNodes` and `setFrameDocument` use it. A page that enforces them (`require-trusted-types-for 'script'`,
 * `paidia headers --trusted-types`) lists `paidia` in its `trusted-types`; a page that does
 * not enforce them is unaffected. No default policy.
 */

import { needsHook } from "../sandbox/rules.ts";
import { sandboxSettings } from "./config.ts";

const HTML = "http://www.w3.org/1999/xhtml";

/** What of the Trusted Types API this file uses (TypeScript's DOM library has no types for it). */
interface TrustedTypes {
  createPolicy(
    name: string,
    rules: { createHTML(input: string): string },
  ): { createHTML(input: string): unknown };
}

let policy: ReturnType<TrustedTypes["createPolicy"]> | undefined;

/**
 * `text` as the type an HTML sink takes: a `TrustedHTML` of the `paidia` policy where the browser
 * has Trusted Types, else the text itself. Typed `string`, as the DOM's setters are. The policy
 * lives in this module and is never handed out, so only this file's two sinks can use it.
 */
function typed(text: string): string {
  if (policy === undefined) {
    // The browser's API alone: where it has none, an element whose id is `trustedTypes` is found
    // under that name on the window, and it makes no policy.
    const types: unknown = (globalThis as { trustedTypes?: unknown }).trustedTypes;
    const create =
      typeof types === "object" && types !== null
        ? (types as Partial<TrustedTypes>).createPolicy
        : undefined;
    if (typeof create !== "function") return text;
    policy = make(types as TrustedTypes, create);
  }
  return policy.createHTML(text) as string;
}

/** The `paidia` policy, or the error that says what the page's `trusted-types` must list. */
function make(
  types: TrustedTypes,
  create: TrustedTypes["createPolicy"],
): ReturnType<TrustedTypes["createPolicy"]> {
  try {
    return create.call(types, "paidia", { createHTML: (input) => input });
  } catch (cause) {
    const why = cause instanceof Error ? cause.message : String(cause);
    throw new Error(
      `Trusted Types refused the policy "paidia" (${why}): the page's \`trusted-types\` directive must list \`paidia\` (\`paidia headers --trusted-types\` prints it)`,
      { cause },
    );
  }
}

const words = (text: string) => new Set(text.split(" "));

/** The elements Markdown makes, and a few more of plain formatting. */
export const ALLOWED: ReadonlySet<string> = words(
  "a abbr b bdi blockquote br caption code col colgroup dd del details div dl dt em h1 h2 h3 h4 h5 " +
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

const list = (...names: string[]): readonly string[] => Object.freeze(names);

/** The attributes each element keeps, read by its own keys; every other attribute is removed. */
export const ATTRIBUTES: Readonly<Record<string, readonly string[]>> = Object.freeze({
  "*": list("title", "lang", "dir"),
  td: list("colspan", "rowspan", "align"),
  th: list("colspan", "rowspan", "align"),
  ol: list("start"),
  a: list("href"),
});

let inert: Document | undefined;

/** A document with no browsing context: nothing parsed into it runs or loads. */
const inertDocument = () => {
  inert ??= document.implementation.createHTMLDocument("");
  return inert;
};

/** What `name` keeps: a list on `Object.prototype` is none. */
const kept = (name: string) => [
  ...(ATTRIBUTES["*"] ?? []),
  ...((Object.hasOwn(ATTRIBUTES, name) && ATTRIBUTES[name]) || []),
];

/** The element as another, with what it holds and the attributes the new name keeps. */
function rename(el: Element, name: string): Element {
  const renamed = el.ownerDocument.createElement(name);
  for (const attr of el.attributes)
    if (kept(name).includes(attr.name)) renamed.setAttribute(attr.name, attr.value);
  renamed.append(...el.childNodes);
  el.replaceWith(renamed);
  return renamed;
}

/**
 * RIGHT-TO-LEFT OVERRIDE, left out of every text (D115): it alone draws a host's letters backwards,
 * and 63 of them exhaust the depth of the bidirectional algorithm, so that no isolate holds.
 */
const OVERRIDE = "\u202e";

/** Shows the host of a link after it, in an isolate: the words before it cannot take it apart (D115). */
function showHost(a: Element, host: string): void {
  const text = `(${host})`;
  const next = a.nextSibling;
  const after = next?.nextSibling;
  // Markup this file has cleaned before (`htmlOf`) has it already.
  if (
    next?.nodeType === Node.TEXT_NODE &&
    next.nodeValue === " " &&
    after instanceof Element &&
    after.localName === "bdi" &&
    after.attributes.length === 0 &&
    after.childElementCount === 0 &&
    after.textContent === text
  )
    return;
  const shown = a.ownerDocument.createElement("bdi");
  shown.textContent = text;
  a.after(" ", shown);
}

function clean(parent: ParentNode): void {
  for (const node of [...parent.childNodes]) {
    if (node.nodeType === Node.TEXT_NODE) {
      node.nodeValue = (node.nodeValue ?? "").replaceAll(OVERRIDE, "");
      continue;
    }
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
      const shown = shownLink(el);
      if (shown === undefined) {
        // A link that would carry a long query or fragment, or a name, is its text only (D115).
        el = rename(el, "span");
      } else {
        if (shown.href !== undefined) el.setAttribute("href", shown.href);
        el.setAttribute("rel", "noopener noreferrer");
        el.setAttribute("target", "_blank");
        clean(el);
        // The link shows where it goes: its words, then the host, never shortened (D115).
        if (shown.host !== "") showHost(el, shown.host);
        continue;
      }
    }
    clean(el);
  }
}

/** The most a link's query and fragment may hold before it is shown as text (D115). */
export const LINK_EXTRA_MAX = 64;

/**
 * The address a link opens and the host it shows, both of one parsed URL: `https:x.org/..` has
 * the host `x.org` alone, and is a path of the site when a page of the same scheme resolves it.
 * The host is ASCII, as the URL parser gives it, and `""` for a link within the page (`#…`) or
 * without an address. Undefined for a link that is text, because a server could put what it saw
 * in it: one whose query and fragment together are longer than `LINK_EXTRA_MAX`, one with a user
 * name or a password, and one that is not a URL.
 */
function shownLink(a: Element): { readonly href?: string; readonly host: string } | undefined {
  const href = (a.getAttribute("href") ?? "").trim();
  if (href.startsWith("#")) return href.length > LINK_EXTRA_MAX ? undefined : { href, host: "" };
  if (href === "") return { host: "" };
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return undefined;
  }
  if (url.username !== "" || url.password !== "") return undefined;
  if (url.search.length + url.hash.length > LINK_EXTRA_MAX) return undefined;
  return { href: url.href, host: url.host };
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
export function toNodes(markup: string, options: { foreign?: boolean } = {}): DocumentFragment {
  const box = inertDocument().createElement("div");
  box.innerHTML = typed(markup);
  return safeNodes(box, options);
}

/**
 * `text` as a link to `href`, an `http(s)` URL, under the rule of a link in `toNodes`: with its host
 * after it, or the text alone (docs/plan.md D115, D169). Any other `href` gives the text, and so does
 * every one on a page that shows a server's Markdown as text (D122).
 */
export function linkTo(text: string, href: string): DocumentFragment {
  const box = inertDocument().createElement("div");
  const web = /^https?:/i.test(href) && !needsHook(sandboxSettings(), "markup");
  const a = box.appendChild(inertDocument().createElement(web ? "a" : "span"));
  if (web) a.setAttribute("href", href);
  a.textContent = text;
  return safeNodes(box, {});
}

/** What `box` holds, cleaned in place and adopted into the page's document. */
function safeNodes(box: Element, options: { foreign?: boolean }): DocumentFragment {
  clean(box);
  const fragment = document.createDocumentFragment();
  // A foreign package's or document's server shows words only, with no link to click (D115).
  if (Object.hasOwn(options, "foreign") && options.foreign) {
    fragment.append(textOf(box));
    return fragment;
  }
  settle(box);
  fragment.append(...box.childNodes);
  return fragment;
}

const BREAKS = words(
  "address blockquote br dd div dl dt h1 h2 h3 h4 h5 h6 hr li ol p pre table tr ul",
);

/**
 * The words in `box`, with a line break where a block ends, as one text node. A `bdi` is between
 * U+2068 and U+2069, the isolate of plain text.
 */
function textOf(box: Element): Text {
  let text = "";
  const walk = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) text += node.nodeValue ?? "";
    else if (node.nodeType === Node.ELEMENT_NODE) {
      const breaks = BREAKS.has((node as Element).localName);
      const isolate = (node as Element).localName === "bdi";
      if (breaks && !text.endsWith("\n")) text += "\n";
      if (isolate) text += "\u2068";
      for (const child of node.childNodes) walk(child);
      if (isolate) text += "\u2069";
      if (breaks && !text.endsWith("\n")) text += "\n";
    }
  };
  walk(box);
  return document.createTextNode(text.replace(/\n{3,}/g, "\n\n").trim());
}

/** The nodes as HTML: for an API that hands out a string (`Hover.html`). */
export function htmlOf(nodes: DocumentFragment): string {
  const box = inertDocument().createElement("div");
  box.append(nodes.cloneNode(true));
  return box.innerHTML;
}

/** Gives a sandboxed frame its inline document (D88): the framework's own frame document, never markup from a package. */
export function setFrameDocument(iframe: HTMLIFrameElement, html: string): void {
  iframe.srcdoc = typed(html);
}
