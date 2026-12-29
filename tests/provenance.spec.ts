/**
 * Where a package and a cell come from decides where they run (docs/plan.md D115, D109 rows 7
 * and 9), on a default page and on one with a `network` list. A package from a directory the
 * page did not list is foreign: the default frame (never the network list's), no grammar fetched.
 * A cell that builds on a foreign cell is foreign as a whole: it runs only on the reader's press,
 * in an engine of its own at the default, beside the site's own engine for its own cells. A link's
 * text the reader edited is stored as foreign and read back foreign, after a reload without it;
 * so is one that the reader's undo, or the site itself, brought back after the site's own text took
 * its place.
 */
import { FULL, NETWORK_FULL, serveFile, servePage, shareLink, openPage } from "./sites.ts";
import { expect, type Page, test } from "@playwright/test";

const SITES = { "a default page": FULL, "a page with sandbox.network": NETWORK_FULL } as const;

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

const frames = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll("iframe")].map((f) => f.getAttribute("src") ?? ""),
  );

/** What the site's own `run()` of the playground `id` comes to. */
const siteRun = (page: Page, id: string) =>
  page.evaluate(async (id) => {
    const el = document.getElementById(id) as HTMLElement & {
      run(output?: string, options?: unknown): Promise<unknown>;
    };
    try {
      await el.run("run", { by: "site" });
      return "ran";
    } catch (e) {
      return (e as { code?: string }).code ?? (e as Error).name;
    }
  }, id);

for (const [mode, site] of Object.entries(SITES)) {
  test.describe(mode, () => {
    test("a package from a directory nobody listed runs in the default frame, its grammar never fetched", {
      tag: "@cross-browser",
    }, async ({ page }) => {
      const grammars: string[] = [];
      page.on("request", (request) => {
        const path = new URL(request.url()).pathname;
        if (path.startsWith("/chat/paidia/") && path.endsWith(".tmLanguage.json"))
          grammars.push(path);
      });
      await openPage(page, `${site}/provenance.html`);
      await expect(page.locator("#alt .pg-toolbar")).toBeVisible();
      await page.locator("#alt .pg-run").click();
      await expect(page.locator("#alt .pg-output")).toContainText('echo "alt"');
      const sources = await frames(page);
      expect(sources).toHaveLength(1);
      expect(sources[0]).not.toContain("/frame/network/");
      expect(grammars).toEqual([]);
      // Nothing of the code is coloured: the foreign package's grammar is empty.
      expect(
        await page.locator("#alt .cm-content [class*='tok'], #alt .cm-content span[style]").count(),
      ).toBe(0);
    });

    test("a cell that builds on a foreign cell is foreign: a press admits it, in an engine of its own", {
      tag: "@cross-browser",
    }, async ({ page }) => {
      await openPage(page, `${site}/provenance.html`);
      const link = await payload(page, 'echo "from the link"');
      await page.goto("about:blank");
      await openPage(page, `${site}/provenance.html#pg.fc=${link}`);
      await expect(page.locator("#fc .cm-content")).toContainText("from the link");
      await expect(page.locator("#pc .pg-toolbar")).toBeVisible();
      // The site's own call is refused: the chain's most foreign part decides.
      expect(await siteRun(page, "pc")).toBe("foreign-code");
      expect(await frames(page)).toEqual([]);
      // The reader's press runs the chain, in the default frame.
      await page.locator("#pc .pg-run").click();
      await expect(page.locator("#pc .pg-output")).toContainText('echo "from the link"');
      await expect(page.locator("#pc .pg-output")).toContainText('echo "pc"');
      const foreign = await frames(page);
      expect(foreign).toHaveLength(1);
      expect(foreign[0]).not.toContain("/frame/network/");
      // The site's own cell runs in an engine of its own, beside it.
      await page.locator("#own .pg-run").click();
      await expect(page.locator("#own .pg-output")).toContainText('echo "own"');
      const all = await frames(page);
      expect(all).toHaveLength(2);
      expect(new Set(all).size).toBe(site === NETWORK_FULL ? 2 : 1);
      expect(all.filter((s) => s.includes("/frame/network/"))).toHaveLength(
        site === NETWORK_FULL ? 1 : 0,
      );
    });
  });
}

