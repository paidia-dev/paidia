/**
 * The elements in other languages (docs/plan.md D81): the page's `lang`, an
 * ancestor's, a catalogue fetched from the built directory (German) and a
 * pseudo right-to-left one, a page that switches language, and an element's own
 * `messages`; a site's own words over a shipped catalogue (D204); the titles of a package in the
 * page's language, wherever one is said (D205); whether every toolbar fits in the pseudo-locales and
 * in every shipped catalogue. Under the strict policy: a catalogue is read as data, so nothing
 * breaks it.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import type { DirectoryIndex } from "../packages/protocol/index.ts";
import { FULL, openPage, serveFile, servePage } from "./sites.ts";

/** The languages whose catalogues are among the paths a page asked for. */
async function catalogues(page: Page, asked: readonly string[]): Promise<string[]> {
  const index = (await (await page.request.get(`${FULL}/index.json`)).json()) as DirectoryIndex;
  return Object.entries(index.messages ?? {})
    .filter(([, { path }]) => asked.includes(`/${path}`))
    .map(([tag]) => tag);
}

test("English by default, German from an ancestor's lang, fetched from the directory", async ({
  page,
}) => {
  const violations: string[] = [];
  page.on("console", (m) => {
    if (/Content.Security.Policy|Refused to/i.test(m.text())) violations.push(m.text());
  });
  const asked: string[] = [];
  page.on("request", (r) => asked.push(new URL(r.url()).pathname));
  await openPage(page, `${FULL}/i18n.html`);

  await expect(page.locator("#page .pg-run")).toHaveText(/^Run \(\d+ [kK]?B\)$/);
  await expect(page.locator("#page .pg-reset")).toHaveAccessibleName("Reset");

  await expect(page.locator("#de .pg-run")).toHaveText(/^Ausführen \(\d+\s[kK]?B\)$/);
  await expect(page.locator("#de .pg-reset")).toHaveAccessibleName("Zurücksetzen");
  // The package's own titles, from its file for the language; an English page asks for none.
  await expect(page.locator("#de .pg-tab").first()).toHaveText("Ausgabe");
  await expect(page.locator("#page .pg-tab").first()).toHaveText("Output");
  expect(asked.filter((path) => path.includes("/l10n/"))).toEqual([
    expect.stringMatching(/^\/packages\/echo\.[0-9a-f]+\/l10n\/de\.json$/),
  ]);
  // Each language of the page that has a catalogue, once: none for `qaa` or for English.
  expect(await catalogues(page, asked)).toEqual(["ar-XB", "de", "en-XA"]);
  expect(violations, violations.join("\n")).toEqual([]);

  // The result of a run speaks German too.
  await page.locator("#de .pg-run").click();
  await expect(page.locator("#de .pg-run")).toHaveText("Ausführen");
  await expect(page.locator("#de .pg-output")).toContainText('hello, echo "de"');
});

