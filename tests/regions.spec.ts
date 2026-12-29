/**
 * The view's places and tables (docs/plan.md D106, D140): the toolbar keeps a control's line while
 * its controls load, and a region (the input fields) comes below the code, so neither moves the
 * code's box when its chunk arrives. The site's item view draws its kind for the site's own code
 * only: a foreign program's item of that kind gets the built-in drawing (D109, D124).
 */
import { expect, type Page, test } from "@playwright/test";
import { FULL, serveFile, servePage, openPage } from "./sites.ts";

const PAGE = [
  "<!doctype html>",
  '<html lang="en"><head><meta charset="utf-8"><title>regions</title>',
  '<link rel="stylesheet" href="/element/static.css">',
  '<script type="module" src="/element/define.js"></script></head>',
  "<body><main>",
  '<paidia-playground id="p" language="echo" base="/" inputs toolbar="copy"><pre><code>hello</code></pre></paidia-playground>',
  "</main></body></html>",
].join("\n");

test("a lazy control's and a region's chunks arrive late: the code's box stays where it was", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await servePage(page, `${FULL}/regions-test.html`, PAGE);
  // Copy's chunk, the fields' two and the package are held until the code's box is measured.
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const holding = new Set<string>();
  const chunk = /\/chunks\/(copy|input|input-fields)-[\w-]{8}\.js$/;
  await page.route(chunk, async (route) => {
    holding.add(chunk.exec(route.request().url())?.[1] ?? "");
    await held;
    await route.continue();
  });
  await page.route("**/manifest.json", async (route) => {
    await held;
    await route.continue();
  });
  await openPage(page, `${FULL}/regions-test.html`);
  const p = page.locator("#p");
  await expect(p.locator(".pg-toolbar")).toBeVisible();
  // `inputs` asks for the fields' files by itself, beside the package.
  await expect.poll(() => [...holding].sort()).toEqual(["copy", "input", "input-fields"]);
  // Where the code starts: the editor may replace the page's text meanwhile, as tall or not.
  const code = async () => {
    const box = await p.locator(".pg-editor").boundingBox();
    return [box?.x, box?.y];
  };
  const before = await code();
  await expect(p.getByRole("button", { name: "Copy", exact: true })).toHaveCount(0);
  await expect(p.locator(".pg-input")).toHaveCount(0);
  release();
  await expect(p.getByRole("button", { name: "Copy", exact: true })).toBeVisible();
  await expect(p.locator(".pg-input")).toBeVisible();
  expect(await code()).toEqual(before);
});

/** A share link's fragment: deflate-raw, then base64url (core/storage.ts). */
async function payload(page: Page, text: string): Promise<string> {
  return page.evaluate(async (code) => {
    const bytes = new TextEncoder().encode(
      JSON.stringify({ language: "echo", files: [{ name: "main", text: code }] }),
    );
    const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream("deflate-raw"));
    const out = new Uint8Array(await new Response(stream).arrayBuffer());
    return btoa(String.fromCharCode(...out))
      .replaceAll("+", "-")
      .replaceAll("/", "_")
      .replace(/=+$/, "");
  }, text);
}

// The site draws one kind of a package itself, in a script of its own: `text` is what it shows of
// `item`.
const siteViewScript = (kind: string, schema: string, text: string) =>
  [
    'import { defineItemView } from "/element/index.js";',
    'import { schema } from "/element/items.js";',
    "defineItemView({",
    `  kind: ${JSON.stringify(kind)},`,
    `  schema: ${schema},`,
    "  view(host, item) {",
    '    const line = document.createElement("p");',
    '    line.className = "site-shout";',
    `    line.textContent = ${text};`,
    "    host.append(line);",
    `    return { update: (item) => { line.textContent = ${text}; }, destroy: () => line.remove() };`,
    "  },",
    "});",
  ].join("\n");

// The page: the site's view and the playgrounds.
const siteViewPage = (...playgrounds: string[]) =>
  [
    "<!doctype html>",
    '<html lang="en"><head><meta charset="utf-8"><title>site view</title>',
    '<script type="module" src="/site-view.js"></script>',
    '<script type="module" src="/element/define.js"></script></head>',
    "<body><main>",
    ...playgrounds,
    "</main></body></html>",
  ].join("\n");

