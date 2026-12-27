/**
 * What did not load is asked for again (docs/plan.md D247), in the page: the element's code, the
 * package, the editor, its colours and a feature. Each file is refused once or for a while; then the
 * reader's next turn, or the browser's `online`, brings it, and nothing runs that nobody pressed for.
 */
import { expect, type Page, test } from "@playwright/test";
import { FULL, openPage, servePage } from "./sites.ts";

/** Refuses the requests for the paths that `which` names, until `back()`; `asked` lists them. */
async function refuse(page: Page, which: RegExp) {
  const asked: string[] = [];
  let away = true;
  // The question whether a script is there (WebKit does not name the one that failed) has no answer either.
  await page.route("**/*", (route) =>
    away && route.request().method() === "HEAD" ? route.abort() : route.fallback(),
  );
  await page.route(
    (url) => which.test(url.pathname),
    (route) => {
      asked.push(new URL(route.request().url()).pathname);
      return away ? route.abort() : route.fallback();
    },
  );
  return {
    asked,
    back: () => {
      away = false;
    },
  };
}

/** Opens a page with one playground; `online()` is what the browser says when the network is back. */
async function open(page: Page, attributes: string, before = "") {
  await servePage(
    page,
    `${FULL}/asks-again.html`,
    [
      "<!doctype html>",
      '<html lang="en"><head><meta charset="utf-8"><title>again</title>',
      '<link rel="stylesheet" href="/element/static.css">',
      '<script type="module" src="/element/define.js"></script></head><body><main>',
      `${before}<paidia-playground id="a" language="echo" base="/" ${attributes}>`,
      '<pre><code>echo "a"</code></pre></paidia-playground></main></body></html>',
    ].join("\n"),
  );
  await openPage(page, `${FULL}/asks-again.html`);
}
const online = (page: Page) => page.evaluate(() => void dispatchEvent(new Event("online")));
const run = (page: Page) => page.locator("#a .pg-run");
const output = (page: Page) => page.locator("#a .pg-output");

test("an element whose code did not load asks again at a press in it, or once at online, and runs nothing", {
  tag: "@cross-browser",
}, async ({ page }) => {
  const said: string[] = [];
  page.on("console", (m) => m.type() === "error" && said.push(m.text()));
  const net = await refuse(page, /\/chunks\/playground-[^/]*\.js$/);
  await open(page, 'load="eager"');
  await expect
    .poll(() => said.filter((t) => t.includes('<paidia-playground id="a">')))
    .toHaveLength(1);
  const first = net.asked.length;
  await page.waitForTimeout(700);
  // Nothing asks by itself.
  expect(net.asked).toHaveLength(first);
  await online(page);
  await expect.poll(() => net.asked.length).toBeGreaterThan(first);
  net.back();
  await page.locator("#a code").click();
  await expect(run(page)).toBeEnabled();
  expect(said.filter((t) => t.includes("<paidia-playground"))).toHaveLength(1);
  // The press that brought the playground is no press of Run.
  await page.waitForTimeout(300);
  await expect(output(page)).not.toHaveAttribute("data-status", /ok|running/);
  await run(page).click();
  await expect(output(page)).toHaveAttribute("data-status", "ok");
});

test("what a `diff` needs is asked for again at the reader's turn, wherever it was lost (D90)", {
  tag: "@cross-browser",
}, async ({ page }) => {
  const thrown: string[] = [];
  // WebKit reports the question that `refuse` leaves without an answer as an error of the page, caught or not.
  page.on("pageerror", (error) => {
    if (!/^(Error: )?Fetch API cannot load/.test(String(error))) thrown.push(String(error));
  });
  const lost = () => refuse(page, /\/chunks\/diff-host-[^/]*\.js$/);
  const code = page.locator("#a .cm-content");
  await test.step("as the element loads", async () => {
    const net = await lost();
    await open(page, 'load="eager" diff');
    await expect.poll(() => net.asked.length).toBe(1);
    await page.waitForTimeout(500);
    expect(net.asked).toHaveLength(1);
    net.back();
    await page.locator("#a code").click();
    await expect(run(page)).toBeEnabled();
  });
  await test.step("for a `diff` that a drawn playground gets", async () => {
    const net = await lost();
    await open(page, 'load="eager"');
    await expect(code).toBeVisible();
    await page.locator("#a").evaluate((a) => {
      a.querySelector("code")?.replaceChildren("-echo 1\n+echo 2");
      a.toggleAttribute("diff", true);
    });
    await expect.poll(() => net.asked.length).toBe(1);
    // The model that was there stays.
    await expect(run(page)).toBeEnabled();
    net.back();
    await code.click();
    await expect(code).toContainText("echo 2");
    await expect(code).not.toContainText("+");
  });
  await test.step("for one that an element gets while it is out of the page", async () => {
    const net = await lost();
    await open(page, 'load="click"');
    const ran = await page.evaluate(async () => {
      type Host = HTMLElement & { run(): Promise<unknown>; stop(): void };
      const a = document.getElementById("a") as Host;
      a.remove();
      // The element's code comes, and no model is made while it is out.
      a.stop();
      await new Promise((resolve) => setTimeout(resolve, 1500));
      a.toggleAttribute("diff", true);
      const run = a.run().then(
        () => "ran",
        () => "rejected",
      );
      document.querySelector("main")?.append(a);
      return run;
    });
    expect(ran).toBe("rejected");
    expect(net.asked).toHaveLength(1);
    net.back();
    await page.locator("#a code").click();
    await expect(run(page)).toBeEnabled();
    await expect(output(page)).not.toHaveAttribute("data-status", /ok|running/);
  });
  expect(thrown).toEqual([]);
});