test("a link's text the reader edited is stored foreign: after a reload without the link, the site's run() is refused", {
  tag: "@cross-browser",
}, async ({ page }) => {
  // Tall enough for every playground of the page to be seen, so each asks for its editor.
  await page.setViewportSize({ width: 1280, height: 2400 });
  await openPage(page, `${FULL}/provenance.html`);
  const link = await payload(page, 'echo "from the link"');
  await page.goto("about:blank");
  await openPage(page, `${FULL}/provenance.html#pg.kept=${link}`);
  const editor = page.locator("#kept .cm-content");
  await expect(editor).toContainText("from the link");
  await editor.click();
  await page.keyboard.press("Control+End");
  await page.keyboard.type(" again");
  const stored = () => page.evaluate(() => localStorage.getItem("paidia:provenance-kept") ?? "");
  await expect.poll(stored).toContain("again");
  expect(JSON.parse(await stored())).toMatchObject({ provenance: "foreign" });
  await page.goto("about:blank");
  await openPage(page, `${FULL}/provenance.html`);
  await expect(editor).toContainText('echo "from the link" again');
  expect(await siteRun(page, "kept")).toBe("foreign-code");
  expect(await frames(page)).toEqual([]);
});

for (const rung of ["full", "plain"])
  test(`a link's text that the reader's undo or redo brings back is foreign again and stored foreign, on ${rung}`, {
    tag: "@cross-browser",
  }, async ({ page, browserName }) => {
    const url = `${FULL}/undo.html`;
    await servePage(
      page,
      url,
      [
        "<!doctype html>",
        '<html lang="en"><head><meta charset="utf-8"><title>undo</title>',
        '<script type="module" src="/element/define.js"></script></head>',
        `<body><main><paidia-playground id="p" language="echo" base="/" editor="${rung}" share storage="local" storage-key="undo">`,
        '<pre><code>echo "ours"</code></pre></paidia-playground></main></body></html>',
      ].join("\n"),
    );
    /** The code and who wrote it, as the page reads them; `code` first sets the site's own, or a stranger's. */
    const now = (code?: string, provenance: "site" | "foreign" = "site") =>
      page.evaluate(
        async ([code, provenance]) => {
          type Pg = {
            code: string;
            provenance: string;
            loadText(text: string, options: { provenance: string }): void;
          };
          const el = document.getElementById("p") as unknown as { ready: Promise<Pg> };
          const pg = await el.ready;
          if (code !== undefined && provenance === "foreign") pg.loadText(code, { provenance });
          else if (code !== undefined) pg.code = code;
          return `${pg.provenance}: ${pg.code}`;
        },
        [code, provenance] as const,
      );
    const editor = page.locator(rung === "plain" ? "#p textarea" : "#p .cm-content");
    const press = async (...keys: string[]) => {
      await editor.click();
      for (const key of keys) await page.keyboard.press(key);
    };
    /** The reader types at the end of the code and undoes it. */
    const typeAndUndo = async () => {
      await press("ControlOrMeta+End");
      await page.keyboard.type("1");
      await press("ControlOrMeta+z");
    };
    await openPage(page, url);
    // A redo is not typing: what the reader admitted by their press does not carry to its text.
    // WebKit's field has no redo left after a run.
    if (rung === "plain" && browserName !== "webkit") {
      await now('echo "theirs"', "foreign");
      await typeAndUndo();
      await press("ControlOrMeta+Enter");
      await expect(page.locator("#p .pg-output")).toContainText('echo "theirs"');
      expect(await siteRun(page, "p")).toBe("ran");
      await press("ControlOrMeta+Shift+z");
      expect(await now()).toBe('foreign: echo "theirs"1');
      expect(await siteRun(page, "p")).toBe("foreign-code");
    }
    const link = await payload(page, 'echo "from the link"');
    await page.goto("about:blank");
    await openPage(page, `${url}#pg.p=${link}`);
    await expect.poll(() => now()).toBe('foreign: echo "from the link"');
    // What the first visit kept: the page would ask which of the two programs to keep.
    await page.evaluate(() => localStorage.clear());
    if (rung === "full") {
      // Reset is a step of the editor's own; it empties a field's history.
      await editor.click();
      await page.locator("#p .pg-reset").click();
      await expect.poll(() => now()).toBe('site: echo "ours"');
      // The undo of what the reader typed since is theirs; the next one goes back past Reset.
      await typeAndUndo();
      expect(await now()).toBe('reader: echo "ours"');
      expect(await siteRun(page, "p")).toBe("ran");
      await press("ControlOrMeta+z");
      expect(await now()).toBe('foreign: echo "from the link"');
      expect(await siteRun(page, "p")).toBe("foreign-code");
      // What the reader undid before the site's text came: a field keeps no redo then.
      await typeAndUndo();
      expect(await now('echo "ours"')).toBe('site: echo "ours"');
      await press("ControlOrMeta+Shift+z");
      expect(await now()).toBe('foreign: echo "ours"1');
      await now('echo "from the link"', "foreign");
    }
    // What the reader deleted before the site's text came, back beside it.
    await press("ControlOrMeta+a", "Delete");
    expect(await now('echo "ours"')).toBe('site: echo "ours"');
    await press("ControlOrMeta+z");
    // Firefox's field forgets its history when the site sets its text: nothing comes back there.
    if (rung === "plain" && browserName === "firefox" && (await now()).startsWith("site: ")) return;
    expect(await now()).toBe('foreign: echo "ours"echo "from the link"');
    expect(await siteRun(page, "p")).toBe("foreign-code");
    await expect
      .poll(() => page.evaluate(() => localStorage.getItem("paidia:undo") ?? ""))
      .toContain('"provenance":"foreign"');
    await page.goto("about:blank");
    await openPage(page, url);
    await expect.poll(() => now()).toMatch(/^foreign: .*echo "from the link"$/);
    expect(await siteRun(page, "p")).toBe("foreign-code");
    expect(await frames(page)).toEqual([]);
  });

