import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { colour, editorGrounds, hex, over, ratio, selectionGrounds } from "./contrast.ts";
import { ALL } from "./tokens-all.ts";
import { FIXED_SHARE, HUES, percent, SELECTION_SHARE, TINT_SHARE } from "./tokens.ts";
import {
  readBy,
  sameCss,
  staticCss,
  withDefaults,
  withHostDefaults,
  withReference,
  withRoles,
} from "./tokens-gen.ts";

const root = join(import.meta.dirname, "..", "..");
const read = (file: string) => readFileSync(join(root, file), "utf8");

describe("tokens", () => {
  test("playground.css holds the generated defaults, and the roles' colours", () => {
    const css = read("packages/view/playground.css");
    expect(sameCss(withDefaults(withRoles(css)), css)).toBe(true);
  });

  test("marks.css and view-wave.css hold the generated defaults of the tokens that load with them", () => {
    const [marks, wave] = [
      read("packages/view/marks.css"),
      read("packages/view/items/view-wave.css"),
    ];
    expect(sameCss(withDefaults(marks, "marks"), marks)).toBe(true);
    expect(sameCss(withDefaults(wave, "wave"), wave)).toBe(true);
  });

  test("docs/styling.md holds the generated table", () => {
    const md = read("docs/styling.md");
    expect(withReference(md)).toBe(md);
  });

  test("every token the stylesheet reads has a default", () => {
    const css = ["playground.css", "marks.css", "items/view-wave.css"]
      .map((file) => read(`packages/view/${file}`))
      .join("");
    const known = new Set(ALL.map((t) => t.name));
    for (const [, name] of css.matchAll(/var\(--pg-([a-z0-9-]+),/g))
      if (!/^(x|red|orange|yellow|green|cyan|blue|purple)$/.test(name as string))
        expect(known.has(name as string), name).toBe(true);
  });

  test("the static view's sheet holds the view's rules for the items of an output, and its tokens (D230)", () => {
    const css = read("packages/element/static.css");
    expect(sameCss(staticCss(css, root), css)).toBe(true);
    // Only what a copy draws: no class of a control, a frame or a link.
    expect(css).toMatch(/\.pg-ansi-bold \{/);
    expect(css).not.toMatch(/pg-(linkable|button|table-sort|item-frame)/);
  });

  test("the editor's and the static view's sheets hold the defaults of what they read, and the roles' colours", () => {
    for (const file of ["packages/core/editor.css", "packages/element/static.css"]) {
      const css = read(file);
      expect(sameCss(withHostDefaults(withRoles(css)), css), file).toBe(true);
    }
    for (const file of [
      "packages/core/editor/plain.css",
      "packages/core/editor/markers.css",
      "packages/core/editor/stepper.css",
    ]) {
      const css = read(file);
      expect(sameCss(withHostDefaults(css), css), file).toBe(true);
    }
  });

  test("the fixed code's ground is the share the contrast test counts, in each sheet that draws it", () => {
    const share = `currentColor ${percent(FIXED_SHARE)}%, transparent`;
    for (const file of [
      "packages/core/editor.css",
      "packages/view/playground.css",
      "packages/element/static.css",
    ])
      expect(read(file), file).toContain(share);
  });

  test("a sheet's defaults are the tokens its rules read and what their defaults read", () => {
    const names = (css: string) => readBy(css).map((t) => t.name);
    // `focus` mixes the accent, which is blue by default; a comment reads nothing.
    expect(
      names("/* var(--pg-x) */ a { outline-color: var(--pg-focus, var(--pgd-focus)); }"),
    ).toEqual(["blue", "accent", "focus"]);
    expect(() => readBy("a { color: var(--pg-colour); }")).toThrow(/--pg-colour is no token/);
  });
});

/** WCAG contrast of the default text colours on the default editor ground (docs/plan.md D76). */
describe("contrast", () => {
  /** A white page with near-black text and a dark one with near-white text; a cream and a blue-black page too. */
  const pages = [
    { name: "white", bg: "#ffffff", fg: "#111111", dark: false },
    { name: "cream", bg: "#faf6ee", fg: "#222222", dark: false },
    { name: "dark", bg: "#121212", fg: "#eeeeee", dark: true },
    { name: "blue-black", bg: "#0d1117", fg: "#e6edf3", dark: true },
  ];
  /** Text on the editor ground: syntax, muted text (placeholder, status, language), line numbers, statuses, hues, ANSI. */
  const TEXT =
    /^(muted|gutter|error|warning|ok|info|accent|token-(?!variable|punctuation).*|ansi-\d+|red|orange|yellow|green|cyan|blue|purple)$/;
  /** What lies on a tint too: the editor's text, and an output's that is linked or marked. */
  const TINTED = /^(muted|gutter|error|warning|ok|info|accent|token-.*)$/;

  for (const page of pages) {
    test(`default text colours reach 4.5:1 on a ${page.name} page`, () => {
      const fg = hex(page.fg);
      const hues = HUES.map((t) => hex((page.dark ? t.dark : t.light) as string));
      const grounds = editorGrounds(hex(page.bg), fg, hues);
      const accent = hues[5] as (typeof hues)[number];
      const low: string[] = [];
      let seen = 0;
      for (const t of ALL) {
        if (!TEXT.test(t.name)) continue;
        const value = page.dark && t.dark ? t.dark : t.light;
        for (const [n, on] of (TINTED.test(t.name) ? grounds : grounds.slice(0, 1)).entries()) {
          const c = colour(value, fg, on);
          if (!c) continue;
          seen++;
          const r = ratio(c, on);
          if (r < 4.5) low.push(`${t.name} on ground ${n}: ${r.toFixed(2)}`);
        }
      }
      expect(seen).toBeGreaterThan(200);
      expect(low).toEqual([]);
      // Selected text is black or white (`selection-fg`).
      const canvasText = hex(page.dark ? "#ffffff" : "#000000");
      for (const on of selectionGrounds(hex(page.bg), fg, accent, hues))
        expect(ratio(canvasText, on)).toBeGreaterThanOrEqual(4.5);
      // The chosen line of a list lies on a tooltip's ground.
      const surface = ALL.find((t) => t.name === "surface");
      const floats = hex((page.dark ? surface?.dark : surface?.light) as string);
      expect(ratio(canvasText, over(accent, floats, SELECTION_SHARE))).toBeGreaterThanOrEqual(4.5);
      // The focus ring lies between the accent and the text's colour, which both reach 3:1 (WCAG 1.4.11).
      for (const end of [accent, fg])
        for (const on of [hex(page.bg), ...grounds])
          expect(ratio(end, on)).toBeGreaterThanOrEqual(3);
    });
  }

  test("every tint under coloured text is one of the grounds the colours are held on", () => {
    const share = (name: string) =>
      Number(/ (\d+)%, transparent\)$/.exec(ALL.find((t) => t.name === name)?.light ?? "")?.[1]);
    expect(share("active-line")).toBe(5);
    const tints = ["mark", "pointed", "linked", "checked", "ins", "del"];
    for (const name of [...tints, ...ALL.map((t) => t.name).filter((n) => /^band-/.test(n))])
      expect(share(name), name).toBeLessThanOrEqual(percent(TINT_SHARE));
    expect(share("selection")).toBe(percent(SELECTION_SHARE));
    expect(ALL.find((t) => t.name === "selection-fg")?.light).toBe("CanvasText");
    expect(ALL.find((t) => t.name === "focus")?.light).toMatch(
      /--pg-accent.* 60%, currentColor\)$/,
    );
  });

  test("the Run button's text reads on the accent", () => {
    const accent = ALL.find((t) => t.name === "accent");
    const fg = ALL.find((t) => t.name === "accent-fg");
    for (const dark of [false, true]) {
      const a = hex((dark ? accent?.dark : accent?.light) as string);
      const f = hex((dark ? fg?.dark : fg?.light) as string);
      expect(ratio(a, f)).toBeGreaterThanOrEqual(4.5);
    }
  });
});
