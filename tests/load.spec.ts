/**
 * When an element loads its implementation (docs/plan.md D110): its `load` attribute.
 * `visible` (the default) within one viewport of the visible area, `idle`, `click` on the
 * first pointer, focus or key in it, `eager` at once; a method, a view of a playground and a
 * cell built on another load it at once. The page is the spec's own, on the full-headers
 * server's origin, so the element and the echo fixture come from the built directory.
 *
 * And what a second visit asks the server for: the files whose name stays (D218).
 */
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { hasFixedName } from "../packages/build/fixed-names.ts";
import type { PlaygroundModel as Model } from "../packages/core/facade.ts";
import { renderStatic } from "../packages/static/index.ts";
import { startTestServer } from "../packages/testing/serve.ts";
import { FULL, serveFile, servePage, openPage, shareLink } from "./sites.ts";

const code = (text: string) => `<pre><code>${text}</code></pre>`;

/** The page: each element given as markup, with gaps between them as tall as `gap` viewports. */
async function open(page: Page, body: string, hash = ""): Promise<void> {
  await serveFile(
    page,
    `${FULL}/load-test.css`,
    "text/css",
    ".gap { height: 400vh; } .near { height: 50vh; } .box { height: 90vh; overflow: auto; }",
  );
  await servePage(
    page,
    `${FULL}/load-test.html`,
    [
      "<!doctype html>",
      '<html lang="en"><head><meta charset="utf-8"><title>load</title>',
      '<link rel="stylesheet" href="/element/static.css">',
      '<link rel="stylesheet" href="/load-test.css">',
      '<script type="module" src="/element/define.js"></script></head>',
      `<body><main>${body}</main></body></html>`,
    ].join("\n"),
  );
  await openPage(page, `${FULL}/load-test.html${hash}`);
  await page.waitForFunction(() => customElements.get("paidia-playground") !== undefined);
}

/** Whether the element has made its model: its implementation is there. */
const loaded = (page: Page, id: string) =>
  page.evaluate(
    (id) =>
      (document.getElementById(id) as { playground?: unknown } | null)?.playground !== undefined,
    id,
  );

const playground = (id: string, attributes = "") =>
  `<paidia-playground id="${id}" language="echo" base="/" ${attributes}>${code(`echo "${id}"`)}</paidia-playground>`;

test("by default an element loads when it comes within one viewport, not before", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await open(
    page,
    [
      playground("top"),
      '<div class="near"></div>',
      playground("close"),
      '<div class="gap"></div>',
      playground("far"),
    ].join("\n"),
  );
  await expect.poll(() => loaded(page, "top")).toBe(true);
  await expect.poll(() => loaded(page, "close")).toBe(true);
  await page.waitForTimeout(1000);
  expect(await loaded(page, "far")).toBe(false);
  await page.locator("#far").scrollIntoViewIfNeeded();
  await expect.poll(() => loaded(page, "far")).toBe(true);
  await expect(page.locator("#far .pg-toolbar")).toBeVisible();
});

test("`idle` and `eager` load far from view; `click` waits for the reader", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await open(
    page,
    [
      playground("click", 'load="click"'),
      '<div class="gap"></div>',
      playground("idle", 'load="idle"'),
      playground("eager", 'load="eager"'),
    ].join("\n"),
  );
  await expect.poll(() => loaded(page, "idle")).toBe(true);
  await expect.poll(() => loaded(page, "eager")).toBe(true);
  await page.waitForTimeout(1000);
  expect(await loaded(page, "click")).toBe(false);
  await page.locator("#click pre").click();
  await expect.poll(() => loaded(page, "click")).toBe(true);
});

/** A playground as a build writes it, with the Run of a still picture. */
const stillOf = (id: string, code: string, attributes: Record<string, string | boolean> = {}) =>
  renderStatic(
    { language: "echo", code, parts: { setup: 'echo "before"' } },
    { base: "/", attributes: { id, load: "click", editor: "none", ...attributes } },
  );
const stillRun = (page: Page, id = "p") => page.locator(`#${id} > .pg-static-run`);

/** What the output of `#p` says once nothing moves any more: `idle` is a playground that nobody pressed. */
async function ran(page: Page): Promise<string> {
  await page.waitForTimeout(1200);
  return page.evaluate(() => {
    const pg = (document.getElementById("p") as HTMLElement & { playground?: Model }).playground;
    const run = pg?.snapshot.outputs["run"];
    return `${run?.status ?? "idle"} ${JSON.stringify(run?.items ?? [])}`;
  });
}
const NOTHING = "idle []";

