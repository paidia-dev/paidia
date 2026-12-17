/**
 * The reader's action in real browsers (docs/plan.md D115, D109 row 6): a document that came
 * from a link runs only on a trusted press of a control that names the act. Every forgery below
 * is a page's script trying to pass for the reader; none may start an engine (no frame). The
 * positives are real presses made by the browser (Playwright's input is trusted).
 */
import type * as Controls from "../packages/core/controls/index.ts";
import { FULL } from "./sites.ts";
import { expect, type Page, test } from "@playwright/test";

const SITE = FULL;

async function link(page: Page, id: string, text: string): Promise<string> {
  const fragment = await page.evaluate(async (code) => {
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
  return `pg.${id}=${fragment}`;
}

async function open(page: Page): Promise<void> {
  await page.goto(`${SITE}/reader.html`);
  const a = await link(page, "a", "echo from a");
  const b = await link(page, "b", "echo from b");
  await page.goto("about:blank");
  await page.goto(`${SITE}/reader.html#${a}&${b}`);
  await expect(page.locator("#a .cm-content")).toContainText("echo from a");
  await expect(page.locator("#b .cm-content")).toContainText("echo from b");
}

/** The model an element gives (`ready`). */
type Pg = Parameters<typeof Controls.acknowledgement>[0];

type El = HTMLElement & { run(output?: string, options?: unknown): Promise<unknown> };

/** Calls `run` on #a with `by` made in the page; resolves to "ran" or the error's code. */
async function runWith(page: Page, make: string): Promise<string> {
  return page.evaluate(async (source) => {
    const el = document.getElementById("a") as El;
    const by = new Function("document", "window", `return (${source})`)(document, window);
    try {
      await el.run("run", { by });
      return "ran";
    } catch (e) {
      return (e as { code?: string }).code ?? (e as Error).name;
    }
  }, make);
}

const forgeries: Record<string, string> = {
  "an object made from Event.prototype": "Object.create(Event.prototype)",
  "a Proxy of a real event": "new Proxy(new Event('click'), {})",
  "a forged nativeEvent":
    "({ nativeEvent: { isTrusted: true, type: 'click', timeStamp: performance.now() } })",
  "a plain object that looks like a click":
    "({ isTrusted: true, type: 'click', timeStamp: performance.now() })",
  "a synthetic click event": "new MouseEvent('click', { bubbles: true })",
  "a string": "'reader'",
  "a repeating Enter": "new KeyboardEvent('keydown', { key: 'Enter', repeat: true })",
  "an Enter during composition":
    "new KeyboardEvent('keydown', { key: 'Enter', isComposing: true })",
};

test.describe("a document from a link", () => {
  for (const [name, make] of Object.entries(forgeries)) {
    test(`is not run for ${name}`, { tag: "@cross-browser" }, async ({ page }) => {
      await open(page);
      expect(await runWith(page, make)).not.toBe("ran");
      expect(await page.locator("iframe").count()).toBe(0);
    });
  }

  test("is not run by a synthetic click() on Run, nor on a neutral button", {
    tag: "@cross-browser",
  }, async ({ page }) => {
    await open(page);
    await page.evaluate(() => {
      document.getElementById("a")?.shadowRoot?.querySelector<HTMLElement>(".pg-run")?.click();
      (document.getElementById("neutral") as HTMLElement).click();
      document.getElementById("site-run")?.click();
    });
    await page.waitForTimeout(500);
    expect(await page.locator("iframe").count()).toBe(0);
  });

  test("is not run by a synthetic command event", { tag: "@cross-browser" }, async ({ page }) => {
    await open(page);
    await page.evaluate(() => {
      const button = document.getElementById("site-run") as HTMLElement;
      const CommandCtor = (
        globalThis as unknown as { CommandEvent?: new (t: string, i: unknown) => Event }
      ).CommandEvent;
      if (CommandCtor)
        document
          .getElementById("a")
          ?.dispatchEvent(new CommandCtor("command", { command: "--run", source: button }));
    });
    await page.waitForTimeout(500);
    expect(await page.locator("iframe").count()).toBe(0);
  });

  test("is not run by a real press that names no act", { tag: "@cross-browser" }, async ({
    page,
  }) => {
    await open(page);
    await page.locator("#neutral").click();
    await page.evaluate(() => {
      document
        .getElementById("neutral")
        ?.addEventListener(
          "click",
          (event) =>
            void (document.getElementById("a") as El).run("run", { by: event }).catch(() => {}),
          { once: true },
        );
    });
    await page.locator("#neutral").click();
    await page.waitForTimeout(500);
    expect(await page.locator("iframe").count()).toBe(0);
  });

  test("is not run for an event older than 5 s", { tag: "@cross-browser" }, async ({ page }) => {
    await open(page);
    const commands = await page.evaluate(() => "CommandEvent" in window);
    await page.evaluate(() => {
      const w = window as unknown as { held: Event; command?: Event };
      document.getElementById("neutral")?.addEventListener("click", (event) => {
        w.held = event;
      });
      // A `commandfor` button whose command the kernel judged as it was dispatched (D153).
      const hold = document.createElement("button");
      hold.id = "hold";
      hold.type = "button";
      hold.textContent = "Hold";
      hold.setAttribute("commandfor", "neutral");
      hold.setAttribute("command", "--acme-hold");
      document.querySelector("main")?.append(hold);
      // A command does not bubble: it is heard in the capture phase, as the kernel hears it.
      document.addEventListener(
        "command",
        (event) => {
          w.command = event;
        },
        { capture: true },
      );
    });
    await page.locator("#neutral").click();
    if (commands) await page.locator("#hold").click();
    // The same verdict for a control that acts on the page (D153): a press now, none at 5 s, for
    // the click and for the command, asked in a later task than its click's.
    const press = () =>
      page.evaluate(async () => {
        const { isReaderPress } = (await import(
          "/element/controls.js" as string
        )) as typeof Controls;
        const w = window as unknown as { held: Event; command?: Event };
        return [isReaderPress(w.held), w.command === undefined ? "none" : isReaderPress(w.command)];
      });
    expect(await press()).toEqual([true, commands ? true : "none"]);
    await page.waitForTimeout(5200);
    expect(await press()).toEqual([false, commands ? false : "none"]);
    const outcome = await page.evaluate(async () => {
      try {
        await (document.getElementById("a") as El).run("run", {
          by: (window as unknown as { held: Event }).held,
        });
        return "ran";
      } catch (e) {
        return (e as { code?: string }).code ?? (e as Error).name;
      }
    });
    expect(outcome).not.toBe("ran");
    expect(await page.locator("iframe").count()).toBe(0);
  });

  test("is not run for an event of a same-origin frame's realm", { tag: "@cross-browser" }, async ({
    page,
  }) => {
    await open(page);
    const outcome = await page.evaluate(async () => {
      const frame = document.createElement("iframe");
      frame.id = "probe";
      document.body.append(frame);
      const foreign = new (
        frame.contentWindow as unknown as { MouseEvent: typeof MouseEvent }
      ).MouseEvent("click");
      try {
        await (document.getElementById("a") as El).run("run", { by: foreign });
        return "ran";
      } catch (e) {
        return (e as { code?: string }).code ?? (e as Error).name;
      }
    });
    expect(outcome).not.toBe("ran");
    expect(await page.locator("iframe:not(#probe)").count()).toBe(0);
  });

  test("is admitted by a real press of Run, and only that document", {
    tag: "@cross-browser",
  }, async ({ page }) => {
    await open(page);
    await page.locator("#a .pg-run").click();
    await expect(page.locator("#a .pg-output")).toContainText("from a");
    // The other playground's document stays unadmitted.
    await expect(page.locator("#b .pg-output")).not.toContainText("from b");
  });

  test("that came after the press is refused, and the output says so", {
    tag: "@cross-browser",
  }, async ({ page }) => {
    // The directory's index is held: the press waits for the package while the link's text arrives.
    let release = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route(`${SITE}/index.json`, async (route) => {
      await held;
      await route.continue();
    });
    await page.goto(`${SITE}/reader.html`);
    await page.locator("#a .pg-run").click();
    await page.evaluate(() =>
      (
        document.getElementById("a") as El & {
          playground?: { loadText(text: string, options: object): void };
        }
      ).playground?.loadText('echo "late"', { provenance: "foreign" }),
    );
    release();
    await expect(page.locator("#a .pg-output")).toContainText("Could not run: run() was refused");
    await expect(page.locator('#a span.pg-sr[role="status"]')).toHaveText("Could not run.");
    expect(await page.locator("iframe").count()).toBe(0);
  });

  test("is admitted by Mod+Enter in the editor", { tag: "@cross-browser" }, async ({ page }) => {
    await open(page);
    await page.locator("#a .cm-content").click();
    await page.keyboard.press("ControlOrMeta+Enter");
    await expect(page.locator("#a .pg-output")).toContainText("from a");
  });

  test("a press is used once: its event admits no second playground", {
    tag: "@cross-browser",
  }, async ({ page }) => {
    await open(page);
    // A page's listener on the document runs after the playground's own: the press is used by #a.
    await page.evaluate(() => {
      document.addEventListener(
        "click",
        (event) => {
          void (document.getElementById("b") as El).run("run", { by: event }).catch(() => {});
        },
        { once: true },
      );
    });
    await page.locator("#a .pg-run").click();
    await expect(page.locator("#a .pg-output")).toContainText("from a");
    await page.waitForTimeout(500);
    await expect(page.locator("#b .pg-output")).not.toContainText("from b");
  });

  test("a site's own button with command=--run admits through a real press", {
    tag: "@cross-browser",
  }, async ({ page }) => {
    await open(page);
    const supports = await page.evaluate(() => "CommandEvent" in window);
    test.skip(!supports, "the browser has no Invoker Commands");
    await page.locator("#site-run").click();
    await expect(page.locator("#a .pg-output")).toContainText("from a");
  });
});

test.describe("a document from a link, at every rung of the editor (D105, D114)", () => {
  // A read-only block always shows the site's text, so a link never reaches the `none` rung (D117):
  // its foreign document is a cell it builds on, which comes from a link, and the most foreign part decides.
  const rungs = [
    ["a", "full", "echo from a", "from a"],
    ["c", "basic", "echo from c", "from c"],
    ["d", "none", 'echo "d"', "from a"],
  ] as const;
  for (const [id, rung, shown, printed] of rungs)
    test(`${rung}: no worker before the reader's press, none for a script, then the press runs it`, {
      tag: "@cross-browser",
    }, async ({ page }) => {
      const fetched: string[] = [];
      page.on("request", (request) => {
        const path = new URL(request.url()).pathname;
        if (/^\/(blobs|frame)\//.test(path)) fetched.push(path);
      });
      await page.goto(`${SITE}/reader.html`);
      const hash = (await Promise.all(["a", "c"].map((i) => link(page, i, `echo from ${i}`)))).join(
        "&",
      );
      await page.goto("about:blank");
      await page.goto(`${SITE}/reader.html#${hash}`);
      await expect(page.locator(`#${id}`)).toContainText(shown);
      // The link has reached its cell, which the `none` block builds on.
      await expect(page.locator("#a")).toContainText("echo from a");
      await page.waitForTimeout(1500);
      expect(fetched).toEqual([]);
      // A script's own start of the engine (no reader's event): refused at every rung.
      const outcomes = await page.evaluate(async (target) => {
        const el = document.getElementById(target) as El & {
          activate(options?: unknown): Promise<unknown>;
        };
        const code = async (f: () => Promise<unknown>) => {
          try {
            await f();
            return "ran";
          } catch (e) {
            return (e as { code?: string }).code ?? (e as Error).name;
          }
        };
        return [
          await code(() => el.run("run", { by: "host" })),
          await code(() => el.activate({ by: "host" })),
        ];
      }, id);
      expect(outcomes).not.toContain("ran");
      // A site's own call that is refused says nothing in the output: the caller has the rejection.
      await expect(page.locator(`#${id} .pg-output`)).toHaveAttribute("data-status", "idle");
      // The reader's typing before a press lifts nothing.
      if (rung !== "none") {
        await page.locator(`#${id} .cm-content`).click();
        await page.keyboard.type(" ");
      }
      await page.waitForTimeout(500);
      expect(fetched).toEqual([]);
      expect(await page.locator("iframe").count()).toBe(0);
      // The reader's press runs it.
      await page.locator(`#${id} .pg-run`).click();
      await expect(page.locator(`#${id} .pg-output`)).toContainText(printed);
    });
});

test.describe("a control that acts on the page (D153)", () => {
  test("Copy copies on the reader's press only: never from a script's click() or a forged event", {
    tag: "@cross-browser",
  }, async ({ page, context, browserName }) => {
    // The clipboard permission is Chromium's to grant, and only there does the test read it.
    const chromium = browserName === "chromium";
    if (chromium) await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.goto(`${SITE}/reader.html`);
    await expect(page.locator("#a .cm-content")).toContainText('echo "a"');
    const said = () =>
      page.evaluate(async () => {
        const { acknowledgement } = (await import(
          "/element/controls.js" as string
        )) as typeof Controls;
        const pg = await (document.getElementById("a") as HTMLElement & { ready: Promise<Pg> })
          .ready;
        return acknowledgement(pg)?.said ?? "nothing";
      });
    if (chromium) await page.evaluate(() => navigator.clipboard.writeText("old"));
    await page.evaluate(async () => {
      const { pressControl } = (await import("/element/controls.js" as string)) as typeof Controls;
      const pg = await (document.getElementById("a") as HTMLElement & { ready: Promise<Pg> }).ready;
      // A site's button that presses Copy with the event it is given, and a `commandfor` button.
      const own = document.createElement("button");
      own.id = "site-copy";
      own.type = "button";
      own.textContent = "Site copy";
      own.addEventListener("click", (event) => void pressControl(pg, "copy", event));
      const command = document.createElement("button");
      command.type = "button";
      command.setAttribute("commandfor", "a");
      command.setAttribute("command", "--copy");
      document.querySelector("main")?.append(own, command);
      // The script's forgeries: a plain object, a synthetic click, and its own click()s.
      const forged = { isTrusted: true, type: "click", timeStamp: performance.now() };
      await pressControl(pg, "copy", forged as unknown as Event);
      await pressControl(pg, "copy", new MouseEvent("click"));
      own.click();
      command.click();
    });
    await page.waitForTimeout(500);
    expect(await said()).toBe("nothing");
    if (chromium) expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("old");
    // The reader's press of the site's own button copies.
    await page.locator("#site-copy").click();
    await expect.poll(said).toBe("copied");
    if (chromium)
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('echo "a"');
  });
});