test("a foreign program's item of the site's kind never reaches the site's view", {
  tag: "@cross-browser",
}, async ({ page }) => {
  const script = siteViewScript(
    "application/vnd.echo.shout+json",
    "schema.object({ text: schema.string() })",
    "item.data.text",
  );
  await serveFile(page, `${FULL}/site-view.js`, "text/javascript", script);
  // `f` takes a share link.
  const html = siteViewPage(
    '<paidia-playground id="own" language="echo" base="/"><pre><code>echo "own"</code></pre></paidia-playground>',
    '<paidia-playground id="f" language="echo" base="/" share><pre><code>echo "page"</code></pre></paidia-playground>',
  );
  await servePage(page, `${FULL}/site-view-test.html`, html);
  await openPage(page, `${FULL}/site-view-test.html`);
  const link = await payload(page, 'echo "from the link"');
  await page.goto("about:blank");
  await openPage(page, `${FULL}/site-view-test.html#pg.f=${link}`);
  // A press agrees only to the text it saw (D115): Run is pressed once the code is the one meant,
  // the link's after its chunk has read it.
  const rich = async (id: string, code: string) => {
    const p = page.locator(`#${id}`);
    await expect
      .poll(() => p.evaluate((el) => (el as unknown as { value: string }).value))
      .toContain(code);
    await p.locator(".pg-run").click();
    await expect(p.locator(".pg-output")).toContainText("echo");
    await p.locator(".pg-tab", { hasText: "Rich" }).click();
    return p;
  };
  // The site's own code: its view draws the item, in the element's light DOM.
  await rich("own", 'echo "own"');
  await expect(page.locator("#own > [data-pg-item] .site-shout")).toHaveText('echo "own"');
  // The link's code: the built-in drawing, the item's text alternative; the site's view never runs,
  // and the console says why.
  const said = page.waitForEvent("console", (m) => m.text().includes("outside the site"));
  const foreign = await rich("f", "from the link");
  await expect(foreign.locator(".pg-item-unknown")).toContainText("cannot be shown here");
  expect((await said).text()).toContain("defineItemView: the site's view of ");
  await expect(page.locator(".site-shout")).toHaveCount(1);
});

test("a foreign program's output stays foreign once the site gives its own code, until it is run again (D115)", async ({
  page,
}) => {
  const script = siteViewScript(
    "application/vnd.links.steps+json",
    "schema.object({ rows: schema.array(schema.unknown()) })",
    'item.data.rows.length + " steps"',
  );
  await serveFile(page, `${FULL}/site-view.js`, "text/javascript", script);
  const html = siteViewPage(
    '<paidia-playground id="l" language="links" base="/"><pre><code>one</code></pre></paidia-playground>',
  );
  await servePage(page, `${FULL}/site-view-test.html`, html);
  await openPage(page, `${FULL}/site-view-test.html`);
  const l = page.locator("#l");
  type El = HTMLElement & {
    ready: Promise<{ loadText(text: string, options?: { provenance: "foreign" }): void }>;
  };
  await l.evaluate(async (el) =>
    (await (el as El).ready).loadText("a\nb", { provenance: "foreign" }),
  );
  await expect(l.locator(".cm-content")).toContainText("b");
  await l.locator(".pg-run").click();
  await expect(l.locator(".pg-item-unknown")).toContainText("cannot be shown here");
  await l.evaluate(async (el) => (await (el as El).ready).loadText("a\nb\nc"));
  await expect(l.locator(".cm-content")).toContainText("c");
  // The pane is made again, and so is each item's view.
  await l.evaluate((el) => el.setAttribute("tabs", "none"));
  await expect(l.locator(".pg-item-unknown")).toHaveCount(0);
  await l.evaluate((el) => el.removeAttribute("tabs"));
  await expect(l.locator(".pg-item-unknown")).toContainText("cannot be shown here");
  await expect(l.locator(".site-shout")).toHaveCount(0);
  await l.locator(".pg-run").click();
  await expect(l.locator(".site-shout")).toHaveText("3 steps");
});