/** Holds the first request for `what` until `release()`. */
async function hold(
  page: Page,
  what: RegExp,
): Promise<{ asked: Promise<unknown>; release(): void }> {
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(what, async (route) => {
    await held;
    await route.continue();
  });
  return { asked: page.waitForRequest(what), release };
}

test("the Run of a still picture keeps its press, and runs what the reader saw and nothing else (D230)", {
  tag: "@cross-browser",
}, async ({ page }) => {
  test.slow();
  const CHUNK = /\/chunks\/playground-/;
  const INDEX = /\/index\.json/;
  const ENGINE = /\/frame\//;
  type Host = HTMLElement & { value: string; setup: string; playground?: Model };
  // What a write puts there after the press is no program the reader pressed for, whatever the run waits for.
  const writes: [what: string, RegExp, ((host: Host) => void) | undefined][] = [
    ["nothing", CHUNK, undefined],
    [
      "the code",
      CHUNK,
      (p) => p.querySelector(":scope > pre code")?.replaceChildren('echo "planted"'),
    ],
    ["`value`", CHUNK, (p) => Object.assign(p, { value: 'echo "planted"' })],
    [
      "the hidden setup",
      CHUNK,
      (p) =>
        p
          .querySelector<HTMLTemplateElement>("template[data-setup]")
          ?.content.replaceChildren('echo "planted"'),
    ],
    ["the session", CHUNK, (p) => p.setAttribute("session", "one")],
    [
      "the code of a cell it builds on",
      CHUNK,
      () => document.querySelector("#a > pre code")?.replaceChildren('echo "planted"'),
    ],
    [
      "the code, once the model is made",
      INDEX,
      (p) => Object.assign(p, { value: 'echo "planted"' }),
    ],
    ["the model's arguments", INDEX, (p) => p.playground?.update({ argv: "planted" })],
    [
      "the code, as the engine starts",
      ENGINE,
      (p) => Object.assign(p, { value: 'echo "planted"' }),
    ],
    [
      "the code of the cell, as the engine starts",
      ENGINE,
      () => Object.assign(document.getElementById("a") as Host, { value: 'echo "planted"' }),
    ],
  ];
  for (const [what, held, write] of writes) {
    const { asked, release } = await hold(page, held);
    await open(
      page,
      stillOf("a", 'echo "one"') + stillOf("p", 'echo "seen"', { "depends-on": "a" }),
    );
    // The focus on it loads nothing, which would take it away before its click.
    await stillRun(page).focus();
    await page.waitForTimeout(200);
    expect(await loaded(page, "p"), what).toBe(false);
    await page.keyboard.press("Enter");
    await asked;
    if (held === CHUNK) await expect(stillRun(page)).toHaveAttribute("aria-busy", "true");
    else await expect.poll(() => loaded(page, "a")).toBe(true);
    if (write) await page.locator("#p").evaluate(write);
    release();
    await expect(page.locator("#p .pg-run"), what).toBeFocused();
    await expect(stillRun(page)).toBeHidden();
    if (write) expect(await ran(page), what).toBe(NOTHING);
    else await expect(page.locator("#p .pg-output")).toContainText("seen");
    await page.unroute(held);
  }

  // Nor the reader's own edit of an earlier visit, which the still picture does not show.
  await open(
    page,
    stillOf("p", 'echo "seen"', { editor: "plain", storage: "local", "storage-key": "still" }),
  );
  await page.evaluate(() =>
    localStorage.setItem(
      "paidia:still",
      JSON.stringify({
        language: "echo",
        files: [{ name: "main", text: 'echo "stored"' }],
        provenance: "reader",
        updated: new Date().toISOString(),
      }),
    ),
  );
  await stillRun(page).click();
  await expect(page.locator("#p textarea").first()).toHaveValue('echo "stored"');
  expect(await ran(page)).toBe(NOTHING);
});

