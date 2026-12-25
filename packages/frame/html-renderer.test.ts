import { describe, expect, it } from "vitest";
import { HTML_RENDERER } from "./html-renderer.ts";

/** What it draws is measured in browsers: `tests/drawn-page.spec.ts`, `tests/sandbox-renderer.spec.ts`. */
describe("the built-in renderer of text/html (D13, D202)", () => {
  it("takes out what may act before a node of the page is in the document", () => {
    const parsed = HTML_RENDERER.indexOf("new DOMParser()");
    const taken = HTML_RENDERER.indexOf('"link, meta, base, script"');
    const drawn = HTML_RENDERER.indexOf("const copy = ");
    expect(parsed).toBeGreaterThan(-1);
    expect(taken).toBeGreaterThan(parsed);
    expect(drawn).toBeGreaterThan(taken);
    const unlinked = HTML_RENDERER.indexOf("  unlink(page);");
    expect(unlinked).toBeGreaterThan(taken);
    expect(drawn).toBeGreaterThan(unlinked);
    expect(HTML_RENDERER).not.toMatch(/innerHTML|outerHTML|insertAdjacentHTML|document\.write/);
  });

  it("reaches a document or a node of the page only through members taken before it is drawn", () => {
    // A named element would hide `document.body` and `form.attributes`; none is read by its name.
    const after = HTML_RENDERER.slice(HTML_RENDERER.indexOf("const release"));
    expect(after).not.toMatch(/\bdocument\.(?!addEventListener|createElement|documentElement)\w/);
    expect(after).not.toMatch(
      /\w\.(attributes|childNodes|nodeName|nodeType|isEqualNode|querySelectorAll?)\b/,
    );
  });
});