test("the element's own lang wins, a switch of <html lang> re-renders, and messages override one element", async ({
  page,
}) => {
  await openPage(page, `${FULL}/i18n.html`);
  await test.step("the element's own lang wins; no catalogue is English", async () => {
    await expect(page.locator("#own .pg-run")).toHaveText(/^Run \(\d+ [kK]?B\)$/);
    await page.locator("#own").evaluate((el) => el.setAttribute("lang", "de"));
    await expect(page.locator("#own .pg-run")).toHaveText(/^Ausführen \(/);
    await page.locator("#own").evaluate((el) => el.removeAttribute("lang"));
    await expect(page.locator("#own .pg-run")).toHaveText(/^Run \(/);
  });
  await test.step("a page that switches <html lang> re-renders its playgrounds", async () => {
    await expect(page.locator("#page .pg-reset")).toHaveAccessibleName("Reset");
    const tab = page.locator("#page .pg-tab").first();
    await page.evaluate(() => document.documentElement.setAttribute("lang", "de"));
    await expect(page.locator("#page .pg-reset")).toHaveAccessibleName("Zurücksetzen");
    await expect(tab).toHaveText("Ausgabe");
    await page.evaluate(() => document.documentElement.setAttribute("lang", "en"));
    await expect(page.locator("#page .pg-reset")).toHaveAccessibleName("Reset");
    await expect(tab).toHaveText("Output");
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
  await openPage(page, `${FULL}/i18n.html`);
  await expect(page.locator("#page .pg-reset")).toHaveAccessibleName("Reset");
  await context.close();
});

test("right to left: the chrome follows dir, the code stays left to right", async ({ page }) => {
  await openPage(page, `${FULL}/i18n.html`);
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
  await openPage(page, `${FULL}/i18n.html`);
  await page.locator("#de .pg-run").click();
  await expect(page.locator("#de [role=status]").first()).toHaveText("Fertig.");
  await page.locator("#page .pg-run").click();
  await expect(page.locator("#page [role=status]").first()).toHaveText("Finished.");
});

test("the texts' own language: lang and dir only where it differs from the page's", async ({
  page,
}) => {
  await openPage(page, `${FULL}/i18n.html`);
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
  expect(await catalogues(page, asked)).toEqual(["de-AT"]);
});

/** Every text and every name of the page that a reader sees or hears, but the code and what runs print. */
const said = () => {
  const found: string[] = [];
  const visit = (node: Node): void => {
    if (node instanceof Text) found.push(node.data);
    if (node instanceof Element) {
      if (node.matches("script, style, template, pre, .cm-content, .pg-item")) {
        // Of an item its frame's title and its picture's words alone.
        for (const named of node.querySelectorAll("iframe[title], img[alt]"))
          found.push(named.getAttribute("title") ?? named.getAttribute("alt") ?? "");
        return;
      }
      for (const name of ["aria-label", "aria-description", "title", "alt", "placeholder"])
        found.push(node.getAttribute(name) ?? "");
      if (node.shadowRoot) visit(node.shadowRoot);
    }
    for (const child of node.childNodes) visit(child);
  };
  visit(document.body);
  return found.map((text) => text.trim()).filter((text) => text !== "");
};

test("a title is the same wherever it is said: none is the manifest's where the site has another", {
  tag: "@cross-browser",
}, async ({ page, request }) => {
  type Titled = { id: string; title: string };
  /** What the two packages declare, and each of their titles in marks. */
  const raw: string[] = [];
  const mark = (title: string) => {
    raw.push(title);
    return `⟦${title}⟧`;
  };
  const marked = (list: Titled[] = []) =>
    Object.fromEntries(list.map((one) => [one.id, mark(one.title)]));
  const { packages } = await (await request.get(`${FULL}/index.json`)).json();
  const titles: Record<string, unknown> = {};
  for (const id of ["echo", "parts"]) {
    const { path } = packages.find((one: { id: string }) => one.id === id);
    const manifest = await (await request.get(`${FULL}/${path}manifest.json`)).json();
    const outputs = manifest.outputs.map(
      (o: Titled & { parts?: Titled[]; options?: (Titled & { values: Titled[] })[] }) => [
        o.id,
        {
          title: mark(o.title),
          parts: marked(o.parts),
          options: Object.fromEntries(
            (o.options ?? []).map((p) => [
              p.id,
              { title: mark(p.title), values: marked(p.values) },
            ]),
          ),
        },
      ],
    );
    // The menu leaves out an example with tests (D236).
    const examples = manifest.examples
      .filter((e: { tests?: string }) => e.tests === undefined)
      .map((e: { name: string }) => [e.name, mark(e.name)]);
    titles[id] = {
      de: {
        name: mark(manifest.name),
        outputs: Object.fromEntries(outputs),
        groups: marked(manifest.groups),
        examples: Object.fromEntries(examples),
      },
    };
  }
  await serveFile(
    page,
    `${FULL}/own-titles.js`,
    "text/javascript",
    `import { configure } from "/element/define.js";\nconfigure({ titles: ${JSON.stringify(titles)} });\n`,
  );
  const code = (text: string) => `<pre><code>${text}</code></pre>`;
  await servePage(
    page,
    `${FULL}/own-titles.html`,
    [
      '<!doctype html><html lang="de"><head><meta charset="utf-8"><title>-</title>',
      '<script type="module" src="/own-titles.js"></script></head><body><main>',
      `<paidia-playground id="echo" language="echo" base="/" tabs="all" inputs toolbar="run check examples copy download">${code("hallo")}`,
      // An exercise: only one has the tab of the output that answers tests.
      "<template data-tests>echo one</template></paidia-playground>",
      `<paidia-playground id="parts" language="parts" base="/" tabs="result lines run.stdout" toolbar="run examples">${code("out a\nfig red")}</paidia-playground>`,
      '<paidia-output for="parts" output="run" controls></paidia-output>',
      '<paidia-output for="parts" output="run.figures" controls></paidia-output>',
      '<paidia-control for="echo" name="copy" output="run"></paidia-control>',
      "</main></body></html>",
    ].join("\n"),
  );
  await openPage(page, `${FULL}/own-titles.html`);
  const [echo, parts] = [page.locator("#echo"), page.locator("#parts")];
  await echo.locator(".pg-run").click();
  await expect(echo.locator(".pg-output")).toContainText("hallo");
  await parts.locator(".pg-run").click();
  await expect(parts.locator(".pg-section-title").first()).toHaveText("⟦Verdict⟧");

  // The words of the shipped German catalogue that are also a title say nothing.
  const has = (text: string, title: string) => new RegExp(`\\b${title}\\b`).test(text);
  const german = Object.values(
    JSON.parse(readFileSync(join(import.meta.dirname, "../locales/de.json"), "utf8")),
  ).join("\n");
  const telling = raw.filter((title) => !has(german, title));
  expect(telling).toEqual(expect.arrayContaining(["Output", "Mode", "Upper case", "Printed"]));
  const heard = new Set<string>();
  const past = new Set<string>();
  const listen = async () => {
    for (const text of await page.evaluate(said)) {
      for (const [, title] of text.matchAll(/⟦([^⟧]*)⟧/g)) heard.add(title ?? "");
      const rest = text.replace(/⟦[^⟧]*⟧/g, "");
      if (telling.some((title) => has(rest, title))) past.add(text);
    }
  };
  for (const playground of [echo, parts])
    for (const tab of await playground.locator(".pg-tab").all()) {
      await tab.click();
      await expect(tab).toHaveAttribute("aria-selected", "true");
      await listen();
    }
  expect([...past]).toEqual([]);
  // What a page never says: the parts that no place names, and an example that its menu leaves out (D236).
  const quiet = ["Errors", "Problems", "a file beside"];
  expect(raw.filter((title) => !heard.has(title) && !quiet.includes(title))).toEqual([]);

  // Another language: the package's own again, and the fields keep what the reader chose.
  const upper = echo.getByRole("radio", { name: "⟦Upper case⟧" });
  await echo.locator(".pg-tab").first().click();
  await upper.check();
  await page.evaluate(() => document.documentElement.setAttribute("lang", "en"));
  await expect(echo.locator(".pg-tab").first()).toHaveText("Output");
  await expect(echo.getByRole("radio", { name: "Upper case", exact: true })).toBeChecked();
  await expect(parts.locator(".pg-tab").first()).toHaveText("Result");
  expect((await page.evaluate(said)).filter((text) => text.includes("⟦"))).toEqual([]);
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
    for (const el of [container, ...container.querySelectorAll(":not(slot)")]) {
      if (!(el.textContent ?? "").trim()) continue;
      // A closed menu is not drawn.
      if (!el.checkVisibility()) continue;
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
      await openPage(page, `${FULL}/i18n.html`);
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
    await openPage(page, `${FULL}/fit-${lang}.html`);
    const main = page.locator("#fit");
    const steps = page.locator("#fit-steps");
    const server = page.locator("#fit-server");
    await expect(main.locator("[part~=reset]")).toHaveAccessibleName(text("reset"));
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