/** What WebKit keeps as failed for as long as the page is open: a file that another script imports. */
const importedBy = (page: Page, chunk: RegExp) =>
  page.evaluate(async (source) => {
    const table = (await (await fetch("/element/chunks.json")).json()) as {
      chunks: Record<string, { imports: string[] }>;
    };
    const named = (which: RegExp) => Object.keys(table.chunks).filter((name) => which.test(name));
    /** A file and all it imports. */
    const all = (name: string, seen = new Set<string>()): Set<string> => {
      if (!seen.has(name)) {
        seen.add(name);
        for (const next of table.chunks[name]?.imports ?? []) all(next, seen);
      }
      return seen;
    };
    const start = all("define.js");
    const [entry = ""] = named(new RegExp(source));
    const [first] = [...all(entry)].filter((name) => name !== entry && !start.has(name));
    return first?.split("/").at(-1) ?? "";
  }, chunk.source);

for (const [name, chunk] of [
  ["the element's code", /\/playground-[^/]*\.js$/],
  ["the engine's code", /\/start-[^/]*\.js$/],
] as const)
  test(`a file that ${name} imports comes at a later turn, or the reader reads to load the page again`, {
    tag: "@cross-browser",
  }, async ({ page, browserName }) => {
    await open(page, 'load="eager"');
    const file = await importedBy(page, chunk);
    expect(file).not.toBe("");
    let asked = 0;
    await page.route(
      (url) => url.pathname.endsWith(`/${file}`),
      (route) => (++asked === 1 ? route.abort() : route.fallback()),
    );
    await page.reload();
    const again = page.locator("#a").getByText("The page may have changed since you opened it.");
    const done = output(page).and(page.locator("[data-status=ok]"));
    await expect(async () => {
      await page.locator("#a :is(code, .cm-content):visible").first().click({ timeout: 1000 });
      if (await run(page).isVisible()) await run(page).click({ timeout: 1000 });
      await expect(again.or(done).first()).toBeVisible({ timeout: 1000 });
    }).toPass({ timeout: 20_000 });
    // The day it comes here too, docs/browsers.md has a row less.
    if (browserName === "webkit") await expect(again.first()).toBeVisible();
    else await expect(done).toBeVisible();
  });

test("a package that did not come is asked for at the next Run, and the editor comes with it", {
  tag: "@cross-browser",
}, async ({ page }) => {
  const net = await refuse(page, /\/index\.json$/);
  await open(page, 'load="eager"');
  await expect(page.locator("#a .pg > .pg-status-failed")).toHaveText(
    "The download failed. Check your connection and try again.",
  );
  net.back();
  await run(page).click();
  await expect(output(page)).toHaveAttribute("data-status", "ok");
  await expect(page.locator("#a .cm-content")).toBeVisible();
  await expect(page.locator("#a .pg > .pg-status-failed")).toHaveCount(0);
});

test("the editor is asked for at each turn to the code, and the reader reads why it is not there", {
  tag: "@cross-browser",
}, async ({ page }) => {
  const net = await refuse(page, /\/chunks\/editor-[^/]*\.js$/);
  await open(page, 'load="eager"');
  const failure = page.locator("#a .pg > .pg-status-failed");
  await expect(failure).toHaveText("The download failed. Check your connection and try again.");
  const code = page.locator("#a .pg-editor");
  for (let i = 0; i < 4; i++) {
    const before = net.asked.length;
    await code.click();
    await expect.poll(() => net.asked.length).toBeGreaterThan(before);
    await expect(failure).toBeVisible();
  }
  net.back();
  await code.click();
  await expect(page.locator("#a .cm-content")).toBeVisible();
  await expect(failure).toHaveCount(0);
});