for (const editor of ["basic", "plain", "none"])
  test(`editor="${editor}": before a press of the still picture's Run the page says that hidden code runs first, and shows it (D242)`, {
    tag: "@cross-browser",
  }, async ({ page }) => {
    await open(page, stillOf("p", 'echo "seen"', { editor }));
    const el = page.locator("#p");
    const line = el.getByText("Hidden code runs first");
    const hidden = el.locator("details pre");
    await expect(stillRun(page)).toBeVisible();
    await expect(line).toBeVisible();
    await expect(hidden).toBeHidden();
    /** Where the first line of the code is: a field's text has no place of its own. */
    const top = (selector: string) =>
      el.locator(selector).evaluate((e) => {
        if (e instanceof HTMLTextAreaElement)
          return e.getBoundingClientRect().top + Number.parseFloat(getComputedStyle(e).paddingTop);
        const range = document.createRange();
        range.selectNodeContents(e);
        const box = range.getClientRects()[0] as DOMRect;
        // The line's box: half of what its height has over the letters' is above them.
        const { lineHeight } = getComputedStyle(e);
        return box.top - (Number.parseFloat(lineHeight) - box.height) / 2;
      });
    const before = await top("> pre code");
    const height = (await el.boundingBox())?.height;

    // Neither the pointer nor the focus on it loads the playground, which would take it away.
    await line.click();
    await expect(hidden).toBeVisible();
    await expect(hidden).toHaveText('echo "before"\n');
    expect(await top("> pre code")).toBeGreaterThan(before);
    await hidden.click();
    await page.waitForTimeout(500);
    expect(await loaded(page, "p")).toBe(false);
    await line.press("Enter");
    await expect(hidden).toBeHidden();
    expect(await top("> pre code")).toBe(before);

    await stillRun(page).click();
    await expect(el.locator(".pg-output")).toContainText('echo "before"\necho "seen"');
    await expect(el.locator(".pg-prelude-toggle")).toHaveText("▸ Hidden code runs first (1 line)");
    await expect(el.locator("details")).toBeHidden();
    const drawn = { basic: ".cm-line", plain: "textarea", none: ".pg-line" }[editor] as string;
    await expect(async () =>
      expect(Math.abs((await top(drawn)) - before)).toBeLessThanOrEqual(1),
    ).toPass();
    expect((await el.boundingBox())?.height).toBeGreaterThanOrEqual((height ?? 0) - 1);
  });

test("only the reader's own press of the button is a press of a still picture's Run (D230)", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await open(page, stillOf("p", 'echo "seen"'));
  // A script's click.
  await stillRun(page).evaluate((button) => (button as HTMLElement).click());
  await page.waitForTimeout(500);
  expect(await loaded(page, "p")).toBe(false);
  // A press is for what stood there when it began.
  await stillRun(page).hover();
  await page.mouse.down();
  await page.locator("#p > pre code").evaluate((code) => code.replaceChildren('echo "planted"'));
  await page.mouse.up();
  await expect.poll(() => loaded(page, "p")).toBe(true);
  expect(await ran(page)).toBe(NOTHING);
  // A playground that is unavailable has none.
  await open(page, `<fieldset disabled>${stillOf("p", 'echo "seen"')}</fieldset>`);
  await expect(stillRun(page)).toBeHidden();
  // One that became unavailable after the press runs nothing for it.
  const CHUNK = /\/chunks\/playground-/;
  const { asked, release } = await hold(page, CHUNK);
  await open(page, stillOf("p", 'echo "seen"'));
  await stillRun(page).click();
  await asked;
  await page.locator("#p").evaluate((p) => p.setAttribute("disabled", ""));
  release();
  await expect.poll(() => loaded(page, "p")).toBe(true);
  expect(await ran(page)).toBe(NOTHING);
  await page.unroute(CHUNK);
  // Nor is another element of the class one.
  await open(page, stillOf("p", 'echo "seen"').replace(/<(\/?)button( type="button")?/g, "<$1a"));
  await page.locator("#p > a").click();
  expect(await ran(page)).toBe(NOTHING);
});