test("the site's view draws items the page gives where its script says they are the site's, and only those (D225)", {
  tag: "@cross-browser",
}, async ({ page }) => {
  const script = siteViewScript(
    "application/vnd.echo.shout+json",
    "schema.object({ text: schema.string() })",
    "item.data.text",
  );
  await serveFile(page, `${FULL}/site-view.js`, "text/javascript", script);
  const html = siteViewPage(
    '<paidia-playground id="p" language="echo" base="/" tabs="rich"><pre><code>echo "p"</code></pre></paidia-playground>',
    '<paidia-output id="o" provenance="site"></paidia-output>',
    '<paidia-playground id="q" language="echo" base="/"><pre><code>echo "q"</code></pre></paidia-playground>',
    '<paidia-output id="stored"></paidia-output>',
  );
  await servePage(page, `${FULL}/site-view-test.html`, html);
  await openPage(page, `${FULL}/site-view-test.html`);
  type Output = HTMLElement & { items: object[]; snapshot: object; provenance: unknown };
  type Model = {
    output(id: string): { items: object[]; status: string; code?: string; foreign?: boolean };
    loadText(text: string, options?: { provenance: "foreign" }): void;
    seed(snapshot: object): void;
  };
  type Given = { text?: string; run?: "items" | "snapshot" | "copy"; say?: "site" | "foreign" };
  /** Gives the output an item of its own or what the playground's run made, then says whose it is. */
  const give = (given: Given) =>
    page.evaluate(async ({ text, run, say }) => {
      const o = document.querySelector("#o") as Output;
      const p = document.querySelector("#p") as HTMLElement & { ready: Promise<Model> };
      const shout = "application/vnd.echo.shout+json";
      if (text !== undefined) o.items = [{ kind: shout, data: { text } }];
      const made = (await p.ready).output("rich");
      const its = made.items.filter((i) => (i as { kind: string }).kind === shout);
      if (run === "items") o.items = its;
      if (run === "copy") o.items = its.map((i) => ({ ...i }));
      if (run === "snapshot") o.snapshot = { ...made, items: its };
      if (say) o.provenance = say;
      return o.provenance;
    }, given);
  const site = page.locator("#o > [data-pg-item] .site-shout");
  const builtIn = page.locator("#o .pg-item-unknown");
  const drawn = async (by: "site" | "built-in", text?: string) => {
    await expect(site).toHaveCount(by === "site" ? 1 : 0);
    await expect(builtIn).toHaveCount(by === "site" ? 0 : 1);
    if (text !== undefined) await expect(site).toHaveText(text);
  };

  await test.step("by default they are foreign, whatever an attribute says", async () => {
    expect(await give({ text: "one" })).toBe("foreign");
    await drawn("built-in");
  });
  await test.step("said to be the site's they are drawn by its view; what comes next is foreign again", async () => {
    expect(await give({ say: "site" })).toBe("site");
    await drawn("site", "one");
    expect(await give({ text: "two" })).toBe("foreign");
    await drawn("built-in");
    await give({ text: "three", say: "site" });
    await drawn("site", "three");
    await give({ say: "foreign" });
    await drawn("built-in");
  });
  await test.step("it is said of the list as it was given: what the page puts into it later is not drawn", async () => {
    const held = await page.evaluate(async () => {
      const o = document.querySelector("#o") as Output;
      const shout = "application/vnd.echo.shout+json";
      const list = [{ kind: shout, data: { text: "mine" } }];
      o.items = list;
      o.provenance = "site";
      list.push({ kind: shout, data: { text: "a stranger's" } });
      // Drawn anew, in its place again.
      const next = o.nextSibling;
      const at = o.parentNode as Node;
      o.remove();
      await new Promise((resolve) => setTimeout(resolve, 50));
      at.insertBefore(o, next);
      return o.items.length;
    });
    expect(held).toBe(1);
    await drawn("site", "mine");
    await give({ say: "foreign" });
  });
  await test.step("another word is refused, and changes nothing", async () => {
    const thrown = await page.evaluate(() => {
      const o = document.querySelector("#o") as Output;
      try {
        o.provenance = "mine";
      } catch (error) {
        return (error as Error).name;
      }
      return "";
    });
    expect(thrown).toBe("TypeError");
  });
  const press = async (code: string) => {
    await page.locator("#p .pg-run").click();
    // The result of this very code: until it is there, the output keeps the run's before (D229).
    const made = () =>
      page.locator("#p").evaluate(async (el) => {
        const { code, status } = (await (el as unknown as { ready: Promise<Model> }).ready).output(
          "rich",
        );
        return [code, status];
      });
    await expect.poll(made).toEqual([code, "ok"]);
    await expect(page.locator("#p .pg-item-unknown, #p .site-shout")).toHaveCount(1);
  };
  await test.step("a run of the site's own code: as said", async () => {
    await press('echo "p"');
    await give({ run: "items" });
    await drawn("built-in");
    await give({ run: "items", say: "site" });
    await drawn("site", 'echo "p"');
  });
  await test.step("a foreign run's stay foreign, whatever is said of them", async () => {
    await page.locator("#p").evaluate(async (el) => {
      const pg = await (el as unknown as { ready: Promise<Model> }).ready;
      pg.loadText('echo "foreign"', { provenance: "foreign" });
    });
    await expect(page.locator("#p .cm-content")).toContainText("foreign");
    await press('echo "foreign"');
    await expect(page.locator("#p .pg-item-unknown")).toHaveCount(1);
    for (const run of ["items", "copy", "snapshot"] as const) {
      await give({ text: "between", say: "site" });
      await drawn("site", "between");
      await give({ run, say: "site" });
      await drawn("built-in");
    }
  });
  await test.step("and so does the output's own snapshot of them, stored or seeded", async () => {
    await give({ run: "items" });
    const said = await page.evaluate(async () => {
      const [o, stored, q] = ["#o", "#stored", "#q"].map((s) => document.querySelector(s)) as [
        Output,
        Output,
        HTMLElement & { ready: Promise<Model> },
      ];
      const its = { ...o.snapshot, output: "run", language: "echo" };
      (await q.ready).seed(its);
      stored.snapshot = JSON.parse(JSON.stringify(its)) as object;
      stored.provenance = "site";
      return (its as { foreign?: boolean }).foreign;
    });
    expect(said).toBe(true);
    await expect(page.locator("#q .pg-item-unknown, #stored .pg-item-unknown")).toHaveCount(2);
    await expect(page.locator(".site-shout")).toHaveCount(0);
  });
});

