import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { colour, editorGrounds, hex, over, ratio, selectionGrounds } from "../core/contrast.ts";
import { sameCss } from "../core/tokens-gen.ts";
import { HUES, SELECTION_SHARE } from "../core/tokens.ts";
import { ALL } from "../core/tokens-all.ts";
import { files } from "./generate.ts";
import {
  customValues,
  PRESETS,
  presetFile,
  presetValues,
  refused,
  resolveAll,
  THEMED,
} from "./theme.ts";
import { isColour, isFont, isLength, isNumber, refusal } from "./values.ts";

/** Text on the editor ground (as in `core/tokens.test.ts`). */
const TEXT =
  /^(muted|gutter|error|warning|ok|info|accent|token-(?!variable|punctuation).*|ansi-\d+|red|orange|yellow|green|cyan|blue|purple)$/;
const TINTED = /^(muted|gutter|error|warning|ok|info|accent|token-.*)$/;

describe("presets", () => {
  test("there are twelve presets", () => {
    expect(PRESETS.map((p) => p.name)).toEqual([
      "native",
      "paper",
      "ink",
      "contrast",
      "mono",
      "solarized",
      "nord",
      "dracula",
      "gruvbox",
      "catppuccin",
      "tokyo-night",
      "one",
    ]);
  });

  test("the generated files are the committed ones", () => {
    for (const [name, css] of Object.entries(files()))
      expect(sameCss(readFileSync(join(import.meta.dirname, "css", name), "utf8"), css), name).toBe(
        true,
      );
  });

  test("a sheet opens with the notice of each palette it holds", () => {
    const sheets = files();
    const own = ["native", "paper", "ink", "contrast", "mono"];
    for (const { name, credits } of PRESETS) {
      expect(credits === undefined, name).toBe(own.includes(name));
      const sheet = sheets[`${name}.css`] as string;
      expect(sheet.includes("Permission is hereby granted"), name).toBe(credits !== undefined);
      for (const credit of credits ?? [])
        for (const css of [sheet, sheets["all.css"] as string])
          expect(css.slice(0, css.indexOf("*/"))).toContain(` * ${credit}\n`);
    }
  });

  for (const preset of PRESETS) {
    describe(preset.name, () => {
      const values = presetValues(preset);

      test("sets every themed token, and no --pg-* property", () => {
        expect(Object.keys(values).sort()).toEqual([...THEMED].sort());
        const css = presetFile(preset);
        for (const name of THEMED) expect(css, name).toContain(`--pgt-${name}:`);
        expect(css).not.toMatch(/--pg-[a-z]+\s*:/);
        expect(css).toContain("@layer paidia.themes");
      });

      test("every value is a colour, length, number or font", () => {
        expect(refused(values)).toEqual([]);
      });

      for (const scheme of ["light", "dark"] as const) {
        test(`the status indicator's tokens follow the preset, and its marks reach 3:1, in ${scheme}`, () => {
          const all = resolveAll(values, scheme);
          for (const name of [
            "indicator-size",
            "indicator-width",
            "indicator-color",
            "indicator-track",
            "indicator-error",
            "indicator-duration",
          ])
            expect(all[name], name).toBeTruthy();
          // The arc is the accent and the cross the error colour: the preset's own hues.
          expect(all["indicator-color"]).toBe(all["accent"]);
          expect(all["indicator-error"]).toBe(all["error"]);
          const page =
            preset.light && preset.dark
              ? { bg: all["bg"] as string, fg: all["fg"] as string }
              : scheme === "light"
                ? { bg: "#ffffff", fg: "#111111" }
                : { bg: "#121212", fg: "#eeeeee" };
          const fg = hex(page.fg);
          const [ground] = editorGrounds(hex(page.bg), fg, []);
          const toolbar = hex(page.bg);
          for (const name of ["indicator-color", "indicator-error"])
            for (const g of [ground, toolbar]) {
              const c = colour(all[name] as string, fg, g);
              expect(c ? ratio(c, g) : 0, name).toBeGreaterThanOrEqual(3);
            }
        });

        test(`every token has a value, and text reaches its contrast, in ${scheme}`, () => {
          const all = resolveAll(values, scheme);
          for (const t of ALL) expect(all[t.name], t.name).toBeTruthy();
          // `native` follows the page: the same four pages as the default look's test.
          const pages =
            preset.light && preset.dark
              ? [{ bg: all["bg"] as string, fg: all["fg"] as string }]
              : scheme === "light"
                ? [{ bg: "#ffffff", fg: "#111111" }]
                : [{ bg: "#121212", fg: "#eeeeee" }];
          for (const page of pages) {
            const fg = hex(page.fg);
            const hues = HUES.map((t) => hex(all[t.name] as string));
            const grounds = editorGrounds(hex(page.bg), fg, hues);
            const low: string[] = [];
            let seen = 0;
            for (const t of ALL) {
              if (!TEXT.test(t.name)) continue;
              for (const g of TINTED.test(t.name) ? grounds : [grounds[0]]) {
                const c = colour(all[t.name] as string, fg, g);
                if (!c) continue;
                seen++;
                const r = ratio(c, g);
                if (r < preset.target) low.push(`${t.name}: ${r.toFixed(2)}`);
              }
            }
            expect(seen).toBeGreaterThan(200);
            expect(low).toEqual([]);
            // Selected text, in its own colour: `native`'s is the page's black or white.
            const selected = all["selection-fg"] as string;
            const own = hex(
              selected !== "CanvasText" ? selected : scheme === "light" ? "#000000" : "#ffffff",
            );
            for (const g of selectionGrounds(hex(page.bg), fg, hex(all["accent"] as string), hues))
              expect(ratio(own, g)).toBeGreaterThanOrEqual(preset.target);
            // The chosen line of a list, on a tooltip's ground.
            const chosen = over(
              hex(all["accent"] as string),
              hex(all["surface"] as string),
              SELECTION_SHARE,
            );
            expect(ratio(own, chosen)).toBeGreaterThanOrEqual(preset.target);
            // What tells a state or a place reaches 3:1 (WCAG 1.4.11): the focus ring lies between
            // the accent and the text's colour, a field's border is the muted text's.
            for (const name of ["accent", "fg", "muted", "green", "red"])
              for (const g of [hex(page.bg), ...grounds]) {
                const c = colour(name === "fg" ? page.fg : (all[name] as string), fg, g);
                expect(c ? ratio(c, g) : 0, name).toBeGreaterThanOrEqual(3);
              }
            // The frame's own text and the tooltip's.
            expect(ratio(fg, over(fg, hex(page.bg), 0.06))).toBeGreaterThanOrEqual(preset.target);
            // The number of a note on a line, and a link in its text.
            expect(
              ratio(hex(all["accent"] as string), hex(all["surface"] as string)),
            ).toBeGreaterThanOrEqual(preset.target);
            // Run's text on the accent.
            expect(
              ratio(hex(all["accent"] as string), hex(all["accent-fg"] as string)),
            ).toBeGreaterThanOrEqual(preset.target === 7 ? 4.5 : 4.5);
          }
        });
      }
    });
  }

  test("a derived token follows the theme's hue, so a page's --pg-blue still recolours it", () => {
    const css = presetFile(PRESETS[6] as (typeof PRESETS)[number]);
    expect(css).toContain("--pgt-blue:");
    expect(css).not.toContain("--pgt-accent:");
    expect(css).not.toContain("--pgt-token-function:");
  });

  test("all.css scopes each preset to its attribute", () => {
    const all = files()["all.css"] as string;
    for (const p of PRESETS) expect(all).toContain(`  [data-pg-theme="${p.name}"] {`);
    expect(all).not.toMatch(/--pg-[a-z]+\s*:/);
  });
});