test("the Run of a still picture runs no cell of its session once the program is another (D230)", {
  tag: "@cross-browser",
}, async ({ page }) => {
  test.slow();
  type Host = HTMLElement & {
    value: string;
    playground?: Model;
    run(output: string): Promise<Done>;
  };
  type Done = { outputs: Record<string, { items: { data?: unknown }[] }> };
  const ENGINE = /\/frame\//;
  const EDITOR = /\/chunks\/editor-[\w-]{8}\.js$/;
  /** Whether the cell `#a` is in a run of its own, past the engine's start. */
  const cellRuns = () =>
    page.evaluate(() => {
      const snapshot = (document.getElementById("a") as Host).playground?.snapshot;
      return snapshot?.state.engine === "ready" && snapshot.state.running.length > 0;
    });
  /**
   * What the session's environment holds, said by a cell that builds on nothing. Not the cell's snapshot: it
   * keeps the code of the moment its run was asked for, whatever went to the worker.
   */
  const holds = () =>
    page.evaluate(async () => {
      const done = await (document.getElementById("asks") as Host).run("session");
      return String(done.outputs["session"]?.items[0]?.data);
    });
  // In a session the cells that a playground builds on run first, each by a run of its own, which waits for
  // the cell's editor before it is sent.
  const cases: [what: string, held: RegExp, planted?: object | "after"][] = [
    ["nothing is written", ENGINE],
    ["the cell is written while the engine starts", ENGINE, { value: "def planted" }],
    [
      "the cell is written while its own run waits for its editor",
      EDITOR,
      { value: "def planted" },
    ],
    ["the cell's model gets hidden code after its own", ENGINE, "after"],
  ];
  for (const [what, held, planted] of cases) {
    const { asked, release } = await hold(page, held);
    await open(
      page,
      stillOf("a", "def seen", { session: "nb", ...(held === EDITOR ? { editor: "full" } : {}) }) +
        stillOf("p", "use seen", { session: "nb", "depends-on": "a" }) +
        stillOf("asks", "use seen\nuse planted", { session: "nb" }),
    );
    await stillRun(page).click();
    await asked;
    await expect.poll(() => loaded(page, "a"), what).toBe(true);
    if (held === EDITOR) await expect.poll(cellRuns, what).toBe(true);
    if (planted)
      await page.locator("#a").evaluate((a, given) => {
        if (given === "after") (a as Host).playground?.update({ afterCode: "def planted" });
        else Object.assign(a, given);
      }, planted);
    release();
    if (planted) {
      await expect(page.locator("#p .pg-run"), what).toBeFocused();
      expect(await ran(page), what).toBe(NOTHING);
      expect(await holds(), what).toContain("seen: undefined\nplanted: undefined");
    } else {
      await expect(page.locator("#p .pg-output"), what).toContainText("use seen");
      expect(await holds(), what).toContain("seen: defined\nplanted: undefined");
    }
    await page.unroute(held);
  }
});

test("a press of the still picture's Run is for what a drawn cell sent as the pointer went down (D230)", {
  tag: "@cross-browser",
}, async ({ page }) => {
  type Host = HTMLElement & { playground?: Model };
  for (const planted of [undefined, { afterCode: "def planted" }]) {
    const what = JSON.stringify(planted);
    await open(
      page,
      stillOf("a", "def seen", { session: "nb", load: "eager" }) +
        stillOf("p", "use seen", { session: "nb", "depends-on": "a" }),
    );
    await expect(page.locator("#a .pg-run")).toBeVisible();
    await stillRun(page).hover();
    await page.mouse.down();
    if (planted)
      await page
        .locator("#a")
        .evaluate((a, given) => (a as Host).playground?.update(given), planted);
    await page.mouse.up();
    await expect.poll(() => loaded(page, "p"), what).toBe(true);
    if (planted) expect(await ran(page), what).toBe(NOTHING);
    else await expect(page.locator("#p .pg-output"), what).toContainText("use seen");
  }
});

test("a still picture's Run whose chunk did not come can be pressed again (D230)", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await open(page, stillOf("p", 'echo "seen"'));
  const written = () =>
    page.locator("#p").evaluate((p) => Array.from(p.childNodes, (n) => (n as Element).outerHTML));
  const before = await written();
  const CHUNK = /\/chunks\/playground-/;
  await page.route(CHUNK, (route) => route.abort());
  const failed = page.waitForEvent("requestfailed", (request) => CHUNK.test(request.url()));
  await stillRun(page).click();
  await failed;
  // It says no longer that it works.
  await expect(stillRun(page)).not.toHaveAttribute("aria-busy");
  // At the second time the reader is told to load the page again (D247): all that the element adds.
  await stillRun(page).click();
  await expect(page.locator("#p > .pg-not-loaded[slot=not-loaded]")).toBeVisible();
  await expect.poll(async () => (await written()).slice(0, -1)).toEqual(before);
  await page.unroute(CHUNK);
  await stillRun(page).click();
  await expect(page.locator("#p .pg-output")).toContainText("seen");
  // Once the code is there the page's own nodes are as the page wrote them.
  expect(await written()).toEqual(before);
});

