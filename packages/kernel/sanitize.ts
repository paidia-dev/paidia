/**
 * HTML from a server's Markdown, made safe for the page and its policy
 * (docs/plan.md D66). Used by the language-server client (`lsp.ts`) and by the
 * session's queries (`queries/markup.ts`); a module of its own so that the
 * session does not load the client.
 */

const HTML = "http://www.w3.org/1999/xhtml";

/** The elements Markdown makes, and a few more of plain formatting. */
const ALLOWED = new Set(
  (
    "a abbr b blockquote br caption code col colgroup dd del details div dl dt em h1 h2 h3 h4 h5 h6 " +
    "hr i ins kbd li mark ol p pre q s samp small span strong sub summary sup table tbody td tfoot " +
    "th thead tr u ul var"
  ).split(" "),
);

/** Elements removed with what they hold; any other element not allowed is unwrapped (its text stays). */
const DROPPED = new Set(
  (
    "script style iframe frame frameset object embed applet link meta base form input button " +
    "textarea select option optgroup datalist svg math template noscript noembed noframes xmp " +
    "plaintext title head audio video source track picture canvas img image portal dialog"
  ).split(" "),
);

/** The attributes each element keeps; every other attribute is removed. */
const ATTRIBUTES: Record<string, readonly string[]> = {
  "*": ["title", "lang", "dir"],
  td: ["colspan", "rowspan", "align"],
  th: ["colspan", "rowspan", "align"],
  ol: ["start"],
  a: ["href"],
};

/**
 * HTML from a server's Markdown, made safe for the page and its policy: only
 * the elements and attributes above, and links only to http(s) and
 * fragments. A package's server is untrusted: a reader's program can make it
 * say anything.
 */
export function sanitize(html: string): string {
  const template = document.createElement("template");
  template.innerHTML = html;
  for (const el of template.content.querySelectorAll("*")) {
    const name = el.localName;
    if (el.namespaceURI !== HTML || DROPPED.has(name)) el.remove();
    else if (!ALLOWED.has(name)) el.replaceWith(...el.childNodes);
    else {
      const keep = [...(ATTRIBUTES["*"] ?? []), ...(ATTRIBUTES[name] ?? [])];
      for (const attr of [...el.attributes]) {
        const unsafeUrl = attr.name === "href" && !/^(https?:|#)/i.test(attr.value.trim());
        if (!keep.includes(attr.name) || unsafeUrl) el.removeAttribute(attr.name);
      }
      if (name === "a") {
        el.setAttribute("rel", "noopener noreferrer");
        el.setAttribute("target", "_blank");
      }
    }
  }
  return template.innerHTML;
}