describe("values", () => {
  test("colours", () => {
    for (const v of [
      "#fff",
      "#1e2127",
      "#1e2127cc",
      "rebeccapurple",
      "transparent",
      "currentColor",
      "rgb(10 20 30 / 50%)",
      "oklch(0.7 0.1 250)",
      "color-mix(in oklab, currentColor 70%, transparent)",
      "light-dark(#fff, #000)",
    ])
      expect(isColour(v), v).toBe(true);
    for (const v of [
      "red; } body { display: none",
      "url(https://example.test/x)",
      "var(--pg-red)",
      "expression(alert(1))",
      "red /* x */",
      "red\nblue",
      "#12",
      "inherit",
      "rgb()",
      "rgb(1 2 3",
      "@import 'x'",
      '"red"',
      "red!important",
      "\\72ed",
    ])
      expect(isColour(v), v).toBe(false);
  });

  test("lengths, numbers and fonts", () => {
    for (const v of ["0", "8px", "0.5rem", "-2px", ".75em", "50%"])
      expect(isLength(v), v).toBe(true);
    for (const v of ["8", "calc(1px + 2px)", "8px 4px", "1e3px", "var(--x)", "8px;"])
      expect(isLength(v), v).toBe(false);
    for (const v of ["1.5", "2", ".5"]) expect(isNumber(v), v).toBe(true);
    for (const v of ["1.5x", "1,5", "NaN"]) expect(isNumber(v), v).toBe(false);
    for (const v of [
      'ui-monospace, "SF Mono", Menlo, monospace',
      "'Berkeley Mono', monospace",
      "system-ui",
      "inherit",
    ])
      expect(isFont(v), v).toBe(true);
    for (const v of [
      "monospace; } a { b: c",
      "x, url(https://example.test)",
      '"unterminated',
      'a"b',
      "var(--f)",
      "monospace, {",
      '"a\\"b"',
      "",
    ])
      expect(isFont(v), v).toBe(false);
  });

  test("a token takes its own kind of value", () => {
    expect(refusal("red", "#a00")).toBeUndefined();
    expect(refusal("red", "8px")).toMatch(/not a valid colour/);
    expect(refusal("radius", "4px")).toBeUndefined();
    expect(refusal("radius", "red")).toMatch(/not a valid length/);
    expect(refusal("line-height", "1.4")).toBeUndefined();
    expect(refusal("font-mono", '"Fira Code", monospace')).toBeUndefined();
    expect(refusal("editor-border", "1px solid red")).toMatch(/not set by a theme/);
    expect(refusal("editor-gutters", "none")).toMatch(/not set by a theme/);
  });

  test("a custom theme starts from a preset and refuses a bad value", () => {
    const v = customValues("nord", { red: "#aa0000", radius: "0" });
    expect(v["red"]?.light).toBe("#aa0000");
    expect(v["blue"]).toEqual(presetValues(PRESETS[6] as (typeof PRESETS)[number])["blue"]);
    expect(() => customValues("nord", { red: "red; }" })).toThrow(/not a valid colour/);
    expect(() => customValues("nord", { nope: "red" })).toThrow(/no token/);
    expect(() => customValues("nope", {})).toThrow(/no preset/);
  });
});