test("`provenance` said before the element is defined does not count, and the console says so (D225)", async ({
  page,
}) => {
  const kind = "application/vnd.echo.shout+json";
  const schema = "schema.object({ text: schema.string() })";
  await serveFile(
    page,
    `${FULL}/site-view.js`,
    "text/javascript",
    siteViewScript(kind, schema, "item.data.text"),
  );
  const outputs = ["items", "snapshot", "after"].map(
    (id) => `<paidia-output id="${id}"></paidia-output>`,
  );
  const html = siteViewPage(...outputs).replace(/<script[^>]*define\.js"><\/script>/, "");
  await servePage(page, `${FULL}/site-view-test.html`, html);
  await openPage(page, `${FULL}/site-view-test.html`);
  const warned: string[] = [];
  page.on("console", (m) => m.type() === "warning" && warned.push(m.text()));
  await page.evaluate((kind) => {
    type Output = HTMLElement & { items: object[]; snapshot: object; provenance: string };
    const shown = (text: string) => [{ kind, data: { text } }];
    const [items, snapshot, after] = [...document.querySelectorAll("paidia-output")] as Output[];
    for (const o of [items, snapshot] as Output[]) {
      o.items = shown("the site's");
      o.provenance = "site";
    }
    // Others' then, of which nothing is said.
    (items as Output).items = shown("a stranger's");
    delete (snapshot as Partial<Output>).items;
    const envelope = { snapshot: 1, output: "rich", language: "echo", status: "ok" };
    (snapshot as Output).snapshot = { ...envelope, items: shown("a stranger's") };
    void customElements.whenDefined("paidia-output").then(() => {
      (after as Output).items = shown("the site's");
      (after as Output).provenance = "site";
    });
    const script = Object.assign(document.createElement("script"), { type: "module" });
    script.src = "/element/define.js";
    document.head.append(script);
  }, kind);
  await expect(page.locator("#after .site-shout")).toHaveText("the site's");
  await expect(page.locator("#items .pg-item-unknown, #snapshot .pg-item-unknown")).toHaveCount(2);
  await expect(page.locator(".site-shout")).toHaveCount(1);
  expect(warned.filter((text) => text.includes("whenDefined"))).toHaveLength(2);
});