test("a stranger's program beside the code makes a stranger's of what has it: a press alone runs it, at the default (D262)", async ({
  page,
}) => {
  const url = `${NETWORK_FULL}/beside.html`;
  await servePage(
    page,
    url,
    [
      "<!doctype html>",
      '<html lang="en"><head><meta charset="utf-8"><title>beside</title>',
      '<script type="module" src="/element/sandbox.js"></script></head><body><main>',
      '<paidia-playground id="a" language="echo" base="/" share><pre><code>ours</code></pre></paidia-playground>',
      '<paidia-playground id="b" language="echo" base="/" notes><pre><code>include a.echo</code></pre>',
      '<template data-file="a.echo" data-from="a"></template></paidia-playground></main></body></html>',
    ].join("\n"),
  );
  const output = page.locator("#b .pg-output");
  await openPage(page, url);
  expect(await siteRun(page, "b")).toBe("ran");
  await expect(output).toContainText("[file a.echo: 4]");
  expect((await frames(page)).join()).toContain("/frame/network/");

  await page.goto("about:blank");
  await openPage(page, `${url}#${shareLink("a", "from the link")}`);
  await expect(page.locator("#a .cm-content")).toHaveText("from the link");
  expect(await siteRun(page, "b")).toBe("foreign-code");
  await page.locator("#b .pg-run").click();
  await expect(output).toContainText("[file a.echo: 13]");
  expect((await frames(page)).join()).not.toContain("/frame/network/");
});

test("a link's text that the site sets again stays foreign over another language, as the element's children and while it has no playground", async ({
  page,
}) => {
  const url = `${FULL}/tabs.html`;
  await servePage(
    page,
    url,
    [
      "<!doctype html>",
      '<html lang="en"><head><meta charset="utf-8"><title>tabs</title>',
      '<script type="module" src="/element/define.js"></script></head>',
      '<body><main><paidia-playground id="p" language="echo" base="/" share>',
      '<pre><code>echo "ours"</code></pre></paidia-playground></main></body></html>',
    ].join("\n"),
  );
  type El = HTMLElement & {
    value: string;
    playground: object | undefined;
    ready: Promise<{
      code: string;
      provenance: string;
      applyChanges(changes: { from: number; to: number; insert: string }[]): void;
    }>;
  };
  /** The code and who wrote it, after the site's script wrote `value` and then `language`. */
  const now = (value?: string, language?: string) =>
    page.evaluate(
      async ([value, language]) => {
        const el = document.getElementById("p") as El;
        if (value !== undefined) el.value = value;
        if (language !== undefined) el.setAttribute("language", language);
        const pg = await el.ready;
        return `${pg.provenance}: ${pg.code}`;
      },
      [value, language] as const,
    );
  // With a line break at the end, as most programs have.
  const theirs = 'echo "from the link"\n';
  await page.clock.install();
  await openPage(page, url);
  const link = await payload(page, theirs);
  await page.goto("about:blank");
  await openPage(page, `${url}#pg.p=${link}`);
  await expect.poll(() => now()).toBe(`foreign: ${theirs}`);

  await test.step("a tab in another language, and back", async () => {
    expect(await now("b", "links")).toBe("site: b");
    expect(await now(theirs)).toBe(`foreign: ${theirs}`);
    expect(await now("b", "echo")).toBe("site: b");
    expect(await now(theirs, "links")).toBe(`foreign: ${theirs}`);
  });

  await test.step("written into the element's children, as a framework draws what it read", async () => {
    const children = (text: string) =>
      page.evaluate((text) => {
        const code = document.querySelector("#p code");
        if (code) code.textContent = text;
      }, text);
    await children("c\n");
    expect(await now()).toBe("site: c");
    // The one line break that a `<pre>` ends with is no line of the code.
    await children(theirs);
    expect(await now()).toBe(`foreign: ${theirs.trimEnd()}`);
    expect(await siteRun(page, "p")).toBe("foreign-code");
    expect(await now(theirs)).toBe(`foreign: ${theirs}`);
  });

  await test.step("set while the element is out of the page and has no playground", async () => {
    // Out for longer than it keeps its playground, then `values` in turn, then back.
    const away = async (...values: string[]) => {
      const el = await page.evaluateHandle(async () => {
        const el = document.getElementById("p") as El;
        el.remove();
        // The time it keeps its playground for starts in the next task.
        await new Promise((resolve) => setTimeout(resolve, 0));
        return el;
      });
      // The clock jumps, and does not run: the frame would have none of that time to answer in (D231).
      await page.clock.fastForward(31_000);
      expect(await el.evaluate((el) => el.playground === undefined)).toBe(true);
      await el.evaluate((el, values) => {
        for (const value of values) el.value = value;
        document.querySelector("main")?.append(el);
      }, values);
      return now();
    };
    // Another writer's change: a text the site never gave.
    await page.evaluate(async () => {
      const pg = await (document.getElementById("p") as El).ready;
      pg.applyChanges([{ from: 0, to: 0, insert: "x " }]);
    });
    expect(await away("c")).toBe("site: c");
    expect(await now(`x ${theirs}`)).toBe(`foreign: x ${theirs}`);
    expect(await now("c")).toBe("site: c");
    expect(await away("c", theirs)).toBe(`foreign: ${theirs}`);
    expect(await siteRun(page, "p")).toBe("foreign-code");
  });
});