test("a grammar that does not come leaves an editor without colours, which gets them at a later turn", async ({
  page,
}) => {
  const net = await refuse(page, /tmLanguage/);
  await open(page, 'load="eager"');
  const text = page.locator("#a .cm-content");
  await expect(text).toBeVisible();
  await expect(text.locator(".cm-line span")).toHaveCount(0);
  net.back();
  await text.click();
  await page.keyboard.type("echo 1\n");
  await expect.poll(() => text.locator(".cm-line span").count()).toBeGreaterThan(0);
});

test("a feature that did not come is asked for again: the reader's kept code shows and new code is kept", async ({
  page,
}) => {
  await open(page, 'load="eager" storage="local"');
  const text = page.locator("#a .cm-content");
  await text.click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type('echo "kept"');
  const stored = () => page.evaluate(() => JSON.stringify({ ...localStorage }));
  await expect.poll(stored).toContain("kept");
  const net = await refuse(page, /\/chunks\/stored-[^/]*\.js$/);
  await page.reload();
  await expect(text).toContainText('echo "a"');
  net.back();
  await text.click();
  await expect(text).toContainText('echo "kept"');
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type('echo "newer"');
  await expect.poll(stored).toContain("newer");
});

test("a store that comes after the reader typed asks which to keep, and writes nothing over what it holds", async ({
  page,
}) => {
  await open(page, 'load="eager" storage="local"');
  const text = page.locator("#a .cm-content");
  const stored = () => page.evaluate(() => JSON.stringify({ ...localStorage }));
  await text.click();
  await page.keyboard.type("an hour's work");
  await expect.poll(stored).toContain("an hour's work");
  const net = await refuse(page, /\/chunks\/stored-[^/]*\.js$/);
  await page.reload();
  await expect(text).toContainText('echo "a"');
  await text.click();
  await page.keyboard.type("x");
  const missed = net.asked.length;
  net.back();
  await online(page);
  await expect.poll(() => net.asked.length).toBeGreaterThan(missed);
  await expect(page.getByRole("button", { name: "Keep this one" })).toBeVisible();
  await page.keyboard.type("y");
  // Long enough for what is typed now to be saved.
  await page.waitForTimeout(1500);
  expect(await stored()).toContain("an hour's work");
  await page.reload();
  await expect(text).toContainText("an hour's work");
});

test("the buttons of the question which version to keep are asked for again where their file did not come", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await open(page, 'load="eager" editor="plain" storage="local" storage-key="two"');
  const code = page.locator("#a").getByRole("textbox").first();
  await code.focus();
  await page.keyboard.type("1");
  const stored = () => page.evaluate(() => JSON.stringify({ ...localStorage }));
  await expect.poll(stored).toContain("two");
  const net = await refuse(page, /\/chunks\/two-versions-[^/]*\.js$/);
  // As another tab saves.
  await page.evaluate(() => {
    for (const key of Object.keys(localStorage))
      if (key.includes("two"))
        localStorage.setItem(
          key,
          JSON.stringify({
            language: "echo",
            files: [{ name: "main", text: "THEIRS" }],
            provenance: "reader",
          }),
        );
  });
  await page.keyboard.type("2");
  await expect.poll(() => net.asked.length).toBeGreaterThan(0);
  const keep = page.getByRole("button", { name: "Keep this one" });
  await expect(page.locator("#a").getByRole("alert").last()).toContainText("two versions");
  await expect(keep).toHaveCount(0);
  const before = net.asked.length;
  await page.locator("#a").getByRole("alert").last().click();
  await expect.poll(() => net.asked.length).toBeGreaterThan(before);
  net.back();
  await online(page);
  await keep.click();
  await expect.poll(stored).not.toContain("THEIRS");
});

