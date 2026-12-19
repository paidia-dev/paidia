import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { colour, hex, over, ratio } from "./contrast.ts";
import { ALL } from "./tokens-all.ts";
import { CHECKED_SHARE, LINKED_SHARE } from "./tokens.ts";
import {
  readBy,
  sameCss,
  withDefaults,
  withHostDefaults,
  withReference,
  withRoles,
} from "./tokens-gen.ts";

const root = join(import.meta.dirname, "..", "..");
const read = (file: string) => readFileSync(join(root, file), "utf8");

describe("tokens", () => {
  test("playground.css holds the generated defaults", () => {
    const css = read("packages/view/playground.css");
    expect(sameCss(withDefaults(css), css)).toBe(true);
  });

  test("marks.css holds the generated defaults of the tokens that load with it", () => {
    const css = read("packages/view/marks.css");
    expect(sameCss(withDefaults(css, true), css)).toBe(true);
  });

  test("docs/styling.md holds the generated table", () => {
    const md = read("docs/styling.md");
    expect(withReference(md)).toBe(md);
  });

  test("every token the stylesheet reads has a default", () => {
    const css = read("packages/view/playground.css") + read("packages/view/marks.css");
    const known = new Set(ALL.map((t) => t.name));
    for (const [, name] of css.matchAll(/var\(--pg-([a-z0-9-]+),/g))
      if (!/^(x|red|orange|yellow|green|cyan|blue|purple)$/.test(name as string))
        expect(known.has(name as string), name).toBe(true);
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
  /**
   * What the editor also draws on the current line's tint, on the checked code's (D95) and on the
   * linked code's (D90); on a line with checked code the current line's tint gives way
   * (`stepper.css`), so they never stack.
   */
  const EDITOR = /^(muted|gutter|token-.*)$/;

  for (const page of pages) {
    test(`default text colours reach 4.5:1 on a ${page.name} page`, () => {
      const fg = hex(page.fg);
      const ground = over(fg, hex(page.bg), 0.04);
      const line = over(fg, ground, 0.05);
      const green = ALL.find((t) => t.name === "green");
      const tint = hex((page.dark ? green?.dark : green?.light) as string);
      const checked = over(tint, ground, CHECKED_SHARE);
      const yellow = ALL.find((t) => t.name === "yellow");
      const linked = over(
        hex((page.dark ? yellow?.dark : yellow?.light) as string),
        ground,
        LINKED_SHARE,
      );
      const low: string[] = [];
      let seen = 0;
      for (const t of ALL) {
        if (!TEXT.test(t.name)) continue;
        const value = page.dark && t.dark ? t.dark : t.light;
        const grounds = EDITOR.test(t.name)
          ? ([
              [ground, "ground"],
              [line, "current line"],
              [checked, "checked code"],
              [linked, "linked code"],
            ] as const)
          : ([[ground, "ground"]] as const);
        for (const [on, label] of grounds) {
          const c = colour(value, fg, on);
          if (!c) continue;
          seen++;
          const r = ratio(c, on);
          if (r < 4.5) low.push(`${t.name} on the ${label}: ${r.toFixed(2)}`);
        }
      }
      expect(seen).toBeGreaterThan(30);
      expect(low).toEqual([]);
    });
  }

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
