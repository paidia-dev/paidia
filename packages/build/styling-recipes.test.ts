import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * The recipes of `docs/styling.md` name what exists (docs/plan.md D102): each `::part()` is a part
 * of an element and each `--pg-*` token a CSS property in the Custom Elements Manifest, and each
 * `.pg-*` class of a sheet of one's own is a class of the default sheets (`.cm-*` are
 * CodeMirror's). The two that a browser test shows are files under `tests/pages/`, since a browser
 * check reads no file of `docs/`: each is the text of the page.
 */
const root = join(import.meta.dirname, "../..");
const page = readFileSync(join(root, "docs/styling.md"), "utf8");
const manifest = JSON.parse(
  readFileSync(join(root, "packages/element/custom-elements.json"), "utf8"),
) as {
  modules: {
    declarations: { cssParts: { name: string }[]; cssProperties: { name: string }[] }[];
  }[];
};
const declarations = manifest.modules.flatMap((m) => m.declarations);
const parts = new Set(declarations.flatMap((d) => d.cssParts.map((p) => p.name)));
const tokens = new Set(declarations.flatMap((d) => d.cssProperties.map((p) => p.name)));
const sheets = readdirSync(join(root, "packages/view"))
  .filter((f) => f.endsWith(".css"))
  .map((f) => readFileSync(join(root, "packages/view", f), "utf8"))
  .join("\n");
const blocks = [...page.matchAll(/```(css|js|html)\n([\s\S]*?)```/g)].map((m) => ({
  lang: m[1] as string,
  code: m[2] as string,
}));

describe("docs/styling.md's recipes", () => {
  it("style parts and tokens the elements have", () => {
    const named = (re: RegExp) => [...new Set(blocks.flatMap((b) => [...b.code.matchAll(re)]))];
    const partNames = named(/::part\(([\w-]+)\)/g).map((m) => m[1] as string);
    const tokenNames = named(/(--pg-[\w-]+)\s*:/g).map((m) => m[1] as string);
    expect(partNames.length).toBeGreaterThan(10);
    expect(partNames.filter((p) => !parts.has(p))).toEqual([]);
    expect(tokenNames.filter((t) => !tokens.has(t))).toEqual([]);
  });

  it.each([
    ["Tokens", "tokens.css"],
    ["Fit the toolbar to a site", "recipe.css"],
  ])("under %s is the sheet that the browser tests use", (heading, file) => {
    const section = page.split(/^#+ /m).find((part) => part.startsWith(`${heading}\n`));
    const [, code] = /```css\n([\s\S]*?)```/.exec(section ?? "") ?? [];
    const sheet = readFileSync(join(root, "tests/pages", file), "utf8");
    expect(sheet.replace(/^.*\n/, "")).toBe(code);
  });

  it("restyle classes the default sheets have", () => {
    const classes = new Set(
      blocks
        .filter((b) => b.lang === "js")
        .flatMap((b) => [...b.code.matchAll(/\.(pg(?:-[\w-]+)?)\b/g)].map((m) => m[1] as string)),
    );
    expect(classes.size).toBeGreaterThan(5);
    const missing = [...classes].filter((c) => !new RegExp(`\\.${c}(?![\\w-])`).test(sheets));
    expect(missing).toEqual([]);
  });
});