test("a Run that brings the store runs what the store holds, and says so of the output", async ({
  page,
}) => {
  await open(page, 'load="eager" storage="local"');
  const text = page.locator("#a .cm-content");
  await text.click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type('echo "stored"');
  await expect
    .poll(() => page.evaluate(() => JSON.stringify({ ...localStorage })))
    .toContain("stored");
  const net = await refuse(page, /\/chunks\/stored-[^/]*\.js$/);
  await page.reload();
  await expect(text).toContainText('echo "a"');
  net.back();
  await run(page).click();
  await expect(output(page)).toHaveAttribute("data-status", "ok");
  const seen = await page.evaluate(async () => {
    const element = document.getElementById("a") as HTMLElement & {
      ready: Promise<{ output(id: string): { code?: string }; state: { stale: string[] } }>;
    };
    const model = await element.ready;
    return { code: model.output("run").code, stale: model.state.stale };
  });
  expect(seen).toEqual({ code: 'echo "stored"', stale: [] });
});

test("a router that replaces the body leaves the engine warm, and a frame taken out is replaced at once", {
  tag: "@cross-browser",
}, async ({ page }) => {
  const said: string[] = [];
  page.on("console", (m) => m.type() === "error" && said.push(m.text()));
  await open(page, 'load="eager"');
  await run(page).click();
  await expect(output(page)).toHaveAttribute("data-status", "ok");
  const frames = () => page.evaluate(() => document.querySelectorAll("iframe[title]").length);
  /** Runs the playground of a page that a script made, and says how long that took. */
  const again = async (id: string) => {
    await expect(page.locator(`#${id} .pg-run`)).toBeEnabled();
    return page.evaluate(async (name) => {
      const element = document.getElementById(name) as HTMLElement & {
        ready: Promise<{ run(): Promise<{ outputs: Record<string, { status: string }> }> }>;
      };
      const model = await element.ready;
      const began = performance.now();
      const { outputs } = await model.run();
      return { took: performance.now() - began, status: Object.values(outputs)[0]?.status };
    }, id);
  };
  const next = (id: string) =>
    page.evaluate((name) => {
      const body = document.createElement("body");
      const element = document.createElement("paidia-playground");
      for (const [key, value] of Object.entries({ language: "echo", base: "/", load: "eager" }))
        element.setAttribute(key, value);
      element.id = name;
      element.innerHTML = '<pre><code>echo "b"</code></pre>';
      body.append(element);
      document.body.replaceWith(body);
    }, id);
  await next("b");
  expect(await frames()).toBe(1);
  const warm = await again("b");
  expect(warm.status).toBe("ok");
  expect(warm.took).toBeLessThan(500);
  // One that takes the frame out as well.
  await page.evaluate(() => {
    for (const frame of document.querySelectorAll("iframe[title]")) frame.remove();
  });
  const anew = await again("b");
  expect(anew.status).toBe("ok");
  expect(anew.took).toBeLessThan(1_900);
  expect(said).toEqual([]);
});

test("a file that is gone from the server, and not one that nothing answers for, asks to load the page again", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await page.route(
    (url) => /\/chunks\/start-[^/]*\.js$/.test(url.pathname),
    (route) => route.fulfill({ status: 404, body: "" }),
  );
  await open(page, 'load="eager"');
  await run(page).click();
  await expect(
    page.locator("#a .pg > .pg-status-failed, #a .pg-output .pg-status").first(),
  ).toHaveText(
    "The page may have changed since you opened it. Copy your code first, then load the page again.",
  );
});

test("a Run whose package is slow says what it waits for, and Stop ends it", async ({ page }) => {
  let come = () => {};
  const slow = new Promise<void>((resolve) => {
    come = resolve;
  });
  await page.route(
    (url) => url.pathname.endsWith("/index.json"),
    async (route) => {
      await slow;
      await route.fallback();
    },
  );
  await open(page, 'load="eager"');
  await run(page).click();
  const stop = page.locator("#a .pg-stop");
  await expect(stop).toBeVisible();
  await expect(page.locator("#a [data-activity=busy], #a .pg-indicator").first()).toBeVisible();
  await stop.click();
  await expect(stop).toBeHidden();
  come();
  await expect(run(page)).toBeEnabled();
  await page.waitForTimeout(500);
  await expect(output(page)).not.toHaveAttribute("data-status", /ok|running/);
});

test("a browser that lacks what every playground needs is told apart, and fetches no language", async ({
  page,
}) => {
  await page.addInitScript(() => {
    delete (AbortSignal as { any?: unknown }).any;
  });
  const net = await refuse(page, /\/index\.json$/);
  await open(page, 'load="eager"');
  await expect(page.locator("#a .pg > .pg-status-failed")).toHaveText(
    "This browser is too old to run code on this page. Update it or use another one.",
  );
  expect(net.asked).toEqual([]);
});
