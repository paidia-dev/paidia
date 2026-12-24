/**
 * Theme presets (docs/plan.md D83): a preset reaches the playground through the shadow
 * root, `data-pg-theme` switches it on a page that loads `themes/all.css`, or on a part of one, the
 * chosen line of a list reads in each, a page's own `--pg-*` still wins, and the builder page runs
 * under the strict policy and writes the CSS.
 */
import { expect, type Page, test } from "@playwright/test";
import { hex } from "../packages/core/contrast.ts";
import { PRESETS, presetValues, resolveAll } from "../packages/themes/theme.ts";
import { FULL, openPage } from "./sites.ts";

const rgb = (value: string) => `rgb(${hex(value).join(", ")})`;
const preset = (name: string) => {
  const p = PRESETS.find((x) => x.name === name);
  if (!p) throw new Error(name);
  return presetValues(p);
};
const ground = (name: string, scheme: "light" | "dark" = "light") =>
  rgb(resolveAll(preset(name), scheme)["bg"] as string);
/** In the page, under a preset: the least contrast that a text in `line` has with the grounds below it. */
const contrastOf = (line: Element, [theme, scheme]: readonly [string, string]): number => {
  Object.assign(document.documentElement.dataset, { pgTheme: theme, scheme });
  const context = Object.assign(document.createElement("canvas"), {
    width: 1,
    height: 1,
  }).getContext("2d", { willReadFrequently: true }) as CanvasRenderingContext2D;
  const paint = (colour: string): number => {
    context.fillStyle = colour;
    context.fillRect(0, 0, 1, 1);
    const [r, g, b] = [...context.getImageData(0, 0, 1, 1).data].map((v) => {
      const x = v / 255;
      return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
    }) as [number, number, number];
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const texts = [line, ...line.querySelectorAll("*")].filter((e) =>
    [...e.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.nodeValue?.trim()),
  );
  return Math.min(
    ...texts.map((element) => {
      const grounds: string[] = [];
      for (let at: Element | null = element; at; at = at.parentElement)
        grounds.unshift(getComputedStyle(at).backgroundColor);
      const ground = grounds.map(paint).at(-1) as number;
      const text = paint(getComputedStyle(element).color);
      return (Math.max(ground, text) + 0.05) / (Math.min(ground, text) + 0.05);
    }),
  );
};
const frame = (page: Page, id: string) => page.locator(`#${id} .pg`).first();

test.describe("presets on a playground", () => {
  test.beforeEach(async ({ page }) => {
    await openPage(page, `${FULL}/themes.html`);
    await expect(page.locator("#themed .cm-content")).toContainText("themed");
  });

  for (const name of ["nord"]) {
    for (const scheme of ["light", "dark"] as const) {
      test(`${name} in ${scheme}: ground, text and radius`, async ({ page }) => {
        await page.evaluate(
          ([name, scheme]) => {
            document.documentElement.dataset["pgTheme"] = name;
            document.documentElement.dataset["scheme"] = scheme;
          },
          [name, scheme] as const,
        );
        const all = resolveAll(preset(name), scheme);
        const pg = frame(page, "themed");
        await expect(pg).toHaveCSS("background-color", rgb(all["bg"] as string));
        await expect(pg).toHaveCSS("color", rgb(all["fg"] as string));
        await expect(pg).toHaveCSS("border-top-left-radius", all["radius"] as string);
        // A hue reaches the editor's syntax colours and the items (through the same tokens).
        await expect(page.locator("#themed .pg-run")).toHaveCSS(
          "background-color",
          rgb(all["blue"] as string),
        );
      });
    }
  }

  test("the chosen line of a list reads in every preset, light and dark (WCAG 1.4.3)", async ({
    page,
  }) => {
    const el = page.locator("#themed");
    await el.locator(".cm-content").click();
    await page.keyboard.press("ControlOrMeta+End");
    await page.keyboard.type("\nsh");
    const chosen = el.locator(".cm-tooltip-autocomplete li[aria-selected]");
    // The list opens by itself as the word is typed; Control+Space asks for it where it did not.
    await expect(async () => {
      if ((await chosen.count()) === 0) await page.keyboard.press("Control+Space");
      await expect(chosen).toHaveText("shout", { timeout: 1500 });
    }).toPass();
    const low: string[] = [];
    for (const { name, target } of PRESETS)
      for (const scheme of ["light", "dark"]) {
        const worst = await chosen.evaluate(contrastOf, [name, scheme] as const);
        if (worst < target) low.push(`${name}, ${scheme}: ${worst.toFixed(2)}`);
      }
    expect(low).toEqual([]);
  });

  test("`data-pg-theme` on a part of the page sets that part's preset", async ({ page }) => {
    await expect(frame(page, "inner")).toHaveCSS("background-color", ground("gruvbox"));
    await expect(frame(page, "themed")).toHaveCSS("background-color", ground("nord"));
  });

  test("a page's own --pg-* token beats the preset", async ({ page }) => {
    await page.evaluate(() => {
      document.querySelector<HTMLElement>("#themed")?.style.setProperty("--pg-bg", "rgb(1, 2, 3)");
    });
    await expect(frame(page, "themed")).toHaveCSS("background-color", "rgb(1, 2, 3)");
    // A derived token follows a changed hue: --pg-blue recolours the Run button.
    await page.evaluate(() => {
      document
        .querySelector<HTMLElement>("#themed")
        ?.style.setProperty("--pg-blue", "rgb(9, 8, 7)");
    });
    await expect(page.locator("#themed .pg-run")).toHaveCSS("background-color", "rgb(9, 8, 7)");
  });

  test("one preset's file themes each element of the page, and a part with another preset keeps it", async ({
    page,
  }) => {
    await page.evaluate(() => {
      delete document.documentElement.dataset["pgTheme"];
      const link = document.createElement("link");
      link.rel = "stylesheet";
      link.href = "/element/themes/catppuccin.css";
      document.head.append(link);
    });
    await expect(frame(page, "themed")).toHaveCSS("background-color", ground("catppuccin"));
    const blue = (name: string) => rgb(resolveAll(preset(name), "light")["blue"] as string);
    for (const run of ["#themed .pg-run", "#control .pg-run"])
      await expect(page.locator(run)).toHaveCSS("background-color", blue("catppuccin"));
    await expect(page.locator("#inner .pg-run")).toHaveCSS("background-color", blue("gruvbox"));
  });
});

test.describe("the builder page", () => {
  test("runs under the strict policy and writes the CSS", async ({ page }) => {
    const problems: string[] = [];
    page.on("console", (m) => {
      if (m.type() === "error" || m.type() === "warning") problems.push(m.text());
    });
    page.on("pageerror", (e) => problems.push(e.message));
    await openPage(page, `${FULL}/theme-builder/`);
    await expect(page.locator("html[data-ready]")).toHaveCount(1);

    expect(await page.evaluate(() => document.querySelectorAll("[style]").length)).toBe(0);
    expect(await page.evaluate(() => document.adoptedStyleSheets.length)).toBe(1);

    const css = page.locator("#css");
    await expect(css).toHaveValue(/@layer paidia\.themes/);
    await expect(css).not.toHaveValue(/--pg-[a-z]+\s*:/);
    await expect(page.locator("#report")).toContainText("all reach 4.5:1");

    // Another preset: the preview's ground follows.
    await page.locator("#preset button[data-name=dracula]").click();
    const all = resolveAll(preset("dracula"), "light");
    await expect(page.locator("#preview")).toHaveCSS("background-color", rgb(all["bg"] as string));
    await page.locator("#scheme button[data-name=dark]").click();
    await expect(page.locator("#preview")).toHaveCSS(
      "background-color",
      rgb(resolveAll(preset("dracula"), "dark")["bg"] as string),
    );

    // An edited colour is written, and the text colour is adjusted to the contrast.
    await page.locator('input[aria-label="ground, dark"]').fill("#101820");
    await expect(css).toHaveValue(/--pgt-bg: [^;]*#101820/);
    await expect(page.locator("#preview")).toHaveCSS("background-color", "rgb(16, 24, 32)");

    // A value that is not a font is refused and not written.
    const font = page.locator('input[name="font-mono"]');
    await font.fill("monospace; } body { display: none");
    await expect(font).toHaveAttribute("aria-invalid", "true");
    await expect(page.locator("#errors")).toContainText("not a valid font");
    await expect(css).not.toHaveValue(/display: none/);
    await font.fill('"Fira Code", monospace');
    await expect(css).toHaveValue(/--pgt-font-mono: "Fira Code", monospace;/);

    expect(problems).toEqual([]);
  });
});
