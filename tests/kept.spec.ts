/**
 * What a reader typed is never lost without a word (docs/plan.md D246), in the browser: the last edit before the page is
 * left, two tabs with one key, a new playground in the same element, a browser that gives no store, a link that holds no
 * program, and what the browser itself brings back. What the store hears, and when, is in `packages/core/features/stored.test.ts`.
 */
import { type BrowserContext, expect, type Page, test } from "@playwright/test";
import { FULL, openPage, servePage } from "./sites.ts";

const playground = (attributes: string, code = "a") =>
  [
    "<!doctype html>",
    '<html lang="en"><head><meta charset="utf-8"><title>kept</title>',
    '<link rel="stylesheet" href="/element/static.css">',
    '<script type="module" src="/element/define.js"></script></head>',
    `<body><main><paidia-playground id="p" language="echo" base="/" load="eager" editor="plain" ${attributes}>`,
    `<pre><code>${code}</code></pre></paidia-playground></main></body></html>`,
  ].join("\n");

const NAME = `${FULL}/kept-test.html`;

/** Leaves the page for another one. */
async function leave(page: Page): Promise<void> {
  await servePage(page, `${FULL}/kept-else.html`, "<!doctype html><title>else</title>");
  await openPage(page, `${FULL}/kept-else.html`);
}

/** Opens the page with a playground of these attributes, and gives its text field. */
async function open(page: Page, attributes: string, hash = "") {
  await servePage(page, NAME, playground(attributes));
  await openPage(page, `${NAME}${hash}`);
  const el = page.locator("#p");
  const code = el.getByRole("textbox", { name: "Code" });
  await expect(code).toHaveValue(/./);
  // The store has answered: what is typed from here on is on top of it.
  await el.evaluate(async (node) => {
    const pg = await (
      node as HTMLElement & { ready: Promise<{ feature(n: string): Promise<unknown> }> }
    ).ready;
    await pg.feature("storage");
  });
  return { el, code };
}

/** Types at the end of the code. */
async function type(page: Page, code: ReturnType<Page["locator"]>, text: string): Promise<void> {
  await code.focus();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type(text);
}

const tab = async (context: BrowserContext, attributes: string) => {
  const page = await context.newPage();
  return { page, ...(await open(page, attributes)) };
};

for (const storage of ["local", "indexeddb"])
  test(`the last edit before the page is left is there at the next visit: ${storage}`, {
    tag: "@cross-browser",
  }, async ({ page }) => {
    for (const text of ["a1", "a12"]) {
      const { code } = await open(page, `storage="${storage}"`);
      await type(page, code, text.at(-1) as string);
      await expect(code).toHaveValue(text);
      // Before the second that an edit waits.
      await leave(page);
      const again = await open(page, `storage="${storage}"`);
      await expect(again.code).toHaveValue(text);
    }
  });

test("two tabs that both changed the code: the page asks which to keep, and shows the other", {
  tag: "@cross-browser",
}, async ({ context }) => {
  const attributes = 'storage="local" storage-key="two"';
  const one = await tab(context, attributes);
  const two = await tab(context, attributes);
  await type(one.page, one.code, "1");
  const kept = () =>
    one.page.evaluate(() => {
      const entry = JSON.parse(localStorage.getItem("paidia:two") ?? "null") as {
        files: { text: string }[];
      } | null;
      return entry?.files[0]?.text;
    });
  await expect.poll(kept).toBe("a1");
  // It saw nothing of the first one's, as a page beside it in a second window.
  await type(two.page, two.code, "2");
  const words = "There are two versions of this code";
  await expect(two.el.getByRole("alert").filter({ hasText: words })).toBeVisible();
  const ask = two.el.getByRole("group", { name: words });
  const show = ask.getByRole("button", { name: "Show the other" });
  await show.click();
  await expect(two.code).toHaveValue("a1");
  await expect(show).toHaveAttribute("aria-pressed", "true");
  await show.click();
  await expect(two.code).toHaveValue("a2");
  expect(await kept()).toBe("a1");
  await ask.getByRole("button", { name: "Keep this one" }).click();
  await expect(ask).toHaveCount(0);
  await expect(two.code).toBeFocused();
  await expect(two.el.getByRole("alert")).toHaveCount(0);
  await expect.poll(kept).toBe("a2");
});

