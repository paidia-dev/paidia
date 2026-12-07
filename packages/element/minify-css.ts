/**
 * A build plugin that shrinks the style sheets the elements embed as text (`import css from
 * "./x.css?raw"`, docs/plan.md D130): comments go, and so does each run of white space that
 * does not matter, but for the two markers of the block `unstyled` keeps. A string (`" "`) and a `url(...)` stay as they are. The sheets that are
 * files (`playground.css`, `static.css`, `marks.css` in the built directory) are copied
 * unchanged. The rules and their order are the source's.
 */
import type { Plugin } from "vite";

/** Characters whose white space on either side carries no meaning in a sheet. */
const TIGHT = new Set(["{", "}", ";", ",", ">"]);

/** `css` without its comments and its unneeded white space. */
export function minifyCss(css: string): string {
  let out = "";
  let space = false;
  let i = 0;
  const put = (text: string) => {
    if (space && out !== "" && !TIGHT.has(out.at(-1) as string) && !TIGHT.has(text[0] as string))
      out += " ";
    space = false;
    out += text;
  };
  while (i < css.length) {
    const c = css[i] as string;
    if (c === "/" && css[i + 1] === "*") {
      const end = css.indexOf("*/", i + 2);
      const stop = end < 0 ? css.length : end + 2;
      // The markers of the block `unstyled` keeps (`element/common.ts`) are read from the text.
      if (/^\/\* required:(?:begin|end) \*\/$/.test(css.slice(i, stop))) put(css.slice(i, stop));
      else space = true;
      i = stop;
    } else if (c === '"' || c === "'") {
      let j = i + 1;
      while (j < css.length && css[j] !== c) j += css[j] === "\\" ? 2 : 1;
      put(css.slice(i, j + 1));
      i = j + 1;
    } else if (css.startsWith("url(", i)) {
      const end = css.indexOf(")", i);
      put(css.slice(i, end < 0 ? css.length : end + 1));
      i = end < 0 ? css.length : end + 1;
    } else if (/\s/.test(c)) {
      space = true;
      i++;
    } else {
      put(c);
      i++;
    }
  }
  // The last declaration of a block needs no `;`.
  return out.replaceAll(";}", "}");
}

export const minifyRawCss: Plugin = {
  name: "paidia-minify-raw-css",
  transform(code, id) {
    if (!/\.css\?raw$/.test(id)) return null;
    const match = /^export default ("(?:[^"\\]|\\.)*");?\s*$/s.exec(code);
    if (!match) return null;
    return {
      code: `export default ${JSON.stringify(minifyCss(JSON.parse(match[1] as string) as string))};`,
      map: null,
    };
  },
};