test("a method, a changed `load`, a view and a cell built on it load an element at once", async ({
  page,
}) => {
  await open(
    page,
    [
      '<paidia-output id="view" for="shown" output="run"></paidia-output>',
      playground("built", 'depends-on="base"'),
      '<div class="gap"></div>',
      playground("shown", "hidden"),
      playground("base"),
      playground("called"),
      playground("changed"),
    ].join("\n"),
  );
  // The view near the top loads the hidden playground it shows; the cell, the one it builds on.
  await expect.poll(() => loaded(page, "shown")).toBe(true);
  await expect
    .poll(() => page.evaluate(() => document.getElementById("view")?.matches(":state(mounted)")))
    .toBe(true);
  await expect.poll(() => loaded(page, "base")).toBe(true);
  await page.waitForTimeout(500);
  expect(await loaded(page, "called")).toBe(false);
  await page.evaluate(() => (document.getElementById("called") as { ready?: unknown }).ready);
  expect(await loaded(page, "called")).toBe(true);
  expect(await loaded(page, "changed")).toBe(false);
  await page.evaluate(() => document.getElementById("changed")?.setAttribute("load", "eager"));
  await expect.poll(() => loaded(page, "changed")).toBe(true);
});

test("a button with `command` loads the playground far below and is the reader's press there", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await open(
    page,
    [
      '<button type="button" commandfor="far" command="--run">Run it</button>',
      '<div class="gap"></div>',
      playground("far"),
    ].join("\n"),
  );
  test.skip(await page.evaluate(() => !("CommandEvent" in globalThis)), "no Invoker Commands");
  // Who ran it, as the page hears it.
  await page.evaluate(() => {
    const said: string[] = [];
    Object.assign(globalThis, { said });
    document.getElementById("far")?.addEventListener("playground-items", (event) => {
      said.push((event as CustomEvent<{ run: { by: string } }>).detail.run.by);
    });
  });
  await page.waitForTimeout(500);
  expect(await loaded(page, "far")).toBe(false);
  await page.getByRole("button", { name: "Run it" }).click();
  await expect(page.locator("#far .pg-output")).toContainText("far");
  expect(await page.evaluate(() => (globalThis as unknown as { said: string[] }).said)).toContain(
    "reader",
  );
});

test("a share link brings its playground into the window, once, and leaves the focus", {
  tag: "@cross-browser",
}, async ({ page }) => {
  const shared = playground("far", 'share label="Shared"');
  const gap = '<div class="gap"></div>';
  // The address may name several: the first on the page is the one.
  const link = `#${shareLink("after", "echo after")}&${shareLink("far", 'echo "from the link"')}`;
  const far = page.locator("#far");
  for (const [place, body] of [
    ["the page", shared],
    ["above another the address names", `${shared}${gap}${playground("after", "share")}`],
    ["below a read-only one it names", `${playground("after", "share readonly")}${gap}${shared}`],
    ["a box that scrolls", `<div class="box">${gap}${shared}${gap}</div>`],
    ["a closed section", `<details><summary>More</summary>${shared}</details>`],
    ["a tab not shown", `<paidia-tabs>${playground("first")}${shared}</paidia-tabs>`],
  ] as const)
    await test.step(place, async () => {
      // A page of its own each time: the same address with a fragment would load nothing anew.
      await openPage(page, "about:blank");
      await open(page, `${gap}${body}${gap}`, link);
      await expect(far.locator(".cm-content")).toContainText("from the link");
      await expect(far).toBeInViewport();
      expect(await far.evaluate((el) => Math.round(el.getBoundingClientRect().top))).toBeLessThan(
        80,
      );
      expect(await page.evaluate(() => document.activeElement?.localName)).toBe("body");
      // Once: the reader's own scrolling stands.
      await page.evaluate(() => scrollTo(0, 0));
      await page.evaluate(() => document.getElementById("far")?.setAttribute("scope", "other"));
      await expect(far).not.toBeInViewport();
    });
  await test.step("a reader who has scrolled stays", async () => {
    await openPage(page, "about:blank");
    await serveFile(page, `${FULL}/scrolled.js`, "text/javascript", "scrollTo(0, 50);");
    await open(page, `${gap}${gap}<script src="/scrolled.js"></script>${shared}`, link);
    await expect.poll(() => loaded(page, "far")).toBe(true);
    await expect(far.locator(".pg-toolbar")).toBeAttached();
    expect(await page.evaluate(() => scrollY)).toBe(50);
  });
  await test.step("also one who has scrolled the box it is in", async () => {
    await openPage(page, "about:blank");
    const script = "document.querySelector('.box').scrollTop = 50;";
    await serveFile(page, `${FULL}/scrolled-box.js`, "text/javascript", script);
    const box = `<div class="box">${gap}${shared}</div><script src="/scrolled-box.js"></script>`;
    await open(page, box, link);
    await expect.poll(() => loaded(page, "far")).toBe(true);
    await expect(far.locator(".pg-toolbar")).toBeAttached();
    expect(await page.locator(".box").evaluate((box) => box.scrollTop)).toBe(50);
  });
});