test("a change that makes a new playground asks nothing: the store has what the reader typed here, and gets their next edit", async ({
  page,
}) => {
  const { el, code } = await open(page, 'storage="local" storage-key="anew" inputs="stdin"');
  const input = el.getByRole("textbox", { name: "Input" });
  await input.fill("mine");
  const kept = () =>
    page.evaluate(() => {
      const entry = JSON.parse(localStorage.getItem("paidia:anew") ?? "null") as {
        files: { text: string }[];
        input?: unknown;
      } | null;
      return entry && [entry.files[0]?.text, entry.input];
    });
  await expect.poll(kept).toEqual(["a", { run: { stdin: "mine" } }]);
  await el.evaluate((node) => node.setAttribute("variant", "single"));
  await expect(input).toHaveValue("mine");
  await type(page, code, "1");
  await expect.poll(kept).toEqual(["a1", { run: { stdin: "mine" } }]);
  await expect(el.getByRole("alert")).toHaveCount(0);
});

test("a browser that gives no store, and a link that holds no program: the page says so and runs", {
  tag: "@cross-browser",
}, async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.addInitScript(() =>
    Object.defineProperty(window, "localStorage", {
      get: () => {
        throw new DOMException("The operation is insecure.", "SecurityError");
      },
    }),
  );
  const { el, code } = await open(page, 'storage="local" share', "#pg.p=AAAA");
  await expect(el.getByRole("alert")).toHaveText("The program in this link could not be opened.");
  await type(page, code, "b");
  await expect(el.getByRole("alert")).toHaveText("Your changes are not being saved.");
  await el.getByRole("button", { name: "Run" }).click();
  await expect(el.locator(".pg-output")).toBeVisible();
  expect(errors).toEqual([]);
});

test("Back shows the page as it is now, and brings an edit that no store has", {
  tag: "@cross-browser",
}, async ({ page }) => {
  // The browser loads the page again at Back, and restores what the page's form fields had. Firefox does so at a
  // reload too, which "Programs kept on your server" of recipes.spec.ts holds.
  const write = (code: string) => {
    const [p, waits] = [
      'name="p" storage="local"',
      'name="waits" storage="local" load="click"',
    ].map((attributes) => playground(attributes, code)) as [string, string];
    const second = /<paidia-playground.*<\/paidia-playground>/s.exec(waits)?.[0];
    const html = p.replace("</main>", `${second?.replace('id="p"', 'id="waits"')}</main>`);
    return servePage(page, NAME, html, { "cache-control": "no-store" });
  };
  const el = page.locator("#p");
  const code = el.getByRole("textbox").first();

  await test.step("the author corrected the program, and nobody had changed it", async () => {
    await write("a");
    await openPage(page, NAME);
    await expect(code).toHaveValue("a");
    await leave(page);
    await write("b");
    await page.goBack();
    await expect(code).toHaveValue("b");
    // One whose code had not loaded when the page was left.
    const waits = await page.locator("#waits").evaluate(async (node) => {
      const element = node as HTMLElement & { value: string; activate(): Promise<unknown> };
      await element.activate();
      return element.value;
    });
    expect(waits).toBe("b");
  });

  await test.step("the store refuses the reader's edit", async () => {
    await page.addInitScript(() => {
      Storage.prototype.setItem = () => {
        throw new DOMException("The quota has been exceeded.", "QuotaExceededError");
      };
    });
    await leave(page);
    await openPage(page, NAME);
    await expect(code).toHaveValue("b");
    await type(page, code, "1");
    const alert = el.getByRole("alert");
    await expect(alert).toHaveText("Your changes are not being saved.");
    await leave(page);
    await page.goBack();
    await expect(code).toHaveValue("b1");
    await expect(alert).toHaveText("Your changes are not being saved.");
  });
});

test("the files that keep the edits or open a link do not come: the page says so", async ({
  page,
}) => {
  await page.route(/\/chunks\/(stored|share)-[^/]*\.js/, (route) => route.abort());
  await servePage(page, NAME, playground('storage="local" share'));
  await openPage(page, `${NAME}#pg.p=AAAA`);
  await expect(page.locator("#p").getByRole("alert")).toHaveText(
    "The program in this link could not be opened. Your changes are not being saved.",
  );
});