/**
 * A site's own Run buttons as `docs/sandbox.md` and `docs/sites.md` draw them, their markup and
 * script copied from there (`pg`, `translator` and `button` are what the docs leave to the site).
 */
const OWN_RUN = [
  "<!doctype html>",
  '<html lang="en"><head><meta charset="utf-8"><title>own run</title>',
  '<link rel="stylesheet" href="/element/static.css">',
  '<script type="module" src="/element/define.js"></script>',
  '<script type="module" src="/own-run.js"></script></head>',
  "<body><main>",
  '<paidia-playground id="p" language="echo" base="/"><pre><code>page</code></pre></paidia-playground>',
  '<button id="site-run" type="button" data-pg-act="run">Run</button>',
  '<paidia-control for="p" name="run"><button type="button">Run</button></paidia-control>',
  '<button type="button" commandfor="p" command="--run">Run</button>',
  '<button id="my-run" type="button">Run</button>',
  "</main></body></html>",
].join("\n");

const OWN_RUN_SCRIPT = `import { control } from "/element/controls.js";
const translator = (key) => key;
{
  const pg = document.getElementById("p");
  const button = document.getElementById("site-run");
  button.addEventListener("click", (event) => pg.run(undefined, { by: event }));
}
const pg = await document.getElementById("p").ready;
const button = document.querySelector("#my-run");  // <button id="my-run" type="button">
const run = control(pg, "run");     // also stop, reset, activate, refresh, keymap, edit, examples
const draw = () => {
  const state = run.state(translator);
  button.textContent = state.label;
  button.disabled = state.disabled ?? false;
  button.setAttribute("aria-busy", String(state.busy ?? false));
  // The act makes the press the reader's Run, also of code from a link.
  if (state.act) button.dataset.pgAct = state.act;
  else delete button.dataset.pgAct;
};
run.subscribe(draw);
draw();
button.onclick = (event) => run.press(event);
`;

test("every Run of a site's own that the docs draw runs a document from a link on the reader's press", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await serveFile(page, `${FULL}/own-run.js`, "text/javascript", OWN_RUN_SCRIPT);
  await servePage(page, `${FULL}/own-run.html`, OWN_RUN);
  await openPage(page, `${FULL}/own-run.html`);
  const p = page.locator("#p");
  await expect(p.locator(".pg-toolbar")).toBeVisible();
  const buttons = {
    "a handler's event (sandbox.md)": page.locator("#site-run"),
    "in <paidia-control name=run> (sites.md)": page.locator("paidia-control button"),
    'command="--run" (sites.md)': page.locator("[command]"),
    "control(pg, 'run') drawn in script (sites.md)": page.locator("#my-run"),
  };
  for (const [name, button] of Object.entries(buttons))
    await test.step(name, async () => {
      const text = `echo "from a link, ${name}"`;
      await p.evaluate(async (el, text) => {
        type Pg = { loadText(text: string, options: { provenance: "foreign" }): void };
        (await (el as unknown as { ready: Promise<Pg> }).ready).loadText(text, {
          provenance: "foreign",
        });
      }, text);
      await expect(p.locator(".cm-content")).toContainText(text);
      await expect(button).toBeEnabled();
      await button.click();
      await expect(p.locator(".pg-output")).toContainText(text);
    });
});
