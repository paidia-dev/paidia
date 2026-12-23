/**
 * The elements in other languages (docs/plan.md D81): the page's `lang`, an
 * ancestor's, a catalogue fetched from the built directory (German) and a
 * pseudo right-to-left one, a page that switches language, and an element's own
 * `messages`; a site's own words over a shipped catalogue (D204); whether every
 * toolbar fits in the pseudo-locales and in every shipped catalogue. Under the strict policy: a catalogue is read as data, so
 * nothing breaks it.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { FULL, openPage, serveFile, servePage } from "./sites.ts";

test("English by default, German from an ancestor's lang, fetched from the directory", async ({
  page,
}) => {
  const violations: string[] = [];
  page.on("console", (m) => {
    if (/Content.Security.Policy|Refused to/i.test(m.text())) violations.push(m.text());
  });
  const asked: string[] = [];
  page.on("request", (r) => asked.push(new URL(r.url()).pathname));
  await page.goto(`${FULL}/i18n.html`);

  await expect(page.locator("#page .pg-run")).toHaveText(/^Run \(\d+ [kK]?B\)$/);
  await expect(page.locator("#page .pg-reset")).toHaveAccessibleName("Reset");

  await expect(page.locator("#de .pg-run")).toHaveText(/^Ausführen \(\d+\s[kK]?B\)$/);
  await expect(page.locator("#de .pg-reset")).toHaveAccessibleName("Zurücksetzen");
  // The language's own name is not translated.
  await expect(page.locator("#de .pg-language")).toHaveText("Echo");
  expect(asked).toContain("/messages/de.js");
  expect(asked).not.toContain("/messages/qaa.js");
  expect(violations, violations.join("\n")).toEqual([]);

  // The result of a run speaks German too.
  await page.locator("#de .pg-run").click();
  await expect(page.locator("#de .pg-run")).toHaveText("Ausführen");
  await expect(page.locator("#de .pg-output")).toContainText('hello, echo "de"');
});

test("the element's own lang wins, a switch of <html lang> re-renders, and messages override one element", async ({
  page,
}) => {
  await page.goto(`${FULL}/i18n.html`);
  await test.step("the element's own lang wins; no catalogue is English", async () => {
    await expect(page.locator("#own .pg-run")).toHaveText(/^Run \(\d+ [kK]?B\)$/);
    await page.locator("#own").evaluate((el) => el.setAttribute("lang", "de"));
    await expect(page.locator("#own .pg-run")).toHaveText(/^Ausführen \(/);
    await page.locator("#own").evaluate((el) => el.removeAttribute("lang"));
    await expect(page.locator("#own .pg-run")).toHaveText(/^Run \(/);
  });
  await test.step("a page that switches <html lang> re-renders its playgrounds", async () => {
    await expect(page.locator("#page .pg-reset")).toHaveAccessibleName("Reset");
    await page.evaluate(() => document.documentElement.setAttribute("lang", "de"));
    await expect(page.locator("#page .pg-reset")).toHaveAccessibleName("Zurücksetzen");
    await page.evaluate(() => document.documentElement.setAttribute("lang", "en"));
    await expect(page.locator("#page .pg-reset")).toHaveAccessibleName("Reset");
  });
  await test.step("an element's messages override texts for itself", async () => {
    await page.locator("#page").evaluate((el) => {
      (el as unknown as { messages: unknown }).messages = { reset: "Start over", stop: 7 };
    });
    await expect(page.locator("#page .pg-reset")).toHaveAccessibleName("Start over");
    // Another element is not touched, and a value that is no text is dropped.
    await expect(page.locator("#own .pg-reset")).toHaveAccessibleName("Reset");
    expect(
      await page
        .locator("#page")
        .evaluate((el) => (el as unknown as { messages: unknown }).messages),
    ).toEqual({ reset: "Start over" });
    await page.locator("#page").evaluate((el) => {
      (el as unknown as { messages: unknown }).messages = null;
    });
    await expect(page.locator("#page .pg-reset")).toHaveAccessibleName("Reset");
  });
});

test("never the browser's language", async ({ browser }) => {
  const context = await browser.newContext({ locale: "de-DE" });
  const page = await context.newPage();
  await page.goto(`${FULL}/i18n.html`);
  await expect(page.locator("#page .pg-reset")).toHaveAccessibleName("Reset");
  await context.close();
});

test("right to left: the chrome follows dir, the code stays left to right", async ({ page }) => {
  await page.goto(`${FULL}/i18n.html`);
  const ar = page.locator("#ar");
  // The pseudo catalogue writes the English texts in Arabic letters.
  await expect(ar.locator(".pg-reset")).toHaveAccessibleName(/^\p{Script=Arabic}+$/u);
  const direction = (selector: string) =>
    ar
      .locator(selector)
      .first()
      .evaluate((el) => getComputedStyle(el).direction);
  expect(await direction(".pg-toolbar")).toBe("rtl");
  await expect(ar.locator(".cm-content")).toBeVisible();
  expect(await direction(".pg-editor")).toBe("ltr");
  // The toolbar is mirrored: the first item (the language) is at the right of the last (Reset).
  const language = await ar.locator(".pg-language").boundingBox();
  const reset = await ar.locator(".pg-reset").boundingBox();
  expect(language && reset && language.x > reset.x).toBe(true);
  // The same toolbar in a left-to-right page is the other way round.
  const english = page.locator("#page");
  const l = await english.locator(".pg-language").boundingBox();
  const r = await english.locator(".pg-reset").boundingBox();
  expect(l && r && l.x < r.x).toBe(true);
});

test("a screen reader hears the status in the page's language", async ({ page }) => {
  await page.goto(`${FULL}/i18n.html`);
  await page.locator("#de .pg-run").click();
  await expect(page.locator("#de [role=status]").first()).toHaveText("Fertig.");
  await page.locator("#page .pg-run").click();
  await expect(page.locator("#page [role=status]").first()).toHaveText("Finished.");
});

test("the texts' own language: lang and dir only where it differs from the page's", async ({
  page,
}) => {
  await page.goto(`${FULL}/i18n.html`);
  const attrs = (id: string) =>
    page
      .locator(`#${id} .pg`)
      .first()
      .evaluate((el) => [el.getAttribute("lang"), el.getAttribute("dir")]);
  // The page's language and the texts' are one: nothing is added.
  await expect(page.locator("#de .pg-run")).toHaveText(/^Ausführen/);
  expect(await attrs("de")).toEqual([null, null]);
  expect(await attrs("page")).toEqual([null, null]);
  expect(await attrs("ar")).toEqual([null, null]);
  // A language with no catalogue (`qaa`, reserved for local use): the texts are English, and say so.
  await expect(page.locator("#own .pg-run")).toHaveText(/^Run/);
  expect(await attrs("own")).toEqual(["en", "ltr"]);
});

test("a site's own words lie over the shipped catalogue, in a region of their language too", {
  tag: "@cross-browser",
}, async ({ page }) => {
  const asked: string[] = [];
  page.on("request", (r) => asked.push(new URL(r.url()).pathname));
  await serveFile(
    page,
    `${FULL}/own-labels.js`,
    "text/javascript",
    'import { configure } from "/element/define.js";\nconfigure({ messages: { de: { run: "Los" } } });\n',
  );
  await servePage(
    page,
    `${FULL}/own-labels.html`,
    '<!doctype html><html lang="de-AT"><head><meta charset="utf-8"><title>Own labels</title><script type="module" src="/own-labels.js"></script></head><body><main><paidia-playground id="own" toolbar="run reset" language="echo" base="/">echo "hi"</paidia-playground></main></body></html>',
  );
  await openPage(page, `${FULL}/own-labels.html`);
  const own = page.locator("#own");
  await expect(own.locator(".pg-reset")).toHaveAccessibleName("Zurücksetzen");
  await expect(own.locator(".pg-run")).toHaveText(/^Los \(/);
  // The word of the directory's `--messages`, in the one file the page fetches.
  await expect(own.getByRole("tablist", { name: "Ergebnisse", exact: true })).toBeVisible();
  expect(asked.filter((path) => path.startsWith("/messages/"))).toEqual(["/messages/de-AT.js"]);
});

/** Whether any text in a toolbar is cut off, or sticks out of it or the page. */
const overflowing = (root: Element): string[] => {
  const bad: string[] = [];
  const toolbar = root.shadowRoot?.querySelector(".pg-toolbar");
  const status = root.shadowRoot?.querySelector(".pg-status");
  const box = root.shadowRoot?.querySelector(".pg") ?? root;
  const frame = box.getBoundingClientRect();
  for (const container of [toolbar, status]) {
    if (!container) continue;
    for (const el of [container, ...container.querySelectorAll(":not(option, slot)")]) {
      if (!(el.textContent ?? "").trim()) continue;
      // It has no box: what is in it is measured by itself.
      if (getComputedStyle(el).display === "contents") continue;
      const rect = el.getBoundingClientRect();
      if (el.scrollWidth > el.clientWidth + 1)
        bad.push(
          `${el.className || el.tagName}: scrollWidth ${el.scrollWidth} > ${el.clientWidth}`,
        );
      if (rect.right > frame.right + 1 || rect.left < frame.left - 1)
        bad.push(`${el.className || el.tagName}: outside the playground`);
    }
  }
  if (document.documentElement.scrollWidth > window.innerWidth)
    bad.push("the page scrolls sideways");
  return bad;
};