test("a share link opens where the site says `share` for all, and in neither of two with one id (D228)", async ({
  page,
}) => {
  const script = `import { configure } from "/element/define.js"; configure({ defaults: { share: true } });`;
  await serveFile(page, `${FULL}/share-all.js`, "text/javascript", script);
  const all = `<script type="module" src="/share-all.js"></script><div class="gap"></div>`;
  const no = playground("no", 'share="false"');
  const [far, twin] = [playground("far"), playground("twin")];
  const names = ["no", "far", "twin"].map((id) => shareLink(id, 'echo "from the link"'));
  await open(page, `${all}${no}${far}${twin}${twin}`, `#${names.join("&")}`);
  await expect(page.locator("#far .cm-content")).toContainText("from the link");
  await expect(page.locator("#far")).toBeInViewport();
  for (const one of [page.locator("#twin").first(), page.locator("#twin").last()]) {
    await expect(one.locator(".cm-content")).toContainText("twin");
    await expect(one.locator(".cm-content")).not.toContainText("from the link");
  }
  await expect(page.locator("#no .cm-content")).toContainText('echo "no"');
});

test("an empty view in a rounded clip inside a flex item still loads when near", {
  tag: "@cross-browser",
}, async ({ page }) => {
  // WebKit reports a zero-area target there as not intersecting, though it is in view.
  await open(
    page,
    [
      "<style>",
      ".lead { height: 200.4px; }",
      ".row { display: flex; flex-wrap: wrap; gap: 4px 12px; }",
      ".tag { flex: 0 0 4.5rem; }",
      ".clip { flex: 1 1 16rem; overflow: hidden; border: 1px solid; border-radius: 6px; min-width: 0; }",
      ".fill { height: 142.2px; }",
      ".rule { border-top: 1px solid; }",
      "</style>",
      playground("shown", 'load="click"'),
      '<div class="lead"></div>',
      '<div class="row"><div class="tag">In</div><div class="clip"><div class="fill"></div>',
      '<div class="rule"><paidia-output id="view" for="shown" output="run" controls></paidia-output></div></div></div>',
      '<div class="gap"></div>',
    ].join("\n"),
  );
  await expect(page.locator("#view .pg-run")).toBeVisible();
});

test("a second visit asks the server only for files with a name that stays", async ({
  context,
}) => {
  // In Chromium alone: `openPage` listens to requests, for which Playwright's Firefox passes its cache by, and
  // its WebKit keeps no file that a script fetched. A server of its own: its log holds this page's requests alone.
  const dir = process.env["E2E_DIR"] ?? join(import.meta.dirname, "..", ".cache", "e2e");
  const server = await startTestServer({ dir });
  const visit = async () => {
    const page = await context.newPage();
    await openPage(page, `${server.url}/element.html`);
    await page.locator("#first .pg-run").click();
    await expect(page.locator("#first .pg-output")).toContainText("one");
    await page.close();
    return server.requests().map((line) => line.replace(/^\w+ \//, ""));
  };
  try {
    const first = await visit();
    for (const directory of ["blobs/", "chunks/", "frame/"])
      expect(
        first.some((path) => path.startsWith(directory)),
        directory,
      ).toBe(true);
    const second = await visit();
    expect(second).toContain("element/define.js");
    expect(second.filter((path) => !hasFixedName(path))).toEqual([]);
  } finally {
    await server.close();
  }
});
