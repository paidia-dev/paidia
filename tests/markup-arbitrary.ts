/**
 * Markup a server could send, for property tests of the HTML sink (`toNodes`, docs/plan.md D111,
 * D122): nested tags of every kind the parser treats apart, attributes and awkward text.
 */
import * as fc from "fast-check";

export const markup: fc.Arbitrary<string> = (() => {
  const tags = fc.constantFrom(
    ..."a b bdi p div span pre listing li ul ol dl dd dt h1 h2 table caption colgroup col tbody tr td th".split(
      " ",
    ),
    ..."section address custom-tag font nobr ruby rt marquee template select option form".split(
      " ",
    ),
    ..."textarea xmp noscript style script iframe object button img image svg math mi foreignobject".split(
      " ",
    ),
    ..."desc title body html head frameset details summary blockquote br hr".split(" "),
  );
  const attribute = fc.tuple(
    fc.constantFrom(
      ..."href title onclick style src srcdoc is xmlns lang colspan start target".split(" "),
    ),
    fc.constantFrom(
      "https://example.org/",
      "javascript:x()",
      " JaVaScRiPt:x()",
      "#f",
      "x.html",
      'a"b',
      "</noscript><img src=x onerror=x()>",
      "a&#13;b",
      "",
    ),
  );
  const text = fc.constantFrom(
    "x",
    " ",
    "\n",
    "\n\n",
    "<",
    ">",
    "&",
    "&lt;",
    '"',
    "</p>",
    "<!--",
    "-->",
    "<![CDATA[x]]>",
    "</",
    "\u00a0",
    "&#13;",
    "a\r\nb",
    "\u202e",
  );
  const { node } = fc.letrec<{ node: string; element: string }>((tie) => ({
    node: fc.oneof({ depthSize: "small" }, text, tie("element")),
    element: fc
      .record({
        tag: tags,
        attributes: fc.array(attribute, { maxLength: 2 }),
        children: fc.array(tie("node"), { maxLength: 4 }),
        close: fc.boolean(),
      })
      .map(
        ({ tag, attributes, children, close }) =>
          `<${tag}${attributes.map(([n, v]) => ` ${n}="${v}"`).join("")}>${children.join("")}${close ? `</${tag}>` : ""}`,
      ),
  }));
  return fc.array(node, { maxLength: 5 }).map((parts) => parts.join(""));
})();