for (const [id, pattern] of [
  ["en-xa", /^\[/],
  ["ar-xb", /^\p{Script=Arabic}/u],
] as const)
  for (const width of [1100, 420]) {
    test(`pseudo-locale ${id}: no toolbar text is clipped or overflows at ${width}px`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 800 });
      await page.goto(`${FULL}/i18n.html`);
      const el = page.locator(`#${id}`);
      await expect(el.locator(".pg-run")).toHaveText(pattern);
      await expect(el.locator(".pg-reset")).toHaveAccessibleName(pattern);
      await el.locator(".pg-run").click();
      await expect(el.locator(".pg-output")).toContainText("pseudo");
      expect(await el.evaluate(overflowing)).toEqual([]);
    });
  }

// Every shipped catalogue at the narrow width (D103). In three browsers: Arabic (right to left)
// and the widest Latin-script texts of each row, counted in characters: German (Run's row),
// European Portuguese (stepping), Spanish (the language server).
const locales = join(import.meta.dirname, "..", "locales");
const shipped = readdirSync(locales)
  .filter((f) => f.endsWith(".json") && !f.includes(".notes.") && f !== "en.json")
  .map((f) => f.slice(0, -".json".length));
const everyBrowser = new Set(["ar", "de", "pt-PT", "es"]);
for (const lang of shipped)
  test(`shipped catalogue ${lang}: no toolbar or status text is clipped or overflows at 420px`, {
    tag: everyBrowser.has(lang) ? "@cross-browser" : [],
  }, async ({ page }) => {
    const catalogue = JSON.parse(readFileSync(join(locales, `${lang}.json`), "utf8")) as Record<
      string,
      string
    >;
    const text = (key: string) => catalogue[key] ?? `(no ${key})`;
    await page.setViewportSize({ width: 420, height: 800 });
    await page.goto(`${FULL}/fit-${lang}.html`);
    const main = page.locator("#fit");
    const steps = page.locator("#fit-steps");
    const server = page.locator("#fit-server");
    await expect(main.locator("[part=reset]")).toHaveAccessibleName(text("reset"));
    await main.locator(".pg-run").click();
    await expect(main.locator(".pg-output")).toContainText("fit");
    for (const key of ["stepBack", "step", "stepTo"])
      await expect(steps.getByRole("button", { name: text(key), exact: true })).toBeVisible();
    // A playground loads near the viewport (D110).
    await server.scrollIntoViewIfNeeded();
    await server.locator(".cm-content").click();
    for (const key of ["format", "rename", "codeActions"])
      await expect(server.getByRole("button", { name: text(key), exact: true })).toBeVisible();
    for (const el of [main, steps, server]) expect(await el.evaluate(overflowing)).toEqual([]);
  });
